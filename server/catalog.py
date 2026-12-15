"""Published catalog snapshots and aggregate interaction counts."""
import base64
import binascii
import datetime as dt
import json
import re
import time
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit

SITE = 'https://pvmambembe31.github.io/pioneiro-vitrine-digital/'
CONDITIONS = ('Novo', 'Usado', 'Recondicionado', 'Não informado')
AVAILABILITY = ('Disponível', 'Sob consulta', 'Indisponível')
CODE = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,63}')
JPEG = 'data:image/jpeg;base64,'
_limit_lock = Lock()
_rate = {}


class CatalogError(Exception):
 def __init__(self, status, message):
  self.status, self.message = status, message


def init_catalog(connection):
 connection.executescript("""
 CREATE TABLE IF NOT EXISTS catalog_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, folded TEXT NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 1
 );
 CREATE TABLE IF NOT EXISTS catalog_products (
  code TEXT PRIMARY KEY COLLATE NOCASE, draft TEXT NOT NULL, live TEXT, photo BLOB, live_photo BLOB,
  category_id INTEGER NOT NULL REFERENCES catalog_categories(id), version INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS catalog_daily (
  day TEXT NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day,code,kind)
 );
 """)
 connection.execute('BEGIN IMMEDIATE')
 if connection.execute("SELECT 1 FROM hub_settings WHERE key='catalog-seed-v1'").fetchone():return
 categories = {}
 for name in ('Bombas de vácuo','Compressores','Cadeiras odontológicas','Canetas odontológicas'):
  categories[name] = connection.execute('INSERT INTO catalog_categories(name,folded) VALUES(?,?)',(name,name.casefold())).lastrowid
 for item in json.loads(Path(__file__).with_name('catalog_seed.json').read_text(encoding='utf-8')):
  name = 'Bombas de vácuo' if item['linha']=='Bombas de vácuo' else 'Compressores'
  category_id = categories[name]
  source = item['fonte']
  entry = dict(name=item['modelo'], brand=item['marca'], model=item['modelo'], line=item['linha'],
               category_id=category_id, description=item['indicacao'], condition='Não informado',
               condition_detail='', price_cents=None, availability='Sob consulta', warranty='',
               image_url=item['imagem'] if item['imagem'].startswith('https://') else SITE+item['imagem'],
               reference=SITE+'referencia.html?modelo='+item['id'] if source.startswith('https://') else SITE+source,
               specs=list(item['ficha'].items()), capacity=item['limite'], inventory_code='', authorized=False)
  payload = json.dumps(entry,ensure_ascii=False)
  connection.execute('INSERT INTO catalog_products(code,draft,live,category_id) VALUES(?,?,?,?)',
                     (item['id'],payload,json.dumps(public_fields(entry),ensure_ascii=False),category_id))
 connection.execute("INSERT INTO hub_settings(key,value) VALUES('catalog-seed-v1','1')")


def field(body, key, max_size, required=False):
 value = body.get(key,'')
 if not isinstance(value,str) or len(value)>max_size or (required and not value.strip()):
  raise CatalogError(422,'Revise o campo '+key+'.')
 return value.strip()


def https_url(body,key):
 value = field(body,key,1500)
 if value:
  parts=urlsplit(value)
  if parts.scheme!='https' or not parts.hostname or parts.username is not None or parts.password is not None or any(ch.isspace() for ch in value):
   raise CatalogError(422,'Use um endereço HTTPS válido em foto ou referência.')
 return value


def public_fields(product):
 return {key:product[key] for key in ('name','brand','model','line','category_id','description','condition',
            'condition_detail','price_cents','availability','warranty','image_url','reference','specs','capacity','authorized')}


def category_record(connection,rid):
 row=connection.execute('SELECT id,name,version FROM catalog_categories WHERE id=?',(rid,)).fetchone()
 if row is None:raise CatalogError(404,'Categoria não encontrada.')
 return dict(row)


def categories(connection):
 return [dict(row) for row in connection.execute('SELECT id,name,version FROM catalog_categories ORDER BY name COLLATE NOCASE')]


def verify_version(row,version):
 if version!=str(row['version']):raise CatalogError(409,'O cadastro mudou. Atualize e confira antes de editar.')


