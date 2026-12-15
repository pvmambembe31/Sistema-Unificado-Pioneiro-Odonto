"""Pioneiro HUB: API e arquivos estáticos. Python 3.11+, sem dependências externas."""
import argparse
import base64
import datetime as dt
import getpass
import hashlib
import hmac
import json
import mimetypes
import os
import re
from pathlib import Path
import secrets
import stat
import sys
import sqlite3
import shutil
import tarfile
import tempfile
import time
from http.cookies import SimpleCookie, CookieError
from threading import BoundedSemaphore
from contextlib import closing, contextmanager
from urllib.parse import parse_qs, unquote, urlencode
from urllib.request import build_opener, ProxyHandler
from wsgiref.simple_server import make_server, WSGIServer
from socketserver import ThreadingMixIn
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from finance import ledger_summary, validate_entry
import catalog

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('HUB_DATA', ROOT / 'data')).resolve()
ORIGINS = {x.strip() for x in os.environ.get('HUB_ORIGINS', '').split(',') if x.strip()}
MODULES = {'clients', 'equipment', 'orders', 'stock', 'movements', 'finance', 'employees', 'reports', 'documents'}
FORM_KINDS={'purchase_orders','preventive','withdrawals','sales_inventory'}
MODULES.update(FORM_KINDS | {'access_control','catalog','catalog_metrics'})
SESSION_COOKIE='__Host-pioneiro-session'
SESSION_AGE=365*86400
CATALOG_PUBLIC='/api/vitrine'
CATALOG_PHOTO=re.compile(r'/api/vitrine/fotos/([A-Za-z0-9][A-Za-z0-9_.-]{0,63})')
ORDER_STATUSES = ('Aberta','Em andamento','Aguardando peça','Concluída','Cancelada')
FIELDS = {
 'clients': {'name','document','contact','phone','email','address','contract','notes'},
 'equipment': {'client_id','unit','room','name','brand','model','serial','asset_tag','status','notes'},
 'orders': {'client_id','equipment_id','equipment_name','brand','model','serial','unit','room','technician','date','type','issue','condition','services','parts_replaced','notes','status'},
 'stock': {'name','sku','unit','minimum'},
 'movements': {'stock_id','quantity','reason','order_id'},
 'finance': {'client_id','description','date','amount_cents','type','status','category',
             'equipment','cost_cents','due_date','settled_date','counterparty','reference'},
 'employees': {'name','email','phone','job','active'},
}
for _kind in FORM_KINDS:FIELDS[_kind]={'client_id','date','responsible','technician','unit','room','department','supplier','equipment_name','return_date','urgency','notes','status','items'}
FIELDS['contracts']={'client_id','name','reference','date','end_date','amount_cents','installment_cents','billing_notes','items'}
CONTRACT_CATEGORIES=('Manutenção corretiva','Manutenção preventiva','Atendimento presencial','Peça','Equipamento','Outro')
CONTRACT_COVERAGE=('Incluído','À parte')

class APIError(Exception):
 def __init__(self, status, message): self.status, self.message = status, message

def now(): return dt.datetime.now(dt.timezone.utc).isoformat()
@contextmanager
def db():
 c=sqlite3.connect(DATA/'hub.sqlite3', timeout=20)
 c.row_factory=sqlite3.Row
 c.execute('PRAGMA foreign_keys=ON')
 try:
  with c: yield c
 finally: c.close()

def init():
 DATA.mkdir(parents=True, exist_ok=True)
 (DATA/'uploads').mkdir(exist_ok=True)
 with db() as c:
  c.executescript('''
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS hub_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, permissions TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, employee_id INTEGER);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created TEXT NOT NULL,updated TEXT NOT NULL,author INTEGER NOT NULL REFERENCES users(id),dedupe TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS unique_record ON records(kind,dedupe) WHERE dedupe IS NOT NULL;
  CREATE TABLE IF NOT EXISTS requests(user_id INTEGER NOT NULL,key TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(user_id,key));
  CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY,client_id INTEGER NOT NULL REFERENCES records(id),name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,category TEXT NOT NULL,hash TEXT NOT NULL,path TEXT NOT NULL,created TEXT NOT NULL,author INTEGER NOT NULL REFERENCES users(id),UNIQUE(client_id,hash));
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at TEXT NOT NULL,user_id INTEGER NOT NULL,action TEXT NOT NULL,kind TEXT NOT NULL,record_id INTEGER);
  CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS pending_upload_cleanup(path TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS order_photos (
   order_id INTEGER PRIMARY KEY REFERENCES records(id), photos TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS document_signatures (
   kind TEXT NOT NULL, record_id INTEGER NOT NULL, edition TEXT NOT NULL,
   slot INTEGER NOT NULL, signer TEXT NOT NULL, image TEXT NOT NULL,
   signed_at TEXT NOT NULL, author INTEGER NOT NULL REFERENCES users(id),
   PRIMARY KEY(kind,record_id,edition,slot)
  );
  CREATE TABLE IF NOT EXISTS trash(id TEXT PRIMARY KEY,kind TEXT NOT NULL,record_id INTEGER NOT NULL,label TEXT NOT NULL,payload TEXT NOT NULL,deleted_at TEXT NOT NULL,actor INTEGER NOT NULL,restored_at TEXT);
  ''')
  for table in ('records','documents'):
   if 'deleted_at' not in {r['name'] for r in c.execute('PRAGMA table_info('+table+')')}:c.execute('ALTER TABLE '+table+' ADD COLUMN deleted_at TEXT')
  init_session_upgrade(c)
  catalog.init_catalog(c)

def init_session_upgrade(c):
 if 'browser' not in {r['name'] for r in c.execute('PRAGMA table_info(sessions)')}:
  c.execute('ALTER TABLE sessions ADD COLUMN browser INTEGER NOT NULL DEFAULT 0')
  c.execute('DELETE FROM sessions')

def session_cookie(token,max_age=None):
 cookie=f'{SESSION_COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Strict'
 return ('Set-Cookie',cookie+(f'; Max-Age={max_age}' if max_age is not None else ''))

def browser_token(environ):
 try:
  cookie=SimpleCookie(environ.get('HTTP_COOKIE','')).get(SESSION_COOKIE)
  return cookie.value if cookie else ''
 except CookieError:return ''

def password_hash(password):
 salt=secrets.token_hex(16)
 return salt+':'+hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(),600000).hex()

def check_password(password, saved):
 salt,digest=saved.split(':')
 return hmac.compare_digest(digest,hashlib.pbkdf2_hmac('sha256',password.encode(),salt.encode(),600000).hex())

def permitted(user, module, write=False):
 if user['role']=='ti':return True
 if module=='employees' and write:return False
 permissions=json.loads(user['permissions'])
 if module=='access_control':return ('write' if write else 'read') in permissions.get(module,[])
 return user['role']=='admin' or ('write' if write else 'read') in permissions.get(module,[])

def validate_permissions(permissions):
 if not isinstance(permissions,dict) or any(k not in MODULES or not isinstance(v,list) or any(p not in ('read','write') for p in v) or ('write' in v and 'read' not in v) for k,v in permissions.items()):
  raise APIError(422,'Permissões inválidas.')

def require_ti(user):
 if user['role']!='ti':raise APIError(403,'Esta operação é exclusiva do acesso ADM/TI.')

def require(user, module, write=False):
 if not permitted(user,module,write): raise APIError(403,'Seu acesso não permite esta operação.')

def user_public(u):
 return {k:u[k] for k in ('id','username','name','role','permissions','active','employee_id')} | {'permissions':json.loads(u['permissions'])}

def audit(c,u,action,kind,rid): c.execute('INSERT INTO audit(at,user_id,action,kind,record_id) VALUES(?,?,?,?,?)',(now(),u['id'],action,kind,rid))
def record(r): return {'id':r['id'],'version':r['version'],'created':r['created'],'updated':r['updated'],**json.loads(r['data'])}
def get_record(c, rid, kind):
 r=c.execute('SELECT * FROM records WHERE id=? AND kind=? AND deleted_at IS NULL',(rid,kind)).fetchone()
 if not r: raise APIError(422,'Registro relacionado não encontrado: '+kind)
 return record(r)

def financial_period(c, start, end, scope=''):
 entries = []
 for row in c.execute("SELECT * FROM records WHERE kind='finance' AND deleted_at IS NULL"):
  entry = record(row)
  if not scope or (scope == 'internal' and not entry.get('client_id')) or str(entry.get('client_id')) == scope:
   entries.append(entry)
 try: local_tz = ZoneInfo('America/Sao_Paulo')
 except ZoneInfoNotFoundError: local_tz = dt.timezone(dt.timedelta(hours=-3))
 today = dt.datetime.now(local_tz).date().isoformat()
 return ledger_summary(entries, start, end, today)

