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
from pathlib import Path
import secrets
import sqlite3
import time
from contextlib import contextmanager
from urllib.parse import parse_qs, unquote
from wsgiref.simple_server import make_server, WSGIServer
from socketserver import ThreadingMixIn

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('HUB_DATA', ROOT / 'data')).resolve()
ORIGINS = {x.strip() for x in os.environ.get('HUB_ORIGINS', '').split(',') if x.strip()}
MODULES = {'clients', 'equipment', 'orders', 'stock', 'movements', 'finance', 'employees', 'reports', 'documents'}
FIELDS = {
 'clients': {'name','document','contact','phone','email','address','contract','notes'},
 'equipment': {'client_id','unit','room','name','brand','model','serial','asset_tag','status','notes'},
 'orders': {'client_id','equipment_id','technician','date','type','issue','condition','services','notes','status'},
 'stock': {'name','sku','unit','minimum'},
 'movements': {'stock_id','quantity','reason','order_id'},
 'finance': {'client_id','description','date','amount_cents','type','status'},
 'employees': {'name','email','phone','job','active'},
}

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
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, permissions TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, employee_id INTEGER);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created TEXT NOT NULL,updated TEXT NOT NULL,author INTEGER NOT NULL REFERENCES users(id),dedupe TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS unique_record ON records(kind,dedupe) WHERE dedupe IS NOT NULL;
  CREATE TABLE IF NOT EXISTS requests(user_id INTEGER NOT NULL,key TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(user_id,key));
  CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY,client_id INTEGER NOT NULL REFERENCES records(id),name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,category TEXT NOT NULL,hash TEXT NOT NULL,path TEXT NOT NULL,created TEXT NOT NULL,author INTEGER NOT NULL REFERENCES users(id),UNIQUE(client_id,hash));
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at TEXT NOT NULL,user_id INTEGER NOT NULL,action TEXT NOT NULL,kind TEXT NOT NULL,record_id INTEGER);
  CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until REAL NOT NULL);
  ''')

def password_hash(password):
 salt=secrets.token_hex(16)
 return salt+':'+hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(),600000).hex()

def check_password(password, saved):
 salt,digest=saved.split(':')
 return hmac.compare_digest(digest,hashlib.pbkdf2_hmac('sha256',password.encode(),salt.encode(),600000).hex())

def permitted(user, module, write=False):
 return user['role']=='admin' or ('write' if write else 'read') in json.loads(user['permissions']).get(module,[])

def require(user, module, write=False):
 if not permitted(user,module,write): raise APIError(403,'Seu acesso não permite esta operação.')

def user_public(u):
 return {k:u[k] for k in ('id','username','name','role','permissions','active','employee_id')} | {'permissions':json.loads(u['permissions'])}

def audit(c,u,action,kind,rid): c.execute('INSERT INTO audit(at,user_id,action,kind,record_id) VALUES(?,?,?,?,?)',(now(),u['id'],action,kind,rid))
def record(r): return {'id':r['id'],'version':r['version'],'created':r['created'],'updated':r['updated'],**json.loads(r['data'])}
def get_record(c, rid, kind):
 r=c.execute('SELECT * FROM records WHERE id=? AND kind=?',(rid,kind)).fetchone()
 if not r: raise APIError(422,'Registro relacionado não encontrado: '+kind)
 return record(r)

def validate(c,kind,body):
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
 if kind=='orders' and d['status'] not in ['Aberta','Em andamento','Aguardando peça','Concluída','Cancelada']: raise APIError(422,'Situação de OS inválida.')
 if kind=='finance':
  if d['type'] not in ['Receita','Despesa'] or d['status'] not in ['Pendente','Pago']: raise APIError(422,'Lançamento inválido.')
  try: d['amount_cents']=int(d['amount_cents'])
  except (ValueError,TypeError): raise APIError(422,'Valor inválido.')
  if not 0<d['amount_cents']<10**12: raise APIError(422,'Informe valor positivo.')
 if kind in ('stock','movements'):
  key='minimum' if kind=='stock' else 'quantity'
  try: d[key]=int(d.get(key,0))
  except (ValueError,TypeError): raise APIError(422,'Informe quantidade inteira.')
  if abs(d[key])>1000000000 or (kind=='stock' and d[key]<0) or (kind=='movements' and d[key]==0): raise APIError(422,'Quantidade inválida.')
 return d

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

def app(environ,start_response):
 origin=environ.get('HTTP_ORIGIN','')
 headers=[('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),('Referrer-Policy','no-referrer')]
 if origin in ORIGINS: headers += [('Access-Control-Allow-Origin',origin),('Vary','Origin'),('Access-Control-Allow-Headers','Authorization, Content-Type, Idempotency-Key, If-Match, X-File-Name, X-Client-Id, X-Category'),('Access-Control-Allow-Methods','GET, POST, PUT, OPTIONS')]
 def send(status,payload,mime='application/json; charset=utf-8',extra=None):
  raw=json.dumps(payload,ensure_ascii=False).encode() if mime.startswith('application/json') else payload
  labels={200:'OK',201:'Created',204:'No Content',400:'Bad Request',401:'Unauthorized',403:'Forbidden',404:'Not Found',409:'Conflict',413:'Payload Too Large',422:'Unprocessable Entity',429:'Too Many Requests',500:'Internal Server Error'}
  start_response(f'{status} {labels.get(status,"Error")}',headers+[('Content-Type',mime),('Content-Length',str(len(raw)))]+(extra or [])); return [raw]
 try:
  path=unquote(environ.get('PATH_INFO','/')); method=environ['REQUEST_METHOD']
  if method=='OPTIONS': return send(204,b'','text/plain')
  if not path.startswith('/api/'):
   if method!='GET': raise APIError(404,'Página não encontrada.')
   target=(ROOT/'hub'/('index.html' if path=='/' else path.lstrip('/'))).resolve()
   if not target.is_relative_to(ROOT/'hub') or not target.is_file(): raise APIError(404,'Página não encontrada.')
   return send(200,target.read_bytes(),mimetypes.guess_type(str(target))[0] or 'application/octet-stream', [('Content-Security-Policy',"default-src 'self'; connect-src 'self' https:; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'")])
  try: size=int(environ.get('CONTENT_LENGTH') or 0)
  except ValueError: raise APIError(400,'Tamanho inválido.')
  if size>15*1024*1024: raise APIError(413,'Arquivo excede 15 MB.')
  raw=environ['wsgi.input'].read(size) if method in ('POST','PUT') else b''
  if path!='/api/documents/upload' and size>65536: raise APIError(413,'Formulário muito grande.')
  body={}
  if raw and path!='/api/documents/upload':
   try: body=json.loads(raw)
   except (ValueError,UnicodeError): raise APIError(400,'JSON inválido.')
   if not isinstance(body,dict): raise APIError(400,'Formulário inválido.')
  with db() as c:
   if path=='/api/login' and method=='POST':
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
    c.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),u['id'],0 if persistent else time.time()+28800))
    return send(200,{'token':token,'user':user_public(u),'persistent':persistent})
   token=environ.get('HTTP_AUTHORIZATION','').removeprefix('Bearer ')
   hashed=hashlib.sha256(token.encode()).hexdigest()
   u=c.execute('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND (s.expires=0 OR s.expires>?) AND u.active=1',(hashed,time.time())).fetchone()
   if not u: raise APIError(401,'Entre com seu usuário e senha.')
   if path=='/api/me' and method=='GET': return send(200,user_public(u))
   if path=='/api/account' and method=='POST':
    password=str(body.get('new_password',''))
    if not 8<=len(password)<=128:raise APIError(422,'Use uma senha entre 8 e 128 caracteres.')
    c.execute('UPDATE users SET password=? WHERE id=?',(password_hash(password),u['id']))
    c.execute('DELETE FROM sessions WHERE user_id=? AND token<>?',(u['id'],hashed))
    audit(c,u,'password','users',u['id']);return send(200,{'ok':True})
   if path=='/api/session/persist' and method=='POST':
    c.execute('UPDATE sessions SET expires=0 WHERE token=?',(hashed,));return send(200,{'ok':True,'persistent':True})
   if path=='/api/logout' and method=='POST':
    c.execute('DELETE FROM sessions WHERE token=?',(hashed,)); return send(200,{'ok':True})
   if path=='/api/users':
    if u['role']!='admin': raise APIError(403,'Apenas administradores gerenciam acessos.')
    if method=='GET': return send(200,[user_public(r) for r in c.execute('SELECT * FROM users ORDER BY name')])
    if method=='POST':
     username=str(body.get('username','')).strip().lower();password=str(body.get('password','')); role=body.get('role');permissions=body.get('permissions',{})
     if not username or len(username)>100 or not 8<=len(password)<=128 or role not in ('admin','staff') or not str(body.get('name','')).strip(): raise APIError(422,'Informe nome, usuário, perfil e senha com pelo menos 8 caracteres.')
     if not isinstance(permissions,dict) or any(k not in MODULES or not isinstance(v,list) or any(p not in ('read','write') for p in v) or ('write' in v and 'read' not in v) for k,v in permissions.items()): raise APIError(422,'Permissões inválidas.')
     if body.get('employee_id'): get_record(c,body['employee_id'],'employees')
     rid=c.execute('INSERT INTO users(username,name,password,role,permissions,employee_id) VALUES(?,?,?,?,?,?)',(username,body['name'],password_hash(password),role,json.dumps(permissions),body.get('employee_id') or None)).lastrowid
     audit(c,u,'create','users',rid);return send(201,{'id':rid})
   if path.startswith('/api/users/') and method=='PUT':
    if u['role']!='admin': raise APIError(403,'Apenas administradores gerenciam acessos.')
    rid=int(path.rsplit('/',1)[1]); target=c.execute('SELECT * FROM users WHERE id=?',(rid,)).fetchone()
    if not target: raise APIError(404,'Usuário não encontrado.')
    if set(body)-{'active','password','permissions'}: raise APIError(422,'Campos inválidos para atualização do acesso.')
    if 'permissions' in body:
     permissions=body['permissions']
     if not isinstance(permissions,dict) or any(k not in MODULES or not isinstance(v,list) or any(p not in ('read','write') for p in v) or ('write' in v and 'read' not in v) for k,v in permissions.items()): raise APIError(422,'Permissões inválidas.')
     c.execute('UPDATE users SET permissions=? WHERE id=?',(json.dumps(permissions),rid))
    if 'active' in body:
     if body['active'] not in (0,1): raise APIError(422,'Ativação inválida.')
     if rid==u['id'] and not body['active']: raise APIError(422,'Você não pode desativar seu próprio acesso.')
     c.execute('UPDATE users SET active=? WHERE id=?',(body['active'],rid))
    if 'password' in body:
     if not 8<=len(str(body['password']))<=128: raise APIError(422,'Senha deve ter entre 8 e 128 caracteres.')
     c.execute('UPDATE users SET password=? WHERE id=?',(password_hash(body['password']),rid))
    c.execute('DELETE FROM sessions WHERE user_id=?',(rid,));audit(c,u,'update','users',rid);return send(200,{'ok':True})
   if path=='/api/audit' and method=='GET':
    if u['role']!='admin': raise APIError(403,'Acesso restrito.')
    return send(200,[dict(r) for r in c.execute('SELECT * FROM audit ORDER BY id DESC LIMIT 200')])
   if path=='/api/reports' and method=='GET':
    require(u,'reports')
    query=parse_qs(environ.get('QUERY_STRING',''));start=query.get('start',[''])[0];end=query.get('end',[''])[0]
    kind=query.get('kind',['orders'])[0]
    if kind not in ('orders','finance','equipment','stock','full'):raise APIError(422,'Tipo de relatório inválido.')
    if kind!='full':require(u,kind)
    try: dt.date.fromisoformat(start);dt.date.fromisoformat(end)
    except ValueError: raise APIError(422,'Informe um período válido.')
    if start>end: raise APIError(422,'Período inválido.')
    client_id=query.get('client_id',[''])[0];technician=query.get('technician',[''])[0];status_filter=query.get('status',[''])[0]
    if client_id:client_id=int(client_id);get_record(c,client_id,'clients')
    def selected(d):return (not client_id or d.get('client_id')==client_id)
    orders=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='orders'") if start<=json.loads(r['data'])['date']<=end and selected(json.loads(r['data'])) and (not technician or json.loads(r['data']).get('technician','')==technician) and (not status_filter or json.loads(r['data']).get('status')==status_filter)] if permitted(u,'orders') else []
    result={'kind':kind,'start':start,'end':end,'generated_at':now(),'client_id':client_id or None,'technician':technician,'status':status_filter,'orders':orders,'total':len(orders),'completed':sum(o['status']=='Concluída' for o in orders)}
    result['by_day']=[{'date':day,'total':sum(o['date']==day for o in orders),'completed':sum(o['date']==day and o['status']=='Concluída' for o in orders)} for day in sorted({o['date'] for o in orders})]
    if permitted(u,'clients'):result['clients']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='clients'") if not client_id or r['id']==client_id]
    if permitted(u,'equipment'):result['equipment']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='equipment'") if selected(json.loads(r['data']))]
    if permitted(u,'stock'):
     movements=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='movements'")]
     result['stock']=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='stock'")]
     for item in result['stock']:item['quantity']=sum(m['quantity'] for m in movements if m['stock_id']==item['id'])
    if permitted(u,'finance'):
     entries=[record(r) for r in c.execute("SELECT * FROM records WHERE kind='finance'") if start<=json.loads(r['data'])['date']<=end and selected(json.loads(r['data']))]
     result['finance']=entries
     result['received_cents']=sum(e['amount_cents'] for e in entries if e['type']=='Receita' and e['status']=='Pago')
     result['paid_cents']=sum(e['amount_cents'] for e in entries if e['type']=='Despesa' and e['status']=='Pago')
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
     duplicate=c.execute('SELECT id FROM documents WHERE client_id=? AND hash=?',(client,digest)).fetchone()
     if duplicate: raise APIError(409,'Este arquivo já está salvo para este cliente.')
     (DATA/'uploads'/filename).write_bytes(raw)
     rid=c.execute('INSERT INTO documents(client_id,name,mime,size,category,hash,path,created,author) VALUES(?,?,?,?,?,?,?,?,?)',(client,name,mime,len(raw),category,digest,filename,now(),u['id'])).lastrowid
     audit(c,u,'upload','documents',rid);return {'id':rid}
    result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,upload);return send(201,result)
   if path=='/api/documents' and method=='GET':
    require(u,'documents'); query=parse_qs(environ.get('QUERY_STRING','')); client=int(query.get('client_id',['0'])[0])
    return send(200,[dict(r) for r in c.execute('SELECT id,client_id,name,mime,size,category,created FROM documents WHERE client_id=? ORDER BY id DESC',(client,)) if r['category']!='fiscal' or permitted(u,'finance')])
   if path.startswith('/api/documents/') and method=='GET':
    require(u,'documents');r=c.execute('SELECT * FROM documents WHERE id=?',(int(path.rsplit('/',1)[1]),)).fetchone()
    if not r: raise APIError(404,'Arquivo não encontrado.')
    if r['category']=='fiscal': require(u,'finance')
    return send(200,(DATA/'uploads'/r['path']).read_bytes(),r['mime'],[('Content-Disposition','attachment; filename="documento'+Path(r['path']).suffix+'"')])
   parts=path.strip('/').split('/');kind=parts[1] if len(parts)>1 else ''
   if kind not in FIELDS or len(parts)>3: raise APIError(404,'Rota não encontrada.')
   require(u,'stock' if kind=='movements' else kind,method in ('POST','PUT'))
   if kind in ('equipment','orders'): require(u,'clients')
   rid=int(parts[2]) if len(parts)==3 else None
   if method=='GET':
    if rid: return send(200,get_record(c,rid,kind))
    rows=[record(r) for r in c.execute('SELECT * FROM records WHERE kind=? ORDER BY id DESC',(kind,))]
    if kind=='stock':
     for row in rows:
      row['quantity']=sum(json.loads(m['data'])['quantity'] for m in c.execute("SELECT data FROM records WHERE kind='movements'") if json.loads(m['data'])['stock_id']==row['id'])
    return send(200,rows)
   if method not in ('POST','PUT') or (method=='PUT' and not rid) or (method=='POST' and rid): raise APIError(404,'Operação não encontrada.')
   if kind=='movements' and method=='PUT': raise APIError(422,'Movimentações são imutáveis; registre uma compensação.')
   fingerprint=hashlib.sha256((method+path).encode()+raw+environ.get('HTTP_IF_MATCH','').encode()).hexdigest()
   def save():
    d=validate(c,kind,body)
    if kind=='movements':
     balance=sum(json.loads(m['data'])['quantity'] for m in c.execute("SELECT data FROM records WHERE kind='movements'") if json.loads(m['data'])['stock_id']==d['stock_id'])
     if balance+d['quantity']<0: raise APIError(409,'Estoque insuficiente.')
    if rid:
     old=get_record(c,rid,kind)
     if environ.get('HTTP_IF_MATCH')!=str(old['version']): raise APIError(409,'Este registro foi alterado por outra pessoa. Atualize os dados e revise sua edição.')
     c.execute('UPDATE records SET data=?,version=version+1,updated=?,dedupe=? WHERE id=?',(json.dumps(d),now(),dedupe_key(kind,d),rid));new_id=rid
    else:
     new_id=c.execute('INSERT INTO records(kind,data,created,updated,author,dedupe) VALUES(?,?,?,?,?,?)',(kind,json.dumps(d),now(),now(),u['id'],dedupe_key(kind,d))).lastrowid
    audit(c,u,'update' if rid else 'create',kind,new_id);return get_record(c,new_id,kind)
   result=mutate(c,u,environ.get('HTTP_IDEMPOTENCY_KEY'),fingerprint,save);return send(200 if rid else 201,result)
 except APIError as e: return send(e.status,{'error':e.message})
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
  import tarfile
  stamp=dt.datetime.now().strftime('%Y%m%d-%H%M%S');backup_db=DATA/f'backup-{stamp}.sqlite3'
  with db() as source, sqlite3.connect(backup_db) as target: source.backup(target)
  archive=DATA/f'backup-{stamp}.tar.gz'
  with tarfile.open(archive,'w:gz') as tar: tar.add(backup_db,arcname='hub.sqlite3');tar.add(DATA/'uploads',arcname='uploads')
  backup_db.unlink();print(archive)
 else:
  print(f'Pioneiro HUB em http://{args.host}:{args.port}')
  with make_server(args.host,args.port,app,server_class=ThreadingServer) as server: server.serve_forever()