def save_category(connection,rid,method,body,version):
 if rid:verify_version(category_record(connection,rid),version)
 if method=='DELETE':
  products=connection.execute('SELECT category_id,live FROM catalog_products WHERE archived=0')
  if any(row['category_id']==rid or (row['live'] and json.loads(row['live'])['category_id']==rid) for row in products):
   raise CatalogError(409,'Mova ou arquive os produtos dessa categoria antes de excluí-la.')
  # Archived drafts retain their categories for historical reports.
  if connection.execute('SELECT 1 FROM catalog_products WHERE category_id=?',(rid,)).fetchone():
   fallback=connection.execute('SELECT id FROM catalog_categories WHERE id<>? ORDER BY id LIMIT 1',(rid,)).fetchone()
   if fallback is None:raise CatalogError(409,'Crie uma categoria para manter a referência dos produtos arquivados.')
   connection.execute('UPDATE catalog_products SET category_id=? WHERE category_id=? AND archived=1',(fallback['id'],rid))
  connection.execute('DELETE FROM catalog_categories WHERE id=?',(rid,))
  return {'id':rid}
 name=field(body,'name',90,True)
 if rid:
  connection.execute('UPDATE catalog_categories SET name=?, folded=?, version=version+1 WHERE id=?',(name,name.casefold(),rid))
 else:
  rid=connection.execute('INSERT INTO catalog_categories(name,folded) VALUES(?,?)',(name,name.casefold())).lastrowid
 return category_record(connection,rid)


def product_row(connection,code):
 row=connection.execute('SELECT * FROM catalog_products WHERE code=? AND archived=0',(code,)).fetchone()
 if row is None:raise CatalogError(404,'Produto não encontrado.')
 return row


def product_record(row):
 draft=json.loads(row['draft'])
 published=bool(row['live'])
 same_photo=row['same_photo'] if 'same_photo' in row.keys() else row['photo']==row['live_photo']
 return {**draft,'code':row['code'],'version':row['version'],'published':published,
         'pending':published and (not same_photo or public_fields(draft)!=json.loads(row['live'])),
         'has_photo':bool(row['photo'])}


def products(connection):
 return [product_record(row) for row in connection.execute("""
  SELECT code,draft,live,version,photo IS NOT NULL AS photo,photo IS live_photo AS same_photo
  FROM catalog_products WHERE archived=0 ORDER BY code
 """)]


def jpeg(value):
 if value is None:return None
 if not isinstance(value,str) or not value.startswith(JPEG) or len(value)>600000:
  raise CatalogError(422,'Adicione uma foto JPEG de até 450 KB após a compactação.')
 try:raw=base64.b64decode(value[len(JPEG):],validate=True)
 except (ValueError,binascii.Error):raise CatalogError(422,'Foto inválida.') from None
 if not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'):
  raise CatalogError(422,'Foto inválida.')
 return raw


def number(body,key,low,high):
 value=body.get(key)
 if value is None:return None
 if type(value) is not int or not low<=value<=high:raise CatalogError(422,'Revise o campo '+key+'.')
 return value


def save_product(connection,code,method,body,version):
 old=product_row(connection,code) if code else None
 if old is not None:verify_version(old,version)
 if method=='DELETE':
  connection.execute('UPDATE catalog_products SET archived=1, live=NULL, photo=NULL, live_photo=NULL, version=version+1 WHERE code=?',(code,))
  return {'code':code}
 if body.get('action')=='unpublish' and old is not None:
  connection.execute('UPDATE catalog_products SET live=NULL,live_photo=NULL,version=version+1 WHERE code=?',(code,))
  return product_record(product_row(connection,code))
 if body.get('action') not in ('draft','publish'):raise CatalogError(422,'Selecione salvar ou publicar.')
 code = old['code'] if old is not None else field(body,'code',64,True)
 if not CODE.fullmatch(code):raise CatalogError(422,'Use letras, números, ponto, traço ou sublinhado no código.')
 category=category_record(connection,number(body,'category_id',1,2**53-1))
 entry={key:field(body,key,length,key=='name') for key,length in (
  ('name',130),('brand',90),('model',130),('line',90),('description',3000),('condition',30),
  ('condition_detail',1800),('availability',25),('warranty',250),('inventory_code',110)
 )}
 if entry['condition'] not in CONDITIONS or entry['availability'] not in AVAILABILITY:
  raise CatalogError(422,'Selecione a condição e a disponibilidade.')
 if entry['condition'] in ('Usado','Recondicionado') and not entry['condition_detail']:
  raise CatalogError(422,'Descreva o estado do equipamento usado ou recondicionado.')
 specs=body.get('specs',[])
 if not isinstance(specs,list) or len(specs)>25:raise CatalogError(422,'Adicione até 25 especificações.')
 for pair in specs:
  if not isinstance(pair,list) or len(pair)!=2 or any(not isinstance(v,str) or not v.strip() or len(v)>300 for v in pair):
   raise CatalogError(422,'Informe o nome e o valor de cada especificação.')
 entry.update(category_id=category['id'],price_cents=number(body,'price_cents',1,10**10),
              capacity=number(body,'capacity',1,999),image_url=https_url(body,'image_url'),
              reference=https_url(body,'reference'),specs=[[v.strip() for v in pair] for pair in specs],
              authorized=body.get('authorized') is True)
 photo=jpeg(body['photo']) if 'photo' in body else old['photo'] if old is not None else None
 payload=json.dumps(entry,ensure_ascii=False)
 publish=body['action']=='publish'
 live=json.dumps(public_fields(entry),ensure_ascii=False) if publish else old['live'] if old is not None else None
 live_photo=photo if publish else old['live_photo'] if old is not None else None
 if old is None:
  connection.execute('INSERT INTO catalog_products(code,draft,live,photo,live_photo,category_id) VALUES(?,?,?,?,?,?)',
                     (code,payload,live,photo,live_photo,category['id']))
 else:
  connection.execute('UPDATE catalog_products SET draft=?,live=?,photo=?,live_photo=?,category_id=?,version=version+1 WHERE code=?',
                     (payload,live,photo,live_photo,category['id'],code))
 return product_record(product_row(connection,code))