def monthly_service_report(c,u,client_id,start,end):
 client=get_record(c,client_id,'clients')
 equipment={}
 if permitted(u,'equipment'):
  equipment={row['id']:json.loads(row['data']) for row in c.execute(
   "SELECT id,data FROM records WHERE kind='equipment' AND deleted_at IS NULL"
  ) if json.loads(row['data']).get('client_id')==client_id}
 activity={'orders':[],'preventive':[]}
 for row in c.execute("SELECT * FROM records WHERE kind IN ('orders','preventive') AND deleted_at IS NULL"):
  entry=record(row)
  if entry.get('client_id')!=client_id or entry.get('status')!='Concluída':continue
  day=dt.date.fromisoformat(entry['date']).isoformat()
  if not start<=day<=end:continue
  common={key:entry.get(key,'') for key in ('id','unit','room','technician','type')}
  common['date']=day
  if row['kind']=='orders':
   snapshot={'equipment_name':'name','brand':'brand','model':'model','serial':'serial','unit':'unit','room':'room'}
   fallback=equipment.get(entry.get('equipment_id'),{})
   common.update({key:entry.get(key) or fallback.get(source,'') for key,source in snapshot.items()})
   common.update({key:entry[key] for key in ('order_number','order_series','order_company_id','services','parts_replaced') if key in entry})
  else:
   common['items']=[{key:item.get(key,'') for key in ('name','brand','model','serial','services','parts_replaced')}
                    for item in entry['items']]
  activity[row['kind']].append(common)
 return {'kind':'monthly_service','start':start,'end':end,'client_id':client_id,
         'clients':[{'id':client_id,'name':client['name'],'document':client.get('document','')}],**activity}

def validate(c,kind,body):
 if kind in FORM_KINDS:return validate_form(c,kind,body)
 if kind=='contracts':return validate_contract(c,body)
 if set(body)-FIELDS[kind]: raise APIError(422,'Campos não reconhecidos.')
 d={k:(v.strip() if isinstance(v,str) else v) for k,v in body.items()}
 if any(isinstance(v,(dict,list,bool)) or v is None or len(str(v))>10000 for v in d.values()): raise APIError(422,'Valor inválido.')
 required={'clients':['name'],'equipment':['client_id','unit','room','name','brand','serial'],'orders':['client_id','date','issue','status'],'stock':['name','sku'],'movements':['stock_id','quantity','reason'],'finance':['description','date','amount_cents','type','status'],'employees':['name']}
 if any(str(d.get(k,''))=='' for k in required[kind]): raise APIError(422,'Preencha todos os campos obrigatórios.')
 for key, related in [('client_id','clients'),('equipment_id','equipment'),('stock_id','stock'),('order_id','orders')]:
  if d.get(key) not in ('',None):
   try: d[key]=int(d[key])
   except (ValueError,TypeError): raise APIError(422,'Referência inválida.')
   rel=get_record(c,d[key],related)
   if key=='equipment_id' and rel['client_id']!=d.get('client_id'): raise APIError(422,'Equipamento pertence a outro cliente.')
 if d.get('date'):
  try: dt.date.fromisoformat(d['date'])
  except (ValueError,TypeError): raise APIError(422,'Data inválida.')
 if kind=='orders' and d['status'] not in ORDER_STATUSES: raise APIError(422,'Situação de OS inválida.')
 if kind=='finance':
  try: validate_entry(d)
  except ValueError as error: raise APIError(422,str(error))
  d['date']=dt.date.fromisoformat(d['date']).isoformat()
 if kind in ('stock','movements'):
  key='minimum' if kind=='stock' else 'quantity'
  try: d[key]=int(d.get(key,0))
  except (ValueError,TypeError): raise APIError(422,'Informe quantidade inteira.')
  if abs(d[key])>1000000000 or (kind=='stock' and d[key]<0) or (kind=='movements' and d[key]==0): raise APIError(422,'Quantidade inválida.')
 return d

def validate_contract(c,body):
 if set(body)-FIELDS['contracts']:raise APIError(422,'Campos não reconhecidos no contrato.')
 items=body.get('items')
 if not isinstance(items,list) or not 1<=len(items)<=50:raise APIError(422,'Inclua de 1 a 50 itens de cobertura.')
 d={key:value.strip() if isinstance(value,str) else value for key,value in body.items() if key!='items'}
 for key in ('name','reference','billing_notes'):
  value=d.get(key,'')
  if not isinstance(value,str) or len(value)>(2500 if key=='billing_notes' else 250):
   raise APIError(422,'Confira o título, a referência e as condições de faturamento.')
 if not d.get('name'):raise APIError(422,'Informe o título do contrato.')
 d['client_id']=get_record(c,int(d.get('client_id','')),'clients')['id']
 for key in ('date','end_date'):
  try:d[key]=dt.date.fromisoformat(d.get(key,'')).isoformat()
  except (ValueError,TypeError):raise APIError(422,'Informe as datas inicial e final da vigência.')
 if d['end_date']<d['date']:raise APIError(422,'A vigência final não pode anteceder a inicial.')
 def cents(raw):
  value=str(raw)
  if not value.isascii() or not value.isdecimal() or len(value)>12 or int(value)==0:
   raise APIError(422,'Informe um valor monetário maior que zero.')
  return int(value)
 d['amount_cents']=cents(d.get('amount_cents',''))
 if d.get('installment_cents','')!='':d['installment_cents']=cents(d['installment_cents'])
 d['items']=[]
 for raw in items:
  if not isinstance(raw,dict) or set(raw)-{'name','category','coverage','details','price_cents'}:
   raise APIError(422,'Item de cobertura inválido.')
  item={k:v.strip() if isinstance(v,str) else v for k,v in raw.items()}
  if not isinstance(item.get('name'),str) or not item['name'] or len(item['name'])>250:
   raise APIError(422,'Identifique o serviço, peça ou equipamento de cada item.')
  if item.get('category') not in CONTRACT_CATEGORIES or item.get('coverage') not in CONTRACT_COVERAGE:
   raise APIError(422,'Selecione a categoria e a cobertura de cada item.')
  if not isinstance(item.get('details',''),str) or len(item.get('details',''))>2500:
   raise APIError(422,'Os detalhes de cada item aceitam até 2.500 caracteres.')
  if item.get('price_cents','')!='':
   if item['coverage']!='À parte':raise APIError(422,'Preencha um valor adicional apenas para itens cobrados à parte.')
   item['price_cents']=cents(item['price_cents'])
  d['items'].append(item)
 return d

def validate_form(c,kind,body):
 if set(body)-FIELDS[kind]:raise APIError(422,'Campos não reconhecidos no documento.')
 d={k:(v.strip() if isinstance(v,str) else v) for k,v in body.items() if k!='items'}
 if any(not isinstance(v,(str,int,float)) or isinstance(v,bool) or len(str(v))>10000 for v in d.values()):raise APIError(422,'Dados do documento inválidos.')
 try:dt.date.fromisoformat(d.get('date',''))
 except (ValueError,TypeError):raise APIError(422,'Informe a data do documento.')
 if d.get('return_date'):
  try:dt.date.fromisoformat(d['return_date'])
  except (ValueError,TypeError):raise APIError(422,'Previsão de retorno inválida.')
  if d['return_date']<d['date']:raise APIError(422,'O retorno não pode ser anterior à retirada.')
 if kind!='sales_inventory' or d.get('client_id'):
  try:d['client_id']=int(d.get('client_id',''))
  except (TypeError,ValueError):raise APIError(422,'Selecione ou cadastre o cliente.')
  get_record(c,d['client_id'],'clients')
 raw_items=body.get('items')
 if not isinstance(raw_items,list) or not 1<=len(raw_items)<=100:raise APIError(422,'Inclua de 1 a 100 itens no documento.')
 allowed={'name','brand','model','serial','quantity','issue','accessories','requests','services','parts_replaced','code','cost_cents','market_cents','resale_cents','warranty','status','supplier','photo'}
 items=[]
 for raw_item in raw_items:
  if not isinstance(raw_item,dict) or set(raw_item)-allowed:raise APIError(422,'Item inválido.')
  item={k:v.strip() if isinstance(v,str) else v for k,v in raw_item.items()}
  if any(not isinstance(v,(str,int,float)) or isinstance(v,bool) for v in item.values()):raise APIError(422,'Valor de item inválido.')
  if not str(item.get('name','')).strip():raise APIError(422,'Cada item precisa de nome.')
  if any(len(str(v))>(40000 if k=='photo' else 2500) for k,v in item.items()):raise APIError(422,'Um item excede o tamanho permitido.')
  if item.get('photo') and not item['photo'].startswith(('data:image/jpeg;base64,','data:image/png;base64,','data:image/webp;base64,')):raise APIError(422,'A imagem precisa ser JPEG, PNG ou WebP.')
  for key in ('quantity','cost_cents','market_cents','resale_cents','warranty'):
   if key in item:
    try:item[key]=int(item[key])
    except (TypeError,ValueError):raise APIError(422,'Quantidade, valores e garantia devem ser inteiros válidos.')
    if item[key]<0 or item[key]>10**12 or (key=='quantity' and item[key]<1):raise APIError(422,'Quantidade ou valor fora do intervalo permitido.')
  item.setdefault('quantity',1);items.append(item)
 d['items']=items
 return d