def published(connection):
 names={row['id']:row['name'] for row in categories(connection)}
 result=[]
 for row in connection.execute('SELECT code,live,live_photo IS NOT NULL AS has_photo FROM catalog_products WHERE live IS NOT NULL AND archived=0 ORDER BY code'):
  entry=json.loads(row['live'])
  result.append({**entry,'code':row['code'],'category':names[entry['category_id']],'has_photo':bool(row['has_photo'])})
 return {'products':result}


def photo_for(connection,code,public=True):
 column, condition=('live_photo',' AND live IS NOT NULL') if public else ('photo','')
 row=connection.execute('SELECT '+column+' AS image FROM catalog_products WHERE code=? AND archived=0'+condition,(code,)).fetchone()
 if row is None or row['image'] is None:raise CatalogError(404,'Foto não encontrada.')
 return row['image']


def event(connection,body):
 code=body.get('code','')
 kind=body.get('kind')
 if not isinstance(code,str) or (code and not CODE.fullmatch(code)) or kind not in ('view','whatsapp'):
  raise CatalogError(422,'Evento inválido.')
 if code:
  row=connection.execute('SELECT code FROM catalog_products WHERE code=? AND live IS NOT NULL AND archived=0',(code,)).fetchone()
  if row is None:raise CatalogError(404,'Produto indisponível.')
  code=row['code']
 elif kind!='whatsapp':raise CatalogError(422,'Informe o produto.')
 minute=int(time.time()//60)
 with _limit_lock:
  if _rate.get('minute')!=minute:
   _rate.clear();_rate.update(minute=minute,total=0)
  key=(code,kind)
  if _rate['total']>=360 or _rate.get(key,0)>=60:return
  _rate['total']+=1
  _rate[key]=_rate.get(key,0)+1
 day=str((dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=3)).date())
 connection.execute('INSERT INTO catalog_daily(day,code,kind) VALUES(?,?,?) ON CONFLICT(day,code,kind) DO UPDATE SET total=total+1',(day,code,kind))


def metrics(connection,start,end):
 try:start=dt.date.fromisoformat(start).isoformat(); end=dt.date.fromisoformat(end).isoformat()
 except ValueError:raise CatalogError(422,'Informe um período válido.') from None
 if start>end:raise CatalogError(422,'Informe um período válido.')
 names={row['id']:row['name'] for row in categories(connection)}
 rows={'':{'code':'','name':'Botão geral do site','brand':'','category':'','views':0,'whatsapp':0}}
 for row in connection.execute('SELECT code,draft,live,category_id,archived FROM catalog_products'):
  data=json.loads(row['live'] or row['draft'])
  rows[row['code']]={'code':row['code'],'name':data['name'],'brand':data['brand'],'category':names.get(data['category_id'],''),
                     'archived':bool(row['archived']),'views':0,'whatsapp':0}
 for row in connection.execute('SELECT code,kind,SUM(total) AS count FROM catalog_daily WHERE day BETWEEN ? AND ? GROUP BY code,kind',(start,end)):
  rows[row['code']]['views' if row['kind']=='view' else 'whatsapp']=row['count']
 return {'rows':sorted(rows.values(),key=lambda row:(-row['whatsapp'],-row['views'],row['name'].casefold()))}