def deletion_plan(c,u,kind,rid):
 module={'movements':'stock','contracts':'finance'}.get(kind,kind);require(u,module,True)
 if kind=='contracts':require(u,'clients')
 if kind=='sales_inventory':require(u,'finance',True)
 if kind=='documents':
  root=c.execute('SELECT * FROM documents WHERE id=? AND deleted_at IS NULL',(rid,)).fetchone()
  if not root:raise APIError(404,'Documento não encontrado.')
  if root['category']=='fiscal':require(u,'finance',True)
  return [('documents',dict(root))]
 root=c.execute('SELECT * FROM records WHERE id=? AND kind=? AND deleted_at IS NULL',(rid,kind)).fetchone()
 if not root:raise APIError(404,'Registro não encontrado.')
 plan=[('records',dict(root))]
 selected={rid}
 rows=[dict(r) for r in c.execute('SELECT * FROM records WHERE deleted_at IS NULL AND id<>?',(rid,))]
 while True:
  linked=[row for row in rows if row['id'] not in selected and any(json.loads(row['data']).get(key) in selected for key in ('client_id','equipment_id','stock_id','order_id'))]
  if not linked:break
  plan.extend(('records',row) for row in linked);selected.update(row['id'] for row in linked)
 if kind=='clients':plan.extend(('documents',dict(r)) for r in c.execute('SELECT * FROM documents WHERE client_id=? AND deleted_at IS NULL',(rid,)))
 if len(plan)>1 and u['role'] not in ('admin','ti'):raise APIError(409,'Este cadastro tem registros vinculados. Um administrador pode enviá-los juntos à lixeira.')
 if kind=='employees' and u['role']!='ti':require_ti(u)
 if kind=='employees' and c.execute('SELECT 1 FROM users WHERE employee_id=? AND active=1',(rid,)).fetchone() and u['role'] not in ('admin','ti'):raise APIError(409,'Este funcionário tem acesso ativo. Um administrador deve desativá-lo.')
 if kind=='employees' and u['employee_id']==rid:raise APIError(409,'Não é possível excluir o funcionário vinculado ao seu próprio acesso.')
 return plan

def trash_counts(plan):
 counts={}
 for table,row in plan:
  kind='documents' if table=='documents' else row['kind'];counts[kind]=counts.get(kind,0)+1
 return counts

def check_balances(c):
 for stock in c.execute("SELECT id FROM records WHERE kind='stock' AND deleted_at IS NULL"):
  balance=sum(json.loads(r['data'])['quantity'] for r in c.execute("SELECT data FROM records WHERE kind='movements' AND deleted_at IS NULL") if json.loads(r['data'])['stock_id']==stock['id'])
  if balance<0:raise APIError(409,'A operação deixaria um saldo de estoque negativo. Registre a compensação antes de continuar.')

def order_display_name(order):
 if order.get('order_company_id'):
  return f"OS-E{order['order_company_id']:04d}-S{order['order_series']:02d}-{order['order_number']:06d}"
 suffix=f" · Série {order['order_series']}" if order.get('order_series',1)>1 else ''
 return f"OS-{order.get('order_number',order['id']):06d}{suffix}"

def send_to_trash(c,u,kind,rid,version,cascade):
 plan=deletion_plan(c,u,kind,rid)
 if kind!='documents' and str(plan[0][1]['version'])!=version:raise APIError(409,'O cadastro mudou. Atualize os dados antes de excluir.')
 if len(plan)>1 and not cascade:raise APIError(409,'Confirme também a exclusão dos registros vinculados.')
 batch=secrets.token_hex(16);stamp=now();root=plan[0][1]
 label=root['name'] if kind=='documents' else str(json.loads(root['data']).get('name') or json.loads(root['data']).get('description') or f'{kind} #{rid}')
 if kind=='orders':label=order_display_name(record(root))
 for table,row in plan:
  if table=='records':c.execute('UPDATE records SET deleted_at=?,dedupe=NULL,version=version+1 WHERE id=?',(stamp,row['id']))
  else:c.execute('UPDATE documents SET deleted_at=? WHERE id=?',(stamp,row['id']))
 if kind=='employees':
  c.execute('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE employee_id=?)',(rid,));c.execute('UPDATE users SET active=0 WHERE employee_id=?',(rid,))
 check_balances(c)
 c.execute('INSERT INTO trash VALUES(?,?,?,?,?,?,?,NULL)',(batch,kind,rid,label,json.dumps(plan),stamp,u['id']))
 audit(c,u,'trash',kind,rid)
 return {'ok':True,'trash_id':batch,'counts':trash_counts(plan)}

def restore_trash(c,u,tid):
 if u['role'] not in ('admin','ti'):raise APIError(403,'A restauração é restrita aos administradores.')
 entry=c.execute('SELECT * FROM trash WHERE id=? AND restored_at IS NULL',(tid,)).fetchone()
 if not entry:raise APIError(404,'Item da lixeira não encontrado.')
 plan=json.loads(entry['payload']);restoring={r['id'] for table,r in plan if table=='records'}
 for table,row in plan:
  d=json.loads(row['data']) if table=='records' else row
  for key,kind in [('client_id','clients'),('equipment_id','equipment'),('stock_id','stock'),('order_id','orders')]:
   ref=d.get(key)
   if ref and ref not in restoring:get_record(c,ref,kind)
 for table,row in plan:
  if table=='records':c.execute('UPDATE records SET deleted_at=NULL,dedupe=?,version=version+1 WHERE id=?',(row['dedupe'],row['id']))
  else:c.execute('UPDATE documents SET deleted_at=NULL WHERE id=?',(row['id'],))
 check_balances(c);c.execute('UPDATE trash SET restored_at=? WHERE id=?',(now(),tid));audit(c,u,'restore',entry['kind'],entry['record_id'])
 return {'ok':True,'restored':trash_counts(plan)}

def purge_trash(c,u,tid,confirmation):
 require_ti(u)
 if confirmation.get('confirm') is not True:raise APIError(422,'Confirme a exclusão definitiva.')
 if tid:
  entries=list(c.execute('SELECT * FROM trash WHERE id=? AND restored_at IS NULL',(tid,)))
  if not entries:raise APIError(404,'Item da lixeira não encontrado.')
 else:
  entries=list(c.execute('SELECT * FROM trash WHERE restored_at IS NULL ORDER BY id'))
  digest=hashlib.sha256(','.join(entry['id'] for entry in entries).encode()).hexdigest()
  if confirmation.get('selection')!=digest:
   raise APIError(409,'A lixeira mudou. Atualize a lista e confirme novamente.')

 records,documents={},{}
 for entry in entries:
  for table,row in json.loads(entry['payload']):
   destination=records if table=='records' else documents
   destination[row['id']]=(row,entry['deleted_at'])

 # Uma exclusão individual não pode deixar outro cadastro sem o pai necessário à restauração.
 if records:
  for row in c.execute('SELECT id,data FROM records'):
   if row['id'] in records:continue
   data=json.loads(row['data'])
   if any(data.get(key) in records for key in ('client_id','equipment_id','stock_id','order_id')):
    raise APIError(409,'Há registros vinculados em outro item da lixeira. Exclua os itens dependentes primeiro ou use Esvaziar lixeira.')
  for row in c.execute('SELECT id,client_id FROM documents'):
   if row['client_id'] in records and row['id'] not in documents:
    raise APIError(409,'Há anexos vinculados em outro item da lixeira. Exclua os anexos primeiro ou use Esvaziar lixeira.')

 for rid,(row,stamp) in documents.items():
  deleted=c.execute('DELETE FROM documents WHERE id=? AND deleted_at=?',(rid,stamp))
  if deleted.rowcount!=1:raise APIError(409,'A lixeira mudou. Atualize a lista e confirme novamente.')
  c.execute('INSERT OR IGNORE INTO pending_upload_cleanup(path) VALUES (?)',(row['path'],))
 for rid,(row,stamp) in records.items():
  if row['kind']=='orders':c.execute('DELETE FROM order_photos WHERE order_id=?',(rid,))
  c.execute('DELETE FROM document_signatures WHERE kind=? AND record_id=?',(row['kind'],rid))
  if row['kind']=='clients':c.execute("DELETE FROM document_signatures WHERE kind='inventory' AND record_id=?",(rid,))
  if row['kind']=='employees':c.execute('UPDATE users SET employee_id=NULL WHERE employee_id=?',(rid,))
  deleted=c.execute('DELETE FROM records WHERE id=? AND deleted_at=?',(rid,stamp))
  if deleted.rowcount!=1:raise APIError(409,'A lixeira mudou. Atualize a lista e confirme novamente.')

 for entry in entries:
  c.execute('DELETE FROM trash WHERE id=?',(entry['id'],))
  audit(c,u,'purge',entry['kind'],entry['record_id'])
 if records or documents:
  history=list(c.execute('SELECT id,payload FROM trash WHERE restored_at IS NOT NULL'))
  for entry in history:
   if any(row['id'] in (records if table=='records' else documents) for table,row in json.loads(entry['payload'])):
    c.execute('DELETE FROM trash WHERE id=?',(entry['id'],))
 return {'items':len(entries),'records':len(records)+len(documents)}

def clean_purged_uploads(c):
 c.execute('BEGIN IMMEDIATE')
 paths=list(c.execute('SELECT path FROM pending_upload_cleanup'))
 for row in paths:
  name=row['path']
  if re.fullmatch(r'[a-f0-9]{64}\.(pdf|jpg|png|webp)',name) and not c.execute('SELECT 1 FROM documents WHERE path=?',(name,)).fetchone():
   try:(DATA/'uploads'/name).unlink(missing_ok=True)
   except OSError:continue
  c.execute('DELETE FROM pending_upload_cleanup WHERE path=?',(name,))

ORDER_PHOTO_ROUTE = re.compile(r'/api/orders/([0-9]+)/photos')
MAX_ORDER_PHOTOS = 8
MAX_ORDER_PHOTO_LENGTH = 205000

def validate_order_photos(body):
 photos=body.get('photos')
 if not isinstance(photos,list) or len(photos)>MAX_ORDER_PHOTOS:
  raise APIError(422,'Anexe até 8 fotos por ordem de serviço.')
 result=[]
 for photo in photos:
  if not isinstance(photo,dict):raise APIError(422,'Foto inválida.')
  image,caption=photo.get('image'),photo.get('caption','')
  prefix='data:image/jpeg;base64,'
  if (not isinstance(image,str) or len(image)>MAX_ORDER_PHOTO_LENGTH or not image.startswith(prefix)
      or not isinstance(caption,str) or len(caption.strip())>240):
   raise APIError(422,'A foto ou a legenda excede o formato permitido.')
  try:raw=base64.b64decode(image[len(prefix):],validate=True)
  except ValueError:raise APIError(422,'Imagem inválida.')
  if not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'):
   raise APIError(422,'Imagem inválida.')
  result.append({'image':image,'caption':caption.strip()})
 return result

def order_photo_bundle(c,rid):
 row=c.execute("SELECT r.*,p.photos FROM records r LEFT JOIN order_photos p ON p.order_id=r.id WHERE r.kind='orders' AND r.id=? AND r.deleted_at IS NULL",(rid,)).fetchone()
 if not row:raise APIError(422,'Ordem de serviço não encontrada.')
 return {'order':record(row),'photos':json.loads(row['photos']) if row['photos'] else []}

def save_order_photos(c,u,rid,version,photos):
 bundle=order_photo_bundle(c,rid)
 if version!=str(bundle['order']['version']):
  raise APIError(409,'A OS mudou. Reabra as fotos para ver a versão atual antes de salvar.')
 if photos!=bundle['photos']:
  c.execute('INSERT INTO order_photos (order_id,photos) VALUES (?,?) ON CONFLICT(order_id) DO UPDATE SET photos=excluded.photos',(rid,json.dumps(photos,ensure_ascii=False)))
  row=c.execute('SELECT data FROM records WHERE id=?',(rid,)).fetchone()
  values=json.loads(row['data'])
  values.pop('document_status',None)
  c.execute('UPDATE records SET data=?,version=version+1,updated=? WHERE id=?',(json.dumps(values),now(),rid))
  audit(c,u,'photos','orders',rid)
 return {'version':get_record(c,rid,'orders')['version']}

def document_signatures(c,u,method,kind,rid,edition,body,version):
 if kind not in FORM_KINDS | {'orders','inventory'} or not re.fullmatch('[a-f0-9]{64}',edition):
  raise APIError(404,'Documento não encontrado.')
 write=method=='POST'
 require(u,'equipment' if kind=='inventory' else kind,write)
 if kind in {'inventory','orders','purchase_orders','preventive','withdrawals'}:require(u,'clients')
 if kind=='sales_inventory':require(u,'finance',write)
 if write:c.execute('BEGIN IMMEDIATE')
 record=get_record(c,rid,'clients' if kind=='inventory' else kind)
 if write:
  if kind!='inventory' and version!=str(record['version']):
   raise APIError(409,'O documento foi alterado. Atualize os dados e abra a versão atual para assinar.')
  slot,name,image=body.get('slot'),body.get('name'),body.get('image')
  if type(slot) is not int or slot not in (0,1) or not isinstance(name,str) or not 2<=len(name.strip())<=100:
   raise APIError(422,'Informe o nome de quem assinou.')
  prefix='data:image/jpeg;base64,'
  if not isinstance(image,str) or len(image)>48000 or not image.startswith(prefix):
   raise APIError(422,'Desenhe a assinatura no campo indicado.')
  try:raw=base64.b64decode(image[len(prefix):],validate=True)
  except ValueError:raise APIError(422,'Imagem de assinatura inválida.')
  if not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'):
   raise APIError(422,'Imagem de assinatura inválida.')
  fields=(kind,rid,edition,slot)
  previous=c.execute('SELECT signer,image FROM document_signatures WHERE kind=? AND record_id=? AND edition=? AND slot=?',fields).fetchone()
  if previous:
   if previous['signer']!=name.strip() or previous['image']!=image:
    raise APIError(409,'Este campo já foi assinado. Reabra o documento para ver a assinatura.')
  else:
   c.execute('INSERT INTO document_signatures VALUES(?,?,?,?,?,?,?,?)',(*fields,name.strip(),image,now(),u['id']))
   audit(c,u,'sign',kind,rid)
 return [dict(row) for row in c.execute(
  'SELECT slot,signer,image,signed_at FROM document_signatures WHERE kind=? AND record_id=? AND edition=? ORDER BY slot',
  (kind,rid,edition))]


def dedupe_key(kind,d):
 if kind=='clients' and d.get('document'): return ''.join(x for x in d['document'] if x.isalnum()).lower() or None
 if kind=='equipment': return f"{d['client_id']}:{d['brand'].casefold()}:{d['serial'].casefold()}"
 if kind=='stock': return d['sku'].casefold()
 return None

def mutate(c,u,key,fingerprint,action):
 if not key or len(key)>100: raise APIError(422,'Identificador de gravação ausente.')
 c.execute('BEGIN IMMEDIATE')
 previous=c.execute('SELECT * FROM requests WHERE user_id=? AND key=?',(u['id'],key)).fetchone()
 if previous:
  if previous['fingerprint']!=fingerprint: raise APIError(409,'Identificador reutilizado com conteúdo diferente.')
  return json.loads(previous['result'])
 result=action()
 c.execute('INSERT INTO requests VALUES(?,?,?,?)',(u['id'],key,fingerprint,json.dumps(result)))
 return result

# Somente o motor local. O texto não sai do Debian nem é registrado no HUB.
PROOFREAD_URL = 'http://127.0.0.1:43131/v2/check'
PROOFREAD_SLOTS = BoundedSemaphore(3)

def proofread(body):
 text=body.get('text')
 if not isinstance(text,str) or len(text)>10000:
  raise APIError(422,'O texto para revisão deve ter até 10.000 caracteres.')
 if not text.strip():return {'matches':[]}
 if not PROOFREAD_SLOTS.acquire(blocking=False):
  raise APIError(503,'O corretor está ocupado. Tente novamente.')
 try:
  request=urlencode({'text':text,'language':'pt-BR','level':'default'}).encode()
  with build_opener(ProxyHandler({})).open(PROOFREAD_URL,request,timeout=3) as response:
   raw=response.read(262145)
  if len(raw)>262144:raise ValueError('Resposta grande demais.')
  matches=json.loads(raw)['matches']
  if not isinstance(matches,list):raise ValueError('Resposta inválida.')
  return {'matches':matches[:120]}
 except (OSError,ValueError,KeyError,TypeError):
  raise APIError(503,'Corretor indisponível no momento.')
 finally:
  PROOFREAD_SLOTS.release()

def order_counter(c,client_id):
 get_record(c,client_id,'clients')
 row=c.execute('SELECT value FROM hub_settings WHERE key=?',(f'order_counter:{client_id}',)).fetchone()
 return json.loads(row['value']) if row else {'series':1,'next':1}

def set_order_counter(c,client_id,counter):
 c.execute('INSERT INTO hub_settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  (f'order_counter:{client_id}',json.dumps(counter)))

def reset_order_counter(c,u,client_id):
 old=order_counter(c,client_id)
 counter={'series':old['series']+1,'next':1}
 set_order_counter(c,client_id,counter)
 audit(c,u,'reset-order-sequence','clients',client_id)
 return counter

def change_order_status(c,u,rid,status,version):
 order=get_record(c,rid,'orders')
 if str(order['version'])!=version:
  raise APIError(409,'A OS mudou. Atualize a lista antes de alterar a situação.')
 if order['status']==status:return order
 row=c.execute('SELECT data FROM records WHERE id=?',(rid,)).fetchone()
 values=json.loads(row['data'])
 signed=c.execute("SELECT 1 FROM document_signatures WHERE kind='orders' AND record_id=? LIMIT 1",(rid,)).fetchone()
 if signed:
  # A fila operacional pode mudar sem reescrever a situação já apresentada no PDF assinado.
  values.setdefault('document_status',order['status'])
 values['status']=status
 c.execute('UPDATE records SET data=?,version=version+1,updated=? WHERE id=?',(json.dumps(values),now(),rid))
 audit(c,u,'order-status','orders',rid)
 return get_record(c,rid,'orders')

BACKUP_NAME=re.compile(r'backup-[0-9]{8}-[0-9]{6}(?:-[a-f0-9]{8})?\.tar\.gz')

BACKUP_KEEP = 3

def list_backups():
 files=[]
 for path in DATA.glob('backup-*.tar.gz'):
  if not BACKUP_NAME.fullmatch(path.name):continue
  try:metadata=path.lstat()
  except FileNotFoundError:continue
  if stat.S_ISREG(metadata.st_mode):files.append((path,metadata))
 return sorted(files,key=lambda entry:(entry[1].st_mtime_ns,entry[0].name),reverse=True)

def prune_backups():
 for path,_ in list_backups()[BACKUP_KEEP:]:
  try:path.unlink(missing_ok=True)
  except OSError as error:
   print(f'Não foi possível excluir o backup antigo {path.name}: {error}',file=sys.stderr,flush=True)

def make_backup():
 # O bloqueio curto mantém as referências e arquivos juntos; a compactação ocorre depois.
 stamp=dt.datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(4)
 name='backup-'+stamp+'.tar.gz'
 with tempfile.TemporaryDirectory(prefix='.backup-',dir=DATA) as tmp:
  stage=Path(tmp)
  uploads=stage/'uploads';uploads.mkdir()
  with db() as lock:
   lock.execute('BEGIN IMMEDIATE')
   with db() as source, closing(sqlite3.connect(stage/'hub.sqlite3')) as destination:source.backup(destination)
   for row in lock.execute('SELECT DISTINCT path FROM documents'):
    path=row['path']
    if not re.fullmatch(r'[a-f0-9]{64}\.(?:pdf|jpg|png|webp)',path):
     raise RuntimeError('Nome de anexo inesperado durante o backup.')
    src=DATA/'uploads'/path
    # O upload usa o hash como nome e pode regravar o mesmo conteúdo. A cópia isola o arquivo do original.
    shutil.copyfile(src,uploads/path)
  archive=stage/name
  with tarfile.open(archive,'w:gz') as tar:
   tar.add(stage/'hub.sqlite3',arcname='hub.sqlite3')
   tar.add(uploads,arcname='uploads')
   for folder in ('hub','server','deploy'):
    if (ROOT/folder).is_dir():
     tar.add(ROOT/folder,arcname='aplicacao/'+folder,filter=lambda entry:None if '__pycache__' in entry.name.split('/') else entry)
  archive.chmod(0o600)
  with db() as lock:
   lock.execute('BEGIN IMMEDIATE')
   os.utime(archive,None)
   archive.replace(DATA/name)
   prune_backups()
 return name

def app(environ,start_response):
 origin=environ.get('HTTP_ORIGIN','')
 path=unquote(environ.get('PATH_INFO','/')); method=environ['REQUEST_METHOD']
 public_catalog=path in (CATALOG_PUBLIC,CATALOG_PUBLIC+'/eventos') or CATALOG_PHOTO.fullmatch(path)
 headers=[('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),('Referrer-Policy','no-referrer')]
 if public_catalog and origin in ORIGINS:
  headers += [('Access-Control-Allow-Origin',origin),('Vary','Origin'),('Access-Control-Allow-Headers','Content-Type'),('Access-Control-Allow-Methods','GET, POST, OPTIONS')]
 def send(status,payload,mime='application/json; charset=utf-8',extra=None):
  raw=json.dumps(payload,ensure_ascii=False).encode() if mime.startswith('application/json') else payload
  labels={200:'OK',201:'Created',204:'No Content',400:'Bad Request',401:'Unauthorized',403:'Forbidden',404:'Not Found',409:'Conflict',413:'Payload Too Large',422:'Unprocessable Entity',429:'Too Many Requests',500:'Internal Server Error',503:'Service Unavailable'}
  start_response(f'{status} {labels.get(status,"Error")}',headers+[('Content-Type',mime),('Content-Length',str(len(raw)))]+(extra or [])); return [raw]
 try:
  if method=='OPTIONS': return send(204,b'','text/plain')
  if not path.startswith('/api/'):
   if method!='GET': raise APIError(404,'Página não encontrada.')
   target=(ROOT/'hub'/('index.html' if path=='/' else path.lstrip('/'))).resolve()
   if not target.is_relative_to(ROOT/'hub') or not target.is_file(): raise APIError(404,'Página não encontrada.')
   return send(200,target.read_bytes(),mimetypes.guess_type(str(target))[0] or 'application/octet-stream', [('Content-Security-Policy',"default-src 'self'; connect-src 'self' https:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self' about:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'")])
  photo_route=ORDER_PHOTO_ROUTE.fullmatch(path)
  new_order=path=='/api/orders' and method=='POST'
  try: size=int(environ.get('CONTENT_LENGTH') or 0)
  except ValueError: raise APIError(400,'Tamanho inválido.')
  if size<0:raise APIError(400,'Tamanho inválido.')
  if path=='/api/documents/upload': limit=15*1024*1024
  elif public_catalog:limit=512
  elif path.startswith('/api/catalog/products'):limit=700000
  elif photo_route or new_order:limit=1720000
  elif any('/'+kind in path for kind in FORM_KINDS):limit=512000
  else:limit=65536
  if size>limit:raise APIError(413,'Formulário muito grande.')
  raw=environ['wsgi.input'].read(size) if method in ('POST','PUT','DELETE') else b''
  body={}
  if raw and path!='/api/documents/upload':
   try: body=json.loads(raw)
   except (ValueError,UnicodeError): raise APIError(400,'JSON inválido.')
   if not isinstance(body,dict): raise APIError(400,'Formulário inválido.')
  with db() as c:
   if public_catalog:
    if path==CATALOG_PUBLIC and method=='GET':return send(200,catalog.published(c))
    if CATALOG_PHOTO.fullmatch(path) and method=='GET':
     return send(200,catalog.photo_for(c,path.rsplit('/',1)[1]),'image/jpeg')
    if path==CATALOG_PUBLIC+'/eventos' and method=='POST':
     if origin not in ORIGINS:raise APIError(403,'Origem do evento não autorizada.')
     catalog.event(c,body)
     return send(204,b'','text/plain')
    raise APIError(404,'Rota da vitrine não encontrada.')
   browser=environ.get('HTTP_X_HUB_REQUEST')=='1'
   if browser and environ.get('HTTP_SEC_FETCH_SITE','') not in ('','same-origin','none'):
    raise APIError(403,'Abra o HUB no seu endereço administrativo.')
   if path=='/api/login' and method=='POST':
    if origin and not browser:raise APIError(403,'Abra o HUB no seu endereço administrativo.')
    username=str(body.get('username','')).strip().lower(); attempt_key=hashlib.sha256((environ.get('REMOTE_ADDR','')+':'+username).encode()).hexdigest()
    attempt=c.execute('SELECT * FROM attempts WHERE key=?',(attempt_key,)).fetchone()
    if attempt and attempt['until']>time.time() and attempt['count']>=10: raise APIError(429,'Aguarde 15 minutos antes de tentar novamente.')
    u=c.execute('SELECT * FROM users WHERE username=? AND active=1',(username,)).fetchone()
    valid=check_password(str(body.get('password','')),u['password'] if u else 'dummy:'+('0'*64))
    if not u or not valid:
     count=attempt['count']+1 if attempt and attempt['until']>time.time() else 1
     c.execute('INSERT OR REPLACE INTO attempts VALUES(?,?,?)',(attempt_key,count,time.time()+900)); c.commit()
     raise APIError(401,'Usuário ou senha inválidos.')
    token=secrets.token_urlsafe(48)
    c.execute('DELETE FROM attempts WHERE key=?',(attempt_key,));c.execute('DELETE FROM sessions WHERE expires>0 AND expires<?',(time.time(),))
    persistent=body.get('remember',True) is not False
    c.execute('INSERT INTO sessions(token,user_id,expires,browser) VALUES(?,?,?,?)',
              (hashlib.sha256(token.encode()).hexdigest(),u['id'],0 if persistent else time.time()+28800,int(browser)))
    if browser:return send(200,{'user':user_public(u),'persistent':persistent},
                           extra=[session_cookie(token,SESSION_AGE if persistent else None)])
    return send(200,{'token':token,'user':user_public(u),'persistent':persistent})
   cookie_token=browser_token(environ)
   authorization=environ.get('HTTP_AUTHORIZATION','')
   bearer=authorization.removeprefix('Bearer ') if authorization.startswith('Bearer ') else ''
   token=bearer or cookie_token
   cookie_auth=bool(token and token==cookie_token)
   if cookie_auth and method in ('POST','DELETE','PUT') and not browser:
    raise APIError(403,'Abra o HUB no seu endereço administrativo.')
   hashed=hashlib.sha256(token.encode()).hexdigest()
   u=c.execute('SELECT u.*,s.expires AS session_expiry FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND (s.expires=0 OR s.expires>?) AND u.active=1 AND s.browser=?',
               (hashed,time.time(),int(cookie_auth))).fetchone()
   if not u: raise APIError(401,'Entre com seu usuário e senha.')
   if path=='/api/proofread' and method=='POST':
    if not any(permitted(u,module,True) for module in FIELDS):
     raise APIError(403,'Seu acesso não permite editar estes textos.')
    return send(200,proofread(body))
   if path=='/api/me' and method=='GET':
    return send(200,user_public(u),extra=[session_cookie(token,SESSION_AGE)] if cookie_auth and u['session_expiry']==0 else [])
   if path=='/api/account' and method=='POST':
    password=str(body.get('new_password',''))
    if not 8<=len(password)<=128:raise APIError(422,'Use uma senha entre 8 e 128 caracteres.')
    c.execute('UPDATE users SET password=? WHERE id=?',(password_hash(password),u['id']))
    c.execute('DELETE FROM sessions WHERE user_id=? AND token<>?',(u['id'],hashed))
    audit(c,u,'password','users',u['id']);return send(200,{'ok':True})
   if path=='/api/session/persist' and method=='POST':
    if cookie_auth:raise APIError(403,'Escolha a duração da sessão ao entrar.')
    c.execute('UPDATE sessions SET expires=0 WHERE token=?',(hashed,));return send(200,{'ok':True,'persistent':True})
   if path=='/api/logout' and method=='POST':
    c.execute('DELETE FROM sessions WHERE token=?',(hashed,)); return send(200,{'ok':True},extra=[session_cookie('',0)] if cookie_auth else [])
   if path=='/api/catalog/metrics' and method=='GET':
    require(u,'catalog_metrics')
    query=parse_qs(environ.get('QUERY_STRING',''))
    return send(200,catalog.metrics(c,query.get('start',[''])[0],query.get('end',[''])[0]))
   catalog_route=re.fullmatch(r'/api/catalog/(categories|products)(?:/([A-Za-z0-9_.-]+))?(/photo)?',path)
   if catalog_route:
    kind,rid,photo=catalog_route.groups()
    require(u,'catalog',method!='GET')
    if kind=='categories' and rid:rid=int(rid)
    if method=='GET':
     if photo and kind=='products':return send(200,catalog.photo_for(c,rid,public=False),'image/jpeg')
     if not rid:return send(200,{'rows':catalog.categories(c) if kind=='categories' else catalog.products(c)})
     raise APIError(404,'Rota da vitrine não encontrada.')
    if photo or (method=='POST')==bool(rid) or method not in ('POST','PUT','DELETE'):
     raise APIError(404,'Rota da vitrine não encontrada.')
    version=environ.get('HTTP_IF_MATCH','')
    fingerprint=hashlib.sha256((method+path+version).encode()+raw).hexdigest()
    def save_catalog():
     save=catalog.save_category if kind=='categories' else catalog.save_product
     result=save(c,rid,method,body,version)
     action={'POST':'create','PUT':'update','DELETE':'archive'}[method]
     if kind=='products' and method!='DELETE' and body.get('action') in ('publish','unpublish'):action=body['action']
     audit(c,u,action,'catalog_product:'+result['code'] if kind=='products' else 'catalog_category',result.get('id'))
     return result
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,save_catalog)
    return send(201 if method=='POST' else 200,result)
   counter_route=re.fullmatch(r'/api/clients/([0-9]+)/order-counter',path)
   if counter_route and method in ('GET','POST'):
    require_ti(u)
    cid=int(counter_route[1])
    if method=='GET':return send(200,order_counter(c,cid))
    if body.get('confirm')!='REINICIAR':raise APIError(422,'Digite REINICIAR para confirmar.')
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),hashlib.sha256((method+path).encode()+raw).hexdigest(),lambda:reset_order_counter(c,u,cid))
    return send(200,result)
   status_route=re.fullmatch(r'/api/orders/([0-9]+)/status',path)
   if status_route and method=='PUT':
    require(u,'orders',True);require(u,'clients')
    status=body.get('status')
    if status not in ORDER_STATUSES or set(body)!={'status'}:raise APIError(422,'Escolha uma situação válida.')
    rid=int(status_route[1]);version=environ.get('HTTP_IF_MATCH','')
    fingerprint=hashlib.sha256((method+path+version).encode()+raw).hexdigest()
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,lambda:change_order_status(c,u,rid,status,version))
    return send(200,result)
   if path=='/api/backups' and method in ('GET','POST'):
    require_ti(u)
    if method=='POST':
     name=make_backup()
     audit(c,u,'create','backups',None)
     return send(201,{'name':name})
    return send(200,[{'name':p.name,'size':metadata.st_size,'created':dt.datetime.fromtimestamp(metadata.st_mtime,dt.timezone.utc).isoformat()} for p,metadata in list_backups()])
   backup_route=re.fullmatch(r'/api/backups/([^/]+)',path)
   if backup_route and method in ('GET','DELETE'):
    require_ti(u)
    name=backup_route[1]
    if not BACKUP_NAME.fullmatch(name):raise APIError(404,'Backup não encontrado.')
    archive=DATA/name
    if method=='DELETE':
     if body.get('confirm') is not True:raise APIError(422,'Confirme a exclusão definitiva.')
     c.execute('BEGIN IMMEDIATE')
     if archive.is_symlink() or not archive.is_file():raise APIError(404,'Backup não encontrado.')
     try:archive.unlink()
     except FileNotFoundError:raise APIError(404,'Backup não encontrado.')
     except PermissionError:raise APIError(409,'O arquivo está em uso ou não pode ser removido agora.')
     audit(c,u,'delete','backups',None)
     return send(200,{'deleted':name})
    if archive.is_symlink() or not archive.is_file():raise APIError(404,'Backup não encontrado.')
    try:stream=archive.open('rb')
    except FileNotFoundError:raise APIError(404,'Backup não encontrado.')
    try:
     start_response('200 OK',headers+[('Content-Type','application/gzip'),('Content-Length',str(os.fstat(stream.fileno()).st_size)),('Content-Disposition',f'attachment; filename="{name}"')])
    except Exception:
     stream.close();raise
    from wsgiref.util import FileWrapper
    return FileWrapper(stream,1024*1024)
   if path=='/api/users':
    require(u,'access_control',method!='GET')
    if method=='GET':
     query="SELECT * FROM users WHERE active>=0"+(" AND role='staff'" if u['role']!='ti' else "")+" ORDER BY name"
     return send(200,[user_public(r) for r in c.execute(query)])
    if method=='POST':
     username=str(body.get('username','')).strip().lower();password=str(body.get('password',''))
     role=body.get('role');permissions=body.get('permissions',{})
     if username=='adm/ti' or not username or len(username)>100 or not 8<=len(password)<=128 or role not in ('admin','staff') or not str(body.get('name','')).strip():
      raise APIError(422,'Informe nome, usuário, perfil e senha com pelo menos 8 caracteres.')
     require_ti(u)
     validate_permissions(permissions)
     if body.get('employee_id'):get_record(c,body['employee_id'],'employees')
     rid=c.execute('INSERT INTO users(username,name,password,role,permissions,employee_id) VALUES(?,?,?,?,?,?)',(username,body['name'],password_hash(password),role,json.dumps(permissions),body.get('employee_id') or None)).lastrowid
     audit(c,u,'create','users',rid)
     return send(201,{'id':rid})
   user_route=re.fullmatch(r'/api/users/([0-9]+)(/revoke)?',path)
   if user_route and method in ('PUT','DELETE','POST'):
    rid=int(user_route[1])
    require(u,'access_control',True)
    c.execute('BEGIN IMMEDIATE')
    target=c.execute('SELECT * FROM users WHERE id=? AND active>=0',(rid,)).fetchone()
    if not target:raise APIError(404,'Usuário não encontrado.')
    if target['role']=='ti' or (target['role']!='staff' and u['role']!='ti') or rid==u['id']:
     raise APIError(403,'Este acesso não pode ser alterado por aqui.')
    if user_route[2] and method=='POST':
     action='revoke'
    elif not user_route[2] and method=='DELETE':
     c.execute("UPDATE users SET active=-1,username=?,name='Acesso excluído',password=?,permissions='{}',employee_id=NULL WHERE id=?",('excluido-'+secrets.token_hex(16),password_hash(secrets.token_urlsafe(32)),rid))
     action='delete-access'
    elif not user_route[2] and method=='PUT':
     if not body or set(body)-{'active','password','permissions'}:raise APIError(422,'Campos inválidos para atualização do acesso.')
     if 'permissions' in body:
      require_ti(u)
      validate_permissions(body['permissions'])
      c.execute('UPDATE users SET permissions=? WHERE id=?',(json.dumps(body['permissions']),rid))
     if 'active' in body:
      if body['active'] not in (0,1):raise APIError(422,'Ativação inválida.')
      c.execute('UPDATE users SET active=? WHERE id=?',(body['active'],rid))
     if 'password' in body:
      if not isinstance(body['password'],str) or not 8<=len(body['password'])<=128:raise APIError(422,'Senha deve ter entre 8 e 128 caracteres.')
      c.execute('UPDATE users SET password=? WHERE id=?',(password_hash(body['password']),rid))
     action='update'
    else:raise APIError(404,'Operação não encontrada.')
    c.execute('DELETE FROM sessions WHERE user_id=?',(rid,))
    audit(c,u,action,'users',rid)
    return send(200,{'ok':True})
   if photo_route and method in ('GET','PUT'):
    rid=int(photo_route.group(1));require(u,'orders',method=='PUT');require(u,'clients')
    if method=='GET':return send(200,order_photo_bundle(c,rid))
    photos=validate_order_photos(body)
    version=environ.get('HTTP_IF_MATCH','')
    fingerprint=hashlib.sha256((method+path+version).encode()+raw).hexdigest()
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,lambda:save_order_photos(c,u,rid,version,photos))
    return send(200,result)
   signature_route=re.fullmatch(r'/api/signatures/([a-z_]+)/([0-9]+)/([a-f0-9]{64})',path)
   if signature_route and method in ('GET','POST'):
    kind,rid,edition=signature_route.groups()
    return send(200,document_signatures(c,u,method,kind,int(rid),edition,body,environ.get('HTTP_IF_MATCH','')))
   purge_route=re.fullmatch(r'/api/trash(?:/([a-f0-9]{32}))?',path)
   if purge_route and method=='DELETE':
    tid=purge_route.group(1)
    fingerprint=hashlib.sha256((method+path).encode()+raw).hexdigest()
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,lambda:purge_trash(c,u,tid,body))
    c.commit()
    try:clean_purged_uploads(c)
    except sqlite3.OperationalError:c.rollback()
    return send(200,result)
   if path=='/api/trash' and method=='GET':
    if u['role'] not in ('admin','ti'):raise APIError(403,'A lixeira é restrita aos administradores.')
    return send(200,[{**{k:r[k] for k in ('id','kind','record_id','label','deleted_at')},'counts':trash_counts(json.loads(r['payload']))} for r in c.execute('SELECT id,kind,record_id,label,payload,deleted_at FROM trash WHERE restored_at IS NULL ORDER BY deleted_at DESC')])
   if path.startswith('/api/trash/') and path.endswith('/restore') and method=='POST':
    tid=path.split('/')[3]
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),hashlib.sha256((method+path).encode()).hexdigest(),lambda:restore_trash(c,u,tid))
    return send(200,result)
   deletion_parts=path.strip('/').split('/')
   if len(deletion_parts)==4 and deletion_parts[-1]=='deletion-preview' and method=='GET':
    require_ti(u)
    kind=deletion_parts[1];rid=int(deletion_parts[2]);plan=deletion_plan(c,u,kind,rid)
    return send(200,{'counts':trash_counts(plan),'version':plan[0][1].get('version'),'cascade':len(plan)>1,'label':plan[0][1]['name'] if kind=='documents' else str(json.loads(plan[0][1]['data']).get('name') or json.loads(plan[0][1]['data']).get('description') or kind)})
   if len(deletion_parts)==3 and method=='DELETE' and deletion_parts[1] in set(FIELDS)|{'documents'}:
    require_ti(u)
    kind=deletion_parts[1];rid=int(deletion_parts[2])
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),hashlib.sha256((method+path).encode()+raw+environ.get('HTTP_IF_MATCH','').encode()).hexdigest(),lambda:send_to_trash(c,u,kind,rid,environ.get('HTTP_IF_MATCH',''),body.get('cascade') is True))
    return send(200,result)
   if path=='/api/audit' and method=='GET':
    require_ti(u)
    return send(200,[dict(r) for r in c.execute('SELECT * FROM audit ORDER BY id DESC LIMIT 200')])
   if path=='/api/finance/overview' and method=='GET':
    require(u,'finance')
    query=parse_qs(environ.get('QUERY_STRING',''))
    try:
     start=dt.date.fromisoformat(query.get('start',[''])[0]).isoformat()
     end=dt.date.fromisoformat(query.get('end',[''])[0]).isoformat()
    except ValueError: raise APIError(422,'Informe um período válido.')
    if start>end: raise APIError(422,'A data inicial deve ser anterior ou igual à final.')
    scope=query.get('scope',[''])[0]
    if scope and scope!='internal':scope=str(get_record(c,int(scope),'clients')['id'])
    clients=[{'id':row['id'],'name':json.loads(row['data'])['name']} for row in c.execute(
     "SELECT id,data FROM records WHERE kind='clients' AND deleted_at IS NULL")]
    return send(200,{'clients':clients,**financial_period(c,start,end,scope)})
   if path=='/api/reports' and method=='GET':
    require(u,'reports')
    query=parse_qs(environ.get('QUERY_STRING',''));start=query.get('start',[''])[0];end=query.get('end',[''])[0]
    kind=query.get('kind',['orders'])[0]
    if kind not in ('orders','finance','equipment','stock','full','monthly_service'):raise APIError(422,'Tipo de relatório inválido.')
    if kind=='monthly_service':
     for module in ('clients','orders','preventive'):require(u,module)
    elif kind!='full':require(u,kind)
    try: start=dt.date.fromisoformat(start).isoformat();end=dt.date.fromisoformat(end).isoformat()
    except ValueError: raise APIError(422,'Informe um período válido.')
    if start>end: raise APIError(422,'Período inválido.')
    client_id=query.get('client_id',[''])[0];technician=query.get('technician',[''])[0];status_filter=query.get('status',[''])[0]
    if client_id:client_id=int(client_id);get_record(c,client_id,'clients')
    if kind=='monthly_service':
     if not client_id:raise APIError(422,'Selecione a empresa para o relatório de serviços.')
     return send(200,monthly_service_report(c,u,client_id,start,end))
    def selected(d):return (not client_id or d.get('client_id')==client_id)
    orders=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='orders' AND deleted_at IS NULL") if start<=json.loads(r['data'])['date']<=end and selected(json.loads(r['data'])) and (not technician or json.loads(r['data']).get('technician','')==technician) and (not status_filter or json.loads(r['data']).get('status')==status_filter)] if permitted(u,'orders') else []
    result={'kind':kind,'start':start,'end':end,'generated_at':now(),'client_id':client_id or None,'technician':technician,'status':status_filter,'orders':orders,'total':len(orders),'completed':sum(o['status']=='Concluída' for o in orders)}
    result['by_day']=[{'date':day,'total':sum(o['date']==day for o in orders),'completed':sum(o['date']==day and o['status']=='Concluída' for o in orders)} for day in sorted({o['date'] for o in orders})]
    if permitted(u,'clients'):result['clients']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='clients' AND deleted_at IS NULL") if not client_id or r['id']==client_id]
    if permitted(u,'equipment'):result['equipment']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='equipment' AND deleted_at IS NULL") if selected(json.loads(r['data']))]
    if permitted(u,'stock'):
     movements=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='movements' AND deleted_at IS NULL")]
     result['stock']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='stock' AND deleted_at IS NULL")]
     for item in result['stock']:item['quantity']=sum(m['quantity'] for m in movements if m['stock_id']==item['id'])
    if permitted(u,'finance'):
     ledger=financial_period(c,start,end,str(client_id) if client_id else '')
     result['finance']=ledger['entries']
     result['finance_totals']=ledger['totals']
     result['received_cents']=ledger['totals']['received']
     result['paid_cents']=ledger['totals']['paid']
    return send(200,result)
   if path=='/api/documents/upload' and method=='POST':
    require(u,'documents',True)
    client=int(environ.get('HTTP_X_CLIENT_ID','0'));get_record(c,client,'clients')
    category=environ.get('HTTP_X_CATEGORY','technical')
    if category not in ('technical','fiscal'): raise APIError(422,'Categoria inválida.')
    if category=='fiscal': require(u,'finance',True)
    mime=environ.get('CONTENT_TYPE','').split(';')[0]
    signatures={'application/pdf':raw.startswith(b'%PDF-'),'image/jpeg':raw.startswith(b'\xff\xd8\xff'),'image/png':raw.startswith(b'\x89PNG\r\n\x1a\n'),'image/webp':raw.startswith(b'RIFF') and raw[8:12]==b'WEBP'}
    if not raw or not signatures.get(mime): raise APIError(422,'Envie PDF, JPEG, PNG ou WebP válido.')
    name=Path(unquote(environ.get('HTTP_X_FILE_NAME','arquivo')).replace('\\','/')).name[:180]
    digest=hashlib.sha256(raw).hexdigest(); filename=digest+{'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[mime]
    fingerprint=hashlib.sha256(raw+str(client).encode()+category.encode()).hexdigest()
    def upload():
     duplicate=c.execute('SELECT id,deleted_at FROM documents WHERE client_id=? AND hash=?',(client,digest)).fetchone()
     if duplicate: raise APIError(409,'Este arquivo está na lixeira. Um administrador pode restaurá-lo.' if duplicate['deleted_at'] else 'Este arquivo já está salvo para este cliente.')
     (DATA/'uploads'/filename).write_bytes(raw)
     # O maior ID do histórico evita reutilizar um endereço de anexo excluído.
     rid=c.execute("SELECT max(COALESCE((SELECT MAX(id) FROM documents),0),COALESCE((SELECT MAX(record_id) FROM audit WHERE kind='documents' AND action='upload'),0))+1").fetchone()[0]
     c.execute('INSERT INTO documents(id,client_id,name,mime,size,category,hash,path,created,author) VALUES(?,?,?,?,?,?,?,?,?,?)',(rid,client,name,mime,len(raw),category,digest,filename,now(),u['id']))
     audit(c,u,'upload','documents',rid);return {'id':rid}
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,upload);return send(201,result)
   if path=='/api/documents' and method=='GET':
    require(u,'documents'); query=parse_qs(environ.get('QUERY_STRING','')); client=int(query.get('client_id',['0'])[0])
    return send(200,[dict(r) for r in c.execute('SELECT id,client_id,name,mime,size,category,created FROM documents WHERE client_id=? AND deleted_at IS NULL ORDER BY id DESC',(client,)) if r['category']!='fiscal' or permitted(u,'finance')])
   if path.startswith('/api/documents/') and method=='GET':
    require(u,'documents');r=c.execute('SELECT * FROM documents WHERE id=? AND deleted_at IS NULL',(int(path.rsplit('/',1)[1]),)).fetchone()
    if not r: raise APIError(404,'Arquivo não encontrado.')
    if r['category']=='fiscal': require(u,'finance')
    try:contents=(DATA/'uploads'/r['path']).read_bytes()
    except FileNotFoundError:raise APIError(404,'Arquivo não encontrado.')
    return send(200,contents,r['mime'],[('Content-Disposition','attachment; filename="documento'+Path(r['path']).suffix+'"')])
   parts=path.strip('/').split('/');kind=parts[1] if len(parts)>1 else ''
   if kind not in FIELDS or len(parts)>3: raise APIError(404,'Rota não encontrada.')
   require(u,{'movements':'stock','contracts':'finance'}.get(kind,kind),method in ('POST','PUT','DELETE'))
   if kind=='sales_inventory':require(u,'finance',method in ('POST','PUT','DELETE'))
   if kind in ('equipment','orders','purchase_orders','preventive','withdrawals','contracts'): require(u,'clients')
   rid=int(parts[2]) if len(parts)==3 else None
   if method=='GET':
    if rid: return send(200,get_record(c,rid,kind))
    rows=[record(r) for r in c.execute('SELECT * FROM records WHERE kind=? AND deleted_at IS NULL ORDER BY id DESC',(kind,))]
    if kind=='stock':
     for row in rows:
      row['quantity']=sum(json.loads(m['data'])['quantity'] for m in c.execute("SELECT data FROM records WHERE kind='movements' AND deleted_at IS NULL") if json.loads(m['data'])['stock_id']==row['id'])
    return send(200,rows)
   if method not in ('POST','PUT') or (method=='PUT' and not rid) or (method=='POST' and rid): raise APIError(404,'Operação não encontrada.')
   if kind=='movements' and method=='PUT': raise APIError(422,'Movimentações são imutáveis; registre uma compensação.')
   fingerprint=hashlib.sha256((method+path).encode()+raw+environ.get('HTTP_IF_MATCH','').encode()).hexdigest()
   def save():
    photos=validate_order_photos(body) if new_order and 'photos' in body else []
    fields={k:v for k,v in body.items() if k!='photos'} if new_order else body
    d=validate(c,kind,fields)
    if kind=='orders' and rid:
     old_order=get_record(c,rid,kind)
     if old_order.get('order_company_id') and d['client_id']!=old_order['order_company_id']:
      raise APIError(422,'A empresa de uma OS numerada não pode ser alterada.')
     for field in ('order_number','order_series','order_company_id'):
      if field in old_order:d[field]=old_order[field]
     changed=any(old_order.get(key,'')!=d.get(key,'') for key in FIELDS['orders'])
     if not changed and 'document_status' in old_order:d['document_status']=old_order['document_status']
    if kind=='orders' and not rid:
     cid=d['client_id']
     counter=order_counter(c,cid)
     d.update(order_number=counter['next'],order_series=counter['series'],order_company_id=cid)
     set_order_counter(c,cid,{'series':counter['series'],'next':counter['next']+1})
    if kind=='movements':
     balance=sum(json.loads(m['data'])['quantity'] for m in c.execute("SELECT data FROM records WHERE kind='movements' AND deleted_at IS NULL") if json.loads(m['data'])['stock_id']==d['stock_id'])
     if balance+d['quantity']<0: raise APIError(409,'Estoque insuficiente.')
    if rid:
     old=get_record(c,rid,kind)
     if environ.get('HTTP_IF_MATCH')!=str(old['version']): raise APIError(409,'Este registro foi alterado por outra pessoa. Atualize os dados e revise sua edição.')
     c.execute('UPDATE records SET data=?,version=version+1,updated=?,dedupe=? WHERE id=?',(json.dumps(d),now(),dedupe_key(kind,d),rid));new_id=rid
    else:
     new_id=c.execute('INSERT INTO records(kind,data,created,updated,author,dedupe) VALUES(?,?,?,?,?,?)',(kind,json.dumps(d),now(),now(),u['id'],dedupe_key(kind,d))).lastrowid
    if photos:
     c.execute('INSERT INTO order_photos (order_id,photos) VALUES (?,?)',(new_id,json.dumps(photos,ensure_ascii=False)))
    audit(c,u,'update' if rid else 'create',kind,new_id);return get_record(c,new_id,kind)
   result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,save);return send(200 if rid else 201,result)
 except (APIError,catalog.CatalogError) as e: return send(e.status,{'error':e.message})
 except sqlite3.IntegrityError: return send(409,{'error':'Já existe um registro com este documento, série, código ou usuário.'})
 except (ValueError,TypeError,KeyError): return send(422,{'error':'Dados inválidos. Revise o formulário.'})
 except Exception:
  import traceback
  traceback.print_exc();return send(500,{'error':'Não foi possível concluir a operação. Tente novamente.'})

class ThreadingServer(ThreadingMixIn,WSGIServer): daemon_threads=True

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('command',choices=['serve','create-admin','backup']);parser.add_argument('--host',default='127.0.0.1');parser.add_argument('--port',type=int,default=8080);args=parser.parse_args();init()
 if args.command=='create-admin':
  username=input('Usuário: ').strip().lower();name=input('Nome: ').strip();pwd=getpass.getpass('Senha (mínimo 8 caracteres): ')
  if not username or not name or not 8<=len(pwd)<=128: raise SystemExit('Dados inválidos.')
  with db() as c: c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',(username,name,password_hash(pwd),'admin','{}'))
  print('Administrador criado.')
 elif args.command=='backup':
  print(DATA/make_backup())

 else:
  print(f'Pioneiro HUB em http://{args.host}:{args.port}')
  with make_server(args.host,args.port,app,server_class=ThreadingServer) as server: server.serve_forever()
