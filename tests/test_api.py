import io
from contextlib import closing
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import app

class HubTest(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();app.DATA=Path(self.temp.name);app.init()
  with app.db() as c:
   for username,role,permissions in [('admin','ti',{}),('tech','staff',{'clients':['read'],'orders':['read','write'],'reports':['read'],'documents':['read']}),('finance','staff',{'finance':['read','write'],'reports':['read'],'orders':['read'],'clients':['read'],'documents':['read','write']})]:
    c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',(username,username,app.password_hash('senha-teste-12345'),role,json.dumps(permissions)))
  self.admin=self.request('POST','login',{'username':'admin','password':'senha-teste-12345'})[1]['token']
  self.tech=self.request('POST','login',{'username':'tech','password':'senha-teste-12345'})[1]['token']
  self.finance=self.request('POST','login',{'username':'finance','password':'senha-teste-12345'})[1]['token']
 def tearDown(self): self.temp.cleanup()
 def request(self,method,path,body=None,token=None,headers=None):
  raw=body if isinstance(body,bytes) else json.dumps(body or {}).encode()
  route,_,query=path.partition('?')
  env={'PATH_INFO':'/api/'+route,'QUERY_STRING':query,'REQUEST_METHOD':method,'CONTENT_LENGTH':str(len(raw)),'wsgi.input':io.BytesIO(raw),'REMOTE_ADDR':'127.0.0.1','HTTP_AUTHORIZATION':'Bearer '+(token or ''),'HTTP_IDEMPOTENCY_KEY':'request-'+str(getattr(self,'counter',0))}
  self.counter=getattr(self,'counter',0)+1;env.update(headers or {})
  status=[];self.response_headers={}
  def start_response(value,headers):
   status.append(value);self.response_headers=dict(headers)
  response=app.app(env,start_response)
  try:result=b''.join(response)
  finally:
   if hasattr(response,'close'):response.close()
  try: result=json.loads(result)
  except ValueError: pass
  return int(status[0].split()[0]),result
 def create(self,kind,body):
  status,result=self.request('POST',kind,body,self.admin);self.assertEqual(status,201,result);return result
 def client(self): return self.create('clients',{'name':'SECONCI','document':'123'})
 def test_catalog_public_snapshot_permissions_and_metrics(self):
  site='https://pvmambembe31.github.io'
  status,legacy=self.request('GET','vitrine')
  self.assertEqual(status,200)
  self.assertEqual(len(legacy['products']),29)
  self.assertEqual(self.request('GET','catalog/products',token=self.tech)[0],403)
  self.assertEqual(self.request('GET','catalog/metrics?start=2020-01-01&end=2099-12-31',token=self.tech)[0],403)
  with app.db() as connection:
   connection.execute("UPDATE users SET permissions=? WHERE username='tech'",(json.dumps({'catalog':['read']}),))
  self.assertEqual(self.request('GET','catalog/products',token=self.tech)[0],200)
  self.assertEqual(self.request('POST','catalog/categories',{'name':'Registros'},self.tech)[0],403)
  status,category=self.request('POST','catalog/categories',{'name':'Registros'},self.admin)
  self.assertEqual(status,201)
  sample={'name':'Registro de teste','code':'REG-01','inventory_code':'INTERNO-77','category_id':category['id'],
          'description':'Registro de exemplo','condition':'Usado','condition_detail':'Testado e limpo','availability':'Disponível',
          'price_cents':8500,'specs':[['Medida','1/4 pol.']],'action':'draft'}
  status,product=self.request('POST','catalog/products',sample,self.admin)
  self.assertEqual(status,201)
  self.assertNotIn('REG-01',[r['code'] for r in self.request('GET','vitrine')[1]['products']])
  url='catalog/products/REG-01'
  status,product=self.request('PUT',url,{**sample,'action':'publish'},self.admin,{'HTTP_IF_MATCH':str(product['version'])})
  self.assertEqual(status,200)
  exposed=next(r for r in self.request('GET','vitrine')[1]['products'] if r['code']=='REG-01')
  self.assertEqual(exposed['price_cents'],8500)
  self.assertEqual(exposed['category'],'Registros')
  self.assertNotIn('inventory_code',exposed)
  status,product=self.request('PUT',url,{**sample,'price_cents':9900},self.admin,{'HTTP_IF_MATCH':str(product['version'])})
  self.assertTrue(product['pending'])
  exposed=next(r for r in self.request('GET','vitrine')[1]['products'] if r['code']=='REG-01')
  self.assertEqual(exposed['price_cents'],8500)
  self.assertEqual(self.request('POST','vitrine/eventos',{'code':'REG-01','kind':'whatsapp'},headers={'HTTP_ORIGIN':'https://fora.example'})[0],403)
  with mock.patch.object(app,'ORIGINS',{site}):
   self.assertEqual(self.request('OPTIONS','vitrine/eventos',headers={'HTTP_ORIGIN':site})[0],204)
   self.assertEqual(self.response_headers.get('Access-Control-Allow-Origin'),site)
   self.assertEqual(self.request('OPTIONS','catalog/products',headers={'HTTP_ORIGIN':site})[0],204)
   self.assertNotIn('Access-Control-Allow-Origin',self.response_headers)
   for kind in ('view','whatsapp'):
    self.assertEqual(self.request('POST','vitrine/eventos',{'code':'REG-01','kind':kind},headers={'HTTP_ORIGIN':site})[0],204)
  status,_=self.request('DELETE',f"catalog/categories/{category['id']}",{},self.admin,{'HTTP_IF_MATCH':str(category['version'])})
  self.assertEqual(status,409)
  status,_=self.request('DELETE',url,{},self.admin,{'HTTP_IF_MATCH':str(product['version'])})
  self.assertEqual(status,200)
  self.assertNotIn('REG-01',[r['code'] for r in self.request('GET','vitrine')[1]['products']])
  rows=self.request('GET','catalog/metrics?start=2020-01-01&end=2099-12-31',token=self.admin)[1]['rows']
  result=next(row for row in rows if row['code']=='REG-01')
  self.assertTrue(result['archived'])
  self.assertEqual((result['views'],result['whatsapp']),(1,1))

 def test_browser_session_is_httponly_and_write_requires_intent(self):
  body={'username':'admin','password':'senha-teste-12345','remember':True}
  status,reply=self.request('POST','login',body,headers={'HTTP_X_HUB_REQUEST':'1','HTTP_SEC_FETCH_SITE':'same-origin'})
  self.assertEqual(status,200)
  self.assertNotIn('token',reply)
  cookie=self.response_headers['Set-Cookie']
  self.assertIn('; Secure; HttpOnly; SameSite=Strict',cookie)
  auth={'HTTP_COOKIE':cookie.split(';',1)[0]}
  self.assertEqual(self.request('GET','me',headers=auth)[0],200)
  self.assertEqual(self.request('POST','catalog/categories',{'name':'Negado'},headers=auth)[0],403)
  self.assertEqual(self.request('POST','catalog/categories',{'name':'Negado'},headers={**auth,'HTTP_X_HUB_REQUEST':'1','HTTP_SEC_FETCH_SITE':'cross-site'})[0],403)
  self.assertEqual(self.request('POST','logout',headers={**auth,'HTTP_X_HUB_REQUEST':'1'})[0],200)
  self.assertEqual(self.request('GET','me',headers=auth)[0],401)

 def test_independent_company_sequences_and_quick_status(self):
  import base64
  first_client=self.client()
  second_client=self.create('clients',{'name':'Segunda empresa'})
  def new_order(client):
   return self.create('orders',{'client_id':client['id'],'date':'2026-12-14','issue':'Verificar equipamento','status':'Aberta'})
  first=new_order(first_client)
  second=new_order(second_client)
  self.assertEqual((first['order_number'],second['order_number']),(1,1))
  self.assertNotEqual(app.order_display_name(first),app.order_display_name(second))
  path=f"clients/{first_client['id']}/order-counter"
  key={'HTTP_IDEMPOTENCY_KEY':'reset-first-company'}
  self.assertEqual(self.request('POST',path,{'confirm':'REINICIAR'},self.admin,key),(200,{'series':2,'next':1}))
  self.assertEqual(self.request('POST',path,{'confirm':'REINICIAR'},self.admin,key),(200,{'series':2,'next':1}))
  self.assertEqual(new_order(first_client)['order_series'],2)
  independent=new_order(second_client)
  self.assertEqual((independent['order_series'],independent['order_number']),(1,2))
  order_path=f"orders/{first['id']}"
  quick=order_path+'/status'
  header={'HTTP_IF_MATCH':'1'}
  self.assertEqual(self.request('PUT',quick,{'status':'Concluída'},self.finance,header)[0],403)
  self.assertEqual(self.request('PUT',quick,{'status':'Inválida'},self.tech,header)[0],422)
  self.assertEqual(self.request('PUT',quick,{'status':'Concluída'},self.tech,{'HTTP_IF_MATCH':'99'})[0],409)
  signature_path=f"signatures/orders/{first['id']}/"+'b'*64
  image='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8\xffsignature\xff\xd9').decode()
  self.assertEqual(self.request('POST',signature_path,{'slot':0,'name':'Técnico','image':image},self.tech,header)[0],200)
  status,changed=self.request('PUT',quick,{'status':'Concluída'},self.tech,header)
  self.assertEqual(status,200)
  self.assertEqual(changed['status'],'Concluída')
  self.assertEqual(changed['document_status'],'Aberta')
  self.assertEqual(changed['issue'],first['issue'])
  self.assertEqual(app.order_display_name(changed),app.order_display_name(first))
  self.assertEqual(len(self.request('GET',signature_path,token=self.tech)[1]),1)
  self.assertEqual(self.request('PUT',quick,{'status':'Cancelada'},self.tech,header)[0],409)
  body={'client_id':second_client['id'],'date':first['date'],'issue':first['issue'],'status':changed['status']}
  self.assertEqual(self.request('PUT',order_path,body,self.tech,{'HTTP_IF_MATCH':'2'})[0],422)

 def test_backup_retention_and_definitive_deletion(self):
  import os
  from unittest.mock import patch
  names=[f'backup-2026120{i}-120000.tar.gz' for i in range(1,5)]
  for index,name in enumerate(names):
   path=app.DATA/name
   path.write_bytes(b'old backup')
   os.utime(path,(100000+index,100000+index))
  install=app.DATA/'antes-instalar-20261214-120000.sqlite3'
  install.write_bytes(b'install snapshot')
  with patch.object(app.tarfile,'open',side_effect=OSError('Disco cheio')):
   with self.assertRaises(OSError):app.make_backup()
  self.assertEqual([p.name for p,_ in app.list_backups()],list(reversed(names)))
  status,current=self.request('POST','backups',{},self.admin)
  self.assertEqual(status,201)
  current=current['name']
  backups=[row['name'] for row in self.request('GET','backups',token=self.admin)[1]]
  self.assertEqual(backups,[current,names[3],names[2]])
  self.assertTrue(install.exists())
  path='backups/'+names[3]
  self.assertEqual(self.request('DELETE',path,{'confirm':True},self.tech)[0],403)
  self.assertEqual(self.request('DELETE',path,{},self.admin)[0],422)
  self.assertTrue((app.DATA/names[3]).exists())
  self.assertEqual(self.request('DELETE',path,{'confirm':True},self.admin),(200,{'deleted':names[3]}))
  self.assertFalse((app.DATA/names[3]).exists())
  self.assertEqual(self.request('GET',path,token=self.admin)[0],404)
  self.assertEqual(self.request('DELETE','backups/'+install.name,{'confirm':True},self.admin)[0],404)
  self.assertTrue(install.exists())

 def test_ti_sequence_backup_and_access_boundaries(self):
  import tarfile
  import sqlite3
  client=self.client()
  staff=self.create('users',{'username':'operador','name':'Operador','password':'senha-segura','role':'admin','permissions':{'access_control':['read','write']}})
  operator=self.request('POST','login',{'username':'operador','password':'senha-segura'})[1]['token']
  target=self.create('users',{'username':'assistente','name':'Assistente','password':'senha-segura','role':'staff','permissions':{}})
  assistant=self.request('POST','login',{'username':'assistente','password':'senha-segura'})[1]['token']
  self.assertEqual(self.request('GET','backups',token=operator)[0],403)
  self.assertEqual(self.request('POST','employees',{'name':'Teste'},operator)[0],403)
  self.assertEqual(self.request('POST',f"users/{target['id']}/revoke",{},operator)[0],200)
  self.assertEqual(self.request('GET','me',token=assistant)[0],401)
  self.assertEqual(self.request('DELETE',f"users/{target['id']}",{},operator)[0],200)
  self.assertNotIn(target['id'],[u['id'] for u in self.request('GET','users',token=self.admin)[1]])
  self.assertEqual(self.request('DELETE',f"users/{staff['id']}",{},operator)[0],403)
  body={'client_id':client['id'],'date':'2026-12-14','issue':'Teste','status':'Aberta'}
  first=self.create('orders',body)
  counter=f"clients/{client['id']}/order-counter"
  self.assertEqual(self.request('POST',counter,{'confirm':'REINICIAR'},operator)[0],403)
  self.assertEqual(self.request('POST',counter,{'confirm':'REINICIAR'},self.admin),(200,{'series':2,'next':1}))
  new=self.create('orders',body)
  self.assertEqual((new['order_series'],new['order_number']),(2,1))
  self.assertEqual(self.request('GET',f"orders/{first['id']}",token=self.admin)[1]['order_number'],first['order_number'])
  pdf=b'%PDF-1.4\nconteudo'
  self.assertEqual(self.request('POST','documents/upload',pdf,self.admin,{
   'CONTENT_TYPE':'application/pdf','HTTP_X_CLIENT_ID':str(client['id']),'HTTP_X_FILE_NAME':'relatorio.pdf'})[0],201)
  status,backup=self.request('POST','backups',{},self.admin)
  self.assertEqual(status,201)
  status,compressed=self.request('GET','backups/'+backup['name'],token=self.admin)
  self.assertEqual(status,200)
  with tarfile.open(fileobj=io.BytesIO(compressed),mode='r:gz') as tar:
   names=tar.getnames()
   self.assertIn('hub.sqlite3',names)
   self.assertIn('aplicacao/server/app.py',names)
   attachments=[name for name in names if name.startswith('uploads/') and name.endswith('.pdf')]
   self.assertEqual(tar.extractfile(attachments[0]).read(),pdf)
   restored=app.DATA/'restored-test.sqlite3'
   restored.write_bytes(tar.extractfile('hub.sqlite3').read())
   with closing(sqlite3.connect(restored)) as c:
    self.assertEqual(c.execute("SELECT count(*) FROM records WHERE kind='orders'").fetchone()[0],2)

 def test_proofread_uses_private_portuguese_engine_and_handles_outage(self):
  from unittest.mock import patch
  from urllib.parse import parse_qs
  sample='O equipamnto foi revisado.'
  found={'matches':[{'offset':2,'length':10,'replacements':[{'value':'equipamento'}]}]}
  with patch.object(app,'build_opener') as opener:
   request=opener.return_value.open
   request.return_value.__enter__.return_value=io.BytesIO(json.dumps(found).encode())
   self.assertEqual(self.request('POST','proofread',{'text':sample})[0],401)
   self.assertEqual(self.request('POST','proofread',{'text':'b'*10001},self.tech)[0],422)
   self.assertEqual(self.request('POST','proofread',{'text':sample},self.tech),(200,found))
   endpoint,payload=request.call_args.args
   self.assertEqual(endpoint,'http://127.0.0.1:43131/v2/check')
   self.assertEqual(parse_qs(payload.decode())['language'],['pt-BR'])
   self.assertEqual(parse_qs(payload.decode())['text'],[sample])
   request.side_effect=TimeoutError
   self.assertEqual(self.request('POST','proofread',{'text':sample},self.tech)[0],503)

 def test_create_order_with_photos_is_atomic_and_idempotent(self):
  import base64
  client=self.client()
  image='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8\xffphoto\xff\xd9').decode()
  payload={'client_id':client['id'],'date':'2026-12-11','issue':'Verificação','status':'Aberta',
           'photos':[{'image':image,'caption':'Equipamento antes da visita'}]}
  headers={'HTTP_IDEMPOTENCY_KEY':'new-order-with-photos'}
  bad={**payload,'photos':[{'image':'inválida'}]}
  self.assertEqual(self.request('POST','orders',bad,self.tech,headers)[0],422)
  self.assertEqual(self.request('GET','orders',token=self.admin)[1],[])
  status,order=self.request('POST','orders',payload,self.tech,headers)
  self.assertEqual(status,201)
  self.assertEqual(self.request('POST','orders',payload,self.tech,headers),(201,order))
  self.assertEqual(self.request('POST','orders',{**payload,'issue':'Alterada'},self.tech,headers)[0],409)
  self.assertEqual(len(self.request('GET','orders',token=self.admin)[1]),1)
  self.assertEqual(self.request('GET',f"orders/{order['id']}/photos",token=self.admin)[1]['photos'],payload['photos'])

 def test_purge_trash_confirmation_dependencies_and_shared_files(self):
  import hashlib
  parent=self.client(); other=self.create('clients',{'name':'Outro cliente'})
  data={'client_id':parent['id'],'date':'2026-12-11','issue':'Verificação','status':'Aberta'}
  order=self.create('orders',data)
  for client in (parent,other):
   status,result=self.request('POST','documents/upload',b'%PDF-1.4\nshared',self.admin,{
    'CONTENT_TYPE':'application/pdf','HTTP_X_CLIENT_ID':str(client['id']),'HTTP_X_FILE_NAME':'registro.pdf'})
   self.assertEqual(status,201)
   if client==other: shared_id=result['id']
  _,deleted_order=self.request('DELETE',f"orders/{order['id']}",{'cascade':True},self.admin,{'HTTP_IF_MATCH':'1'})
  _,deleted_parent=self.request('DELETE',f"clients/{parent['id']}",{'cascade':True},self.admin,{'HTTP_IF_MATCH':'1'})
  parent_path=f"trash/{deleted_parent['trash_id']}"
  self.assertEqual(self.request('DELETE',parent_path,{'confirm':True},self.tech)[0],403)
  self.assertEqual(self.request('DELETE',parent_path,{},self.admin)[0],422)
  self.assertEqual(self.request('DELETE',parent_path,{'confirm':True},self.admin)[0],409)
  self.assertEqual(self.request('DELETE','trash',{'confirm':True,'selection':'stale'},self.admin)[0],409)
  selection=hashlib.sha256(','.join(sorted([deleted_parent['trash_id'],deleted_order['trash_id']])).encode()).hexdigest()
  self.assertEqual(self.request('DELETE','trash',{'confirm':True,'selection':selection},self.admin),(200,{'items':2,'records':3}))
  self.assertEqual(self.request('GET','trash',token=self.admin)[1],[])
  self.assertEqual(self.request('GET',f'documents/{shared_id}',token=self.admin)[0],200)
  with app.db() as c:
   self.assertIsNone(c.execute('SELECT id FROM records WHERE id=?',(order['id'],)).fetchone())
  _,last=self.request('DELETE',f'documents/{shared_id}',{},self.admin)
  self.assertEqual(self.request('DELETE',f"trash/{last['trash_id']}",{'confirm':True},self.admin)[0],200)
  self.assertEqual(list((app.DATA/'uploads').iterdir()),[])
  self.assertEqual(self.request('POST',parent_path+'/restore',token=self.admin)[0],404)

 def test_order_photos_permissions_revision_and_restore(self):
  import base64
  client=self.client()
  data={'client_id':client['id'],'date':'2026-12-11','issue':'Revisão','status':'Aberta'}
  order=self.create('orders',data)
  path=f"orders/{order['id']}/photos"
  image='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8\xffphoto\xff\xd9').decode()
  photos=[{'image':image,'caption':'Conector esquerdo sem dano aparente'}]
  self.assertEqual(self.request('GET',path)[0],401)
  self.assertEqual(self.request('PUT',path,{'photos':photos},self.finance,{'HTTP_IF_MATCH':'1'})[0],403)
  self.assertEqual(self.request('PUT',path,{'photos':[{'image':'data:text/html;base64,YQ=='}]},self.tech,{'HTTP_IF_MATCH':'1'})[0],422)
  headers={'HTTP_IF_MATCH':'1','HTTP_IDEMPOTENCY_KEY':'photos-save'}
  self.assertEqual(self.request('PUT',path,{'photos':photos},self.tech,headers),(200,{'version':2}))
  self.assertEqual(self.request('PUT',path,{'photos':photos},self.tech,headers),(200,{'version':2}))
  self.assertEqual(self.request('PUT',path,{'photos':[]},self.tech,{'HTTP_IF_MATCH':'1'})[0],409)
  self.assertEqual(self.request('GET',path,token=self.finance)[1]['photos'],photos)
  self.assertNotIn('photos',self.request('GET','orders',token=self.admin)[1][0])
  self.assertEqual(self.request('PUT',f"orders/{order['id']}",{**data,'issue':'Avaliação'},self.tech,{'HTTP_IF_MATCH':'2'})[0],200)
  status,trashed=self.request('DELETE',f"orders/{order['id']}",{},self.admin,{'HTTP_IF_MATCH':'3'})
  self.assertEqual(status,200)
  self.assertEqual(self.request('GET',path,token=self.admin)[0],422)
  self.assertEqual(self.request('POST',f"trash/{trashed['trash_id']}/restore",token=self.admin)[0],200)
  self.assertEqual(self.request('GET',path,token=self.admin)[1]['photos'],photos)
 def test_signatures_require_access_and_guard_document_revision(self):
  import base64
  client=self.client()
  order=self.create('orders',{'client_id':client['id'],'date':'2026-12-11','issue':'Revisão','status':'Aberta'})
  path=f"signatures/orders/{order['id']}/"+'a'*64
  image='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8\xffsignature\xff\xd9').decode()
  headers={'HTTP_IF_MATCH':str(order['version'])}
  first={'slot':0,'name':'Técnico','image':image};second={'slot':1,'name':'Responsável','image':image}
  self.assertEqual(self.request('POST',path,first,self.finance,headers)[0],403)
  self.assertEqual(self.request('POST',path,first,self.tech,{'HTTP_IF_MATCH':'99'})[0],409)
  self.assertEqual(self.request('POST',path,{**first,'image':'invalid'},self.tech,headers)[0],422)
  self.assertEqual(self.request('POST',path,first,self.tech,headers)[0],200)
  self.assertEqual(self.request('POST',path,first,self.tech,headers)[0],200)
  self.assertEqual(self.request('POST',path,{**first,'name':'Outro'},self.tech,headers)[0],409)
  self.assertEqual(self.request('POST',path,second,self.tech,headers)[0],200)
  status,signatures=self.request('GET',path,token=self.admin)
  self.assertEqual(status,200)
  self.assertEqual([item['signer'] for item in signatures],['Técnico','Responsável'])
  self.assertTrue(all(item['signed_at'] for item in signatures))
  self.assertEqual(self.request('GET',path[:-64]+'b'*64,token=self.admin)[1],[])
  self.assertEqual(self.request('GET',path,token=None)[0],401)
 def test_additive_migration_preserves_existing_records_and_access(self):
  client=self.client()
  with app.db() as c:
   c.execute('ALTER TABLE records DROP COLUMN deleted_at');c.execute('ALTER TABLE documents DROP COLUMN deleted_at')
  app.init();app.init()
  self.assertEqual(self.request('GET',f"clients/{client['id']}",token=self.admin)[1]['document'],'123')
  self.assertEqual(self.request('POST','login',{'username':'admin','password':'senha-teste-12345'})[0],200)
 def test_auth_and_financial_permissions(self):
  self.assertEqual(self.request('GET','clients')[0],401)
  self.assertEqual(self.request('GET','finance',token=self.tech)[0],403)
  self.assertEqual(self.request('POST','clients',{'name':'X'},self.tech)[0],403)
  self.assertEqual(self.request('GET','users',token=self.tech)[0],403)
  self.assertEqual(self.request('POST','users',{'role':'admin'},self.tech)[0],403)
  self.create('finance',{'description':'Serviço','date':'2026-12-11','type':'Receita','status':'Pago','amount_cents':10000})
  status,r=self.request('GET','reports?start=2026-12-01&end=2026-12-31',token=self.tech)
  self.assertEqual(status,200);self.assertNotIn('finance',r)
  self.assertEqual(self.request('GET','reports?start=2026-12-01&end=2026-12-31',token=self.finance)[1]['received_cents'],10000)
 def test_idempotency_duplicate_and_revision(self):
  body={'name':'SECONCI','document':'123'};headers={'HTTP_IDEMPOTENCY_KEY':'same-request'}
  a=self.request('POST','clients',body,self.admin,headers);b=self.request('POST','clients',body,self.admin,headers)
  self.assertEqual(a,b)
  self.assertEqual(self.request('POST','clients',body,self.admin)[0],409)
  rid=a[1]['id'];body['name']='Alterado'
  self.assertEqual(self.request('PUT',f'clients/{rid}',body,self.admin,{'HTTP_IF_MATCH':'1'})[0],200)
  self.assertEqual(self.request('PUT',f'clients/{rid}',body,self.admin,{'HTTP_IF_MATCH':'1'})[0],409)
  self.assertEqual(self.request('POST','clients',{'name':'Outro'},self.admin,headers)[0],409)
 def test_inventory_and_order_relationships(self):
  c=self.client();other=self.create('clients',{'name':'Outro'})
  eq=self.create('equipment',{'client_id':c['id'],'unit':'Rio','room':'Sala 1','name':'Cadeira','brand':'Dabi','serial':'ABC'})
  self.assertEqual(self.request('POST','equipment',{'client_id':c['id'],'unit':'Rio','room':'Sala 2','name':'Cadeira','brand':'Dabi','serial':'ABC'},self.admin)[0],409)
  body={'client_id':other['id'],'equipment_id':eq['id'],'date':'2026-12-11','issue':'Ruído','status':'Aberta'}
  self.assertEqual(self.request('POST','orders',body,self.admin)[0],422)
  body['client_id']=c['id'];first=self.create('orders',body);second=self.create('orders',body)
  self.assertNotEqual(first['id'],second['id'])
 def test_stock_transaction_and_immutable_history(self):
  stock=self.create('stock',{'name':'Mangueira','sku':'M1','minimum':2})
  body={'stock_id':stock['id'],'quantity':5,'reason':'Compra'};move=self.create('movements',body)
  body['quantity']=-6
  self.assertEqual(self.request('POST','movements',body,self.admin)[0],409)
  body['quantity']=-3;self.create('movements',body)
  self.assertEqual(self.request('GET','stock',token=self.admin)[1][0]['quantity'],2)
  self.assertEqual(self.request('PUT',f"movements/{move['id']}",body,self.admin)[0],422)
 def test_fiscal_attachments_hidden_and_download_protected(self):
  c=self.client();headers={'CONTENT_TYPE':'application/pdf','HTTP_X_CLIENT_ID':str(c['id']),'HTTP_X_CATEGORY':'fiscal','HTTP_X_FILE_NAME':'nota.pdf'}
  status,doc=self.request('POST','documents/upload',b'%PDF-1.7\nexample',self.finance,headers)
  self.assertEqual(status,201,doc)
  self.assertEqual(self.request('GET',f"documents?client_id={c['id']}",token=self.tech)[1],[])
  self.assertEqual(self.request('GET',f"documents/{doc['id']}",token=self.tech)[0],403)
  self.assertEqual(self.request('GET',f"documents/{doc['id']}",token=self.finance)[0],200)
  self.assertEqual(self.request('POST','documents/upload',b'%PDF-1.7\nexample',self.finance,headers)[0],409)
  self.assertEqual(self.request('POST','documents/upload',b'<script>bad</script>',self.finance,headers)[0],422)
 def test_login_throttle_and_session_revocation(self):
  for _ in range(10): self.assertEqual(self.request('POST','login',{'username':'wrong','password':'no'})[0],401)
  self.assertEqual(self.request('POST','login',{'username':'wrong','password':'no'})[0],429)
  with app.db() as c: uid=c.execute("SELECT id FROM users WHERE username='tech'").fetchone()['id']
  self.assertEqual(self.request('PUT',f'users/{uid}',{'active':0},self.admin)[0],200)
  self.assertEqual(self.request('GET','clients',token=self.tech)[0],401)
  self.assertEqual(self.request('GET','clients',token=self.admin)[0],200)
 def test_permission_updates_and_concurrent_revision(self):
  with app.db() as c: uid=c.execute("SELECT id FROM users WHERE username='tech'").fetchone()['id']
  self.assertEqual(self.request('PUT',f'users/{uid}',{'permissions':{'finance':['read']}},self.admin)[0],200)
  self.assertEqual(self.request('GET','clients',token=self.tech)[0],401)
  new_token=self.request('POST','login',{'username':'tech','password':'senha-teste-12345'})[1]['token']
  self.assertEqual(self.request('GET','finance',token=new_token)[0],200)
  self.assertEqual(self.request('POST','finance',{},new_token)[0],403)
  client=self.client()
  from concurrent.futures import ThreadPoolExecutor
  def update(i):
   return self.request('PUT',f"clients/{client['id']}",{'name':f'Editor {i}'},self.admin,{'HTTP_IF_MATCH':'1','HTTP_IDEMPOTENCY_KEY':f'parallel-{i}'})[0]
  with ThreadPoolExecutor(max_workers=2) as pool: statuses=list(pool.map(update,[1,2]))
  self.assertEqual(sorted(statuses),[200,409])
 def test_persistent_session_has_no_deadline_and_can_be_revoked(self):
  result=self.request('POST','login',{'username':'admin','password':'senha-teste-12345','remember':True})[1]
  digest=app.hashlib.sha256(result['token'].encode()).hexdigest()
  with app.db() as c:self.assertEqual(c.execute('SELECT expires FROM sessions WHERE token=?',(digest,)).fetchone()['expires'],0)
  from unittest.mock import patch
  with patch.object(app.time,'time',return_value=999999999999):self.assertEqual(self.request('GET','me',token=result['token'])[0],200)
  self.assertEqual(self.request('POST','logout',token=result['token'])[0],200)
  self.assertEqual(self.request('GET','me',token=result['token'])[0],401)
 def test_eight_character_password_and_self_change_keep_current_session(self):
  self.assertEqual(self.request('POST','account',{'new_password':'Curta123'},self.admin)[0],200)
  self.assertEqual(self.request('GET','me',token=self.admin)[0],200)
  self.assertEqual(self.request('POST','login',{'username':'admin','password':'Curta123'})[0],200)
  self.assertEqual(self.request('POST','account',{'new_password':'1234567'},self.admin)[0],422)
 def test_contract_and_client_monthly_service_report(self):
  client=self.client()
  other=self.create('clients',{'name':'Outra empresa'})
  coverage=[
   {'category':'Atendimento presencial','coverage':'Incluído','name':'Técnico residente','details':'Segunda a sexta'},
   {'category':'Equipamento','coverage':'À parte','name':'Compressor odontológico','details':'Modelo de exemplo','price_cents':250000},
  ]
  payload={'client_id':client['id'],'name':'Manutenção odontológica','reference':'CT-TESTE','date':'2026-01-01','end_date':'2026-12-31',
           'amount_cents':1500000,'installment_cents':125000,'billing_notes':'12 parcelas','items':coverage}
  contract=self.create('contracts',payload)
  self.assertEqual(self.request('GET','contracts',token=self.tech)[0],403)
  self.assertEqual(self.request('GET',f"contracts/{contract['id']}",token=self.finance)[1]['items'],coverage)
  self.assertEqual(self.request('POST','contracts',{**payload,'end_date':'2025-12-31'},self.admin)[0],422)
  self.assertEqual(self.request('POST','contracts',{**payload,'items':[{**coverage[1],'coverage':'Incluído'}]},self.admin)[0],422)
  charge=self.create('finance',{'client_id':client['id'],'date':'2026-12-05','type':'Receita','status':'Pendente',
                                'description':'Cobrança de contrato','category':'contract_service','amount_cents':125000})
  base={'client_id':client['id'],'date':'2026-12-10','technician':'Técnico de teste','unit':'Unidade móvel 2',
        'room':'Consultório 1','status':'Concluída'}
  completed=self.create('orders',{**base,'type':'Corretiva','issue':'Falha observada','services':'Manutenção no compressor','parts_replaced':'Filtro de ar'})
  self.create('orders',{**base,'status':'Aberta','issue':'Chamado aberto'})
  self.create('orders',{**base,'client_id':other['id'],'issue':'Outra empresa'})
  self.create('orders',{**base,'date':'2026-11-30','issue':'Fora do período'})
  self.create('preventive',{**base,'items':[{'name':'Cadeira','services':'Limpeza e ajustes','parts_replaced':'Nenhuma','requests':'Troca futura'}]})
  self.create('preventive',{**base,'status':'Planejada','items':[{'name':'Autoclave'}]})
  path='reports?kind=monthly_service&start=2026-12-01&end=2026-12-31'
  self.assertEqual(self.request('GET',path,token=self.admin)[0],422)
  self.assertEqual(self.request('GET',path+f"&client_id={client['id']}",token=self.tech)[0],403)
  with app.db() as connection:
   connection.execute("UPDATE users SET permissions=? WHERE username='tech'",
    (json.dumps({'reports':['read'],'orders':['read'],'clients':['read'],'preventive':['read']}),))
  status,report=self.request('GET',path+f"&client_id={client['id']}",token=self.tech)
  self.assertEqual(status,200)
  self.assertEqual([row['id'] for row in report['orders']],[completed['id']])
  self.assertEqual(report['orders'][0]['parts_replaced'],'Filtro de ar')
  self.assertEqual(report['orders'][0]['unit'],'Unidade móvel 2')
  self.assertEqual(len(report['preventive']),1)
  self.assertEqual(report['preventive'][0]['items'][0]['services'],'Limpeza e ajustes')
  self.assertNotIn('requests',report['preventive'][0]['items'][0])
  self.assertNotIn('finance',report)
  _,privileged_report=self.request('GET',path+f"&client_id={client['id']}",token=self.admin)
  self.assertNotIn('finance',privileged_report)
  self.assertNotIn(str(charge['amount_cents']),json.dumps(privileged_report))

 def test_financial_overview_cash_results_and_company_scope(self):
  customer=self.create('clients',{'name':'Consultório A'})
  other=self.create('clients',{'name':'Consultório B'})
  customer_id=customer['id']
  sale={'client_id':customer_id,'description':'Compressor vendido','equipment':'Compressor Airzap',
        'date':'2026-11-25','settled_date':'2026-12-03','category':'equipment_sale',
        'type':'Receita','status':'Pago','amount_cents':180000,'cost_cents':120000}
  self.create('finance',sale)
  self.create('finance',{'description':'Compressor comprado','equipment':'compressor airzap','date':'2026-11-20',
                         'settled_date':'2026-11-20','category':'resale_purchase','type':'Despesa','status':'Pago','amount_cents':120000})
  self.create('finance',{'client_id':customer_id,'description':'Serviço em consultório','category':'service','date':'2026-12-10',
                         'due_date':'2026-12-20','type':'Receita','status':'Pendente','amount_cents':25000})
  self.create('finance',{'client_id':customer_id,'description':'Peças utilizadas','category':'direct_cost','date':'2026-12-10',
                         'settled_date':'2026-12-10','type':'Despesa','status':'Pago','amount_cents':4000})
  unknown={**sale,'client_id':other['id'],'date':'2026-12-05','settled_date':'','status':'Pendente','due_date':'2027-01-02'}
  unknown.pop('cost_cents')
  self.create('finance',unknown)
  self.create('finance',{'description':'Despesa anterior sem categoria','date':'2026-12-01',
                         'type':'Despesa','status':'Pago','amount_cents':8000})
  path='finance/overview?start=2026-12-01&end=2026-12-31'
  self.assertEqual(self.request('GET',path,token=self.tech)[0],403)
  status,full=self.request('GET',path,token=self.finance)
  self.assertEqual(status,200)
  t=full['totals']
  self.assertEqual({k:t[k] for k in ('opening','received','paid','revenue','direct_costs','expenses','result','receivable','missing_cost','unpriced_sales')},
   {'opening':-120000,'received':180000,'paid':12000,'revenue':205000,'direct_costs':4000,
    'expenses':8000,'result':13000,'receivable':25000,'missing_cost':1,'unpriced_sales':180000})
  _,scoped=self.request('GET',path+f'&scope={customer_id}',token=self.finance)
  self.assertEqual(scoped['totals']['result'],21000)
  self.assertEqual(scoped['totals']['received'],180000)
  self.assertEqual({r['client_id'] for r in scoped['entries']},{customer_id})
  _,internal=self.request('GET',path+'&scope=internal',token=self.finance)
  self.assertEqual(internal['totals']['result'],-8000)
  _,november=self.request('GET','finance/overview?start=2026-11-01&end=2026-11-30',token=self.finance)
  self.assertEqual(november['totals']['result'],60000)
  self.assertEqual(november['totals']['equipment_purchases'],120000)
  self.assertEqual(november['totals']['received'],0)
  self.assertEqual(november['products'][0]['purchases'],120000)
  _,report=self.request('GET','reports?kind=finance&start=2026-12-01&end=2026-12-31',token=self.finance)
  self.assertEqual(report['finance_totals'],t)
  for invalid in ({'settled_date':''},{'cost_cents':-1},{'equipment':''},{'type':'Despesa'}):
   self.assertEqual(self.request('POST','finance',{**sale,**invalid},self.finance)[0],422)

 def test_report_filters_inventory_stock_and_finance_access(self):
  c=self.client();other=self.create('clients',{'name':'Outro cliente'})
  for cid,tech,status in [(c['id'],'Paulo','Concluída'),(other['id'],'Flávio','Aberta')]:self.create('orders',{'client_id':cid,'technician':tech,'date':'2026-12-11','issue':'Revisão','status':status})
  self.create('equipment',{'client_id':c['id'],'unit':'Unidade 1','room':'Sala 1','name':'Cadeira','brand':'Dabi','serial':'A1'})
  self.create('stock',{'name':'Peça','sku':'P1','minimum':1})
  path=f"reports?start=2026-12-01&end=2026-12-31&kind=full&client_id={c['id']}&technician=Paulo&status=Conclu%C3%ADda"
  status,report=self.request('GET',path,token=self.admin);self.assertEqual(status,200);self.assertEqual(report['total'],1);self.assertEqual(report['by_day'][0]['completed'],1);self.assertEqual(len(report['equipment']),1);self.assertEqual(report['stock'][0]['quantity'],0)
  status,report=self.request('GET',path,token=self.tech);self.assertEqual(status,200);self.assertNotIn('finance',report);self.assertNotIn('equipment',report);self.assertNotIn('stock',report)
 def test_delete_restore_client_cascade_preserves_relationships(self):
  client=self.client();equipment=self.create('equipment',{'client_id':client['id'],'unit':'Rio','room':'Sala 1','name':'Cadeira','brand':'Dabi','serial':'CASCADE'})
  order=self.create('orders',{'client_id':client['id'],'equipment_id':equipment['id'],'date':'2026-12-11','issue':'Revisão','status':'Aberta'})
  stock=self.create('stock',{'name':'Material','sku':'CASCADE-MAT','minimum':0});self.create('movements',{'stock_id':stock['id'],'quantity':1,'reason':'Entrada'});movement=self.create('movements',{'stock_id':stock['id'],'quantity':-1,'reason':'Uso','order_id':order['id']})
  preview=self.request('GET',f"clients/{client['id']}/deletion-preview",token=self.admin)[1]
  self.assertEqual(preview['counts'],{'clients':1,'equipment':1,'orders':1,'movements':1})
  path=f"clients/{client['id']}";headers={'HTTP_IF_MATCH':str(client['version']),'HTTP_IDEMPOTENCY_KEY':'delete-client-cascade'}
  self.assertEqual(self.request('DELETE',path,{'cascade':False},self.admin,headers)[0],409)
  status,result=self.request('DELETE',path,{'cascade':True},self.admin,headers);self.assertEqual(status,200,result)
  self.assertEqual(self.request('DELETE',path,{'cascade':True},self.admin,headers)[1],result)
  for kind in ('clients','equipment','orders'):self.assertEqual(self.request('GET',kind,token=self.admin)[1],[])
  self.assertEqual(self.request('GET','stock',token=self.admin)[1][0]['quantity'],1)
  self.assertEqual(self.request('POST',f"trash/{result['trash_id']}/restore",token=self.admin)[0],200)
  self.assertEqual(self.request('GET','stock',token=self.admin)[1][0]['quantity'],0)
  self.assertEqual(self.request('GET',f"orders/{order['id']}",token=self.admin)[1]['equipment_id'],equipment['id'])
 def test_delete_permissions_stale_revision_and_restore_conflict(self):
  client=self.client();path=f"clients/{client['id']}"
  self.assertEqual(self.request('DELETE',path,{},self.tech,{'HTTP_IF_MATCH':'1'})[0],403)
  self.assertEqual(self.request('DELETE',path,{},self.admin,{'HTTP_IF_MATCH':'99'})[0],409)
  status,result=self.request('DELETE',path,{},self.admin,{'HTTP_IF_MATCH':'1'});self.assertEqual(status,200)
  self.create('clients',{'name':'Mesmo documento','document':'123'})
  self.assertEqual(self.request('POST',f"trash/{result['trash_id']}/restore",token=self.admin)[0],409)
  self.assertEqual(self.request('GET','trash',token=self.tech)[0],403)
 def test_trash_fiscal_document_keeps_file_and_hides_download(self):
  client=self.client();headers={'CONTENT_TYPE':'application/pdf','HTTP_X_CLIENT_ID':str(client['id']),'HTTP_X_CATEGORY':'fiscal','HTTP_X_FILE_NAME':'nota.pdf'}
  doc=self.request('POST','documents/upload',b'%PDF-1.4\ntest',self.admin,headers)[1]
  self.assertEqual(self.request('DELETE',f"documents/{doc['id']}",{},self.tech)[0],403)
  status,result=self.request('DELETE',f"documents/{doc['id']}",{},self.admin);self.assertEqual(status,200)
  self.assertEqual(self.request('GET',f"documents/{doc['id']}",token=self.admin)[0],404)
  self.assertTrue(list((app.DATA/'uploads').iterdir()))
  self.assertEqual(self.request('POST',f"trash/{result['trash_id']}/restore",token=self.admin)[0],200)
  self.assertEqual(self.request('GET',f"documents/{doc['id']}",token=self.admin)[0],200)
 def test_business_documents_validate_client_and_financial_access(self):
  client=self.client();base={'client_id':client['id'],'date':'2026-12-11','technician':'Paulo Victor','items':[{'name':'Autoclave','brand':'Stermax','serial':'S123','quantity':1,'accessories':'Cabo e bandejas'}]}
  for kind in ('withdrawals','preventive','purchase_orders'):self.create(kind,base)
  self.assertEqual(self.request('POST','withdrawals',{**base,'client_id':999999},self.admin)[0],422)
  self.assertEqual(self.request('POST','withdrawals',{**base,'items':[]},self.admin)[0],422)
  self.create('sales_inventory',{'date':'2026-12-11','responsible':'Flávio','items':[{'name':'Compressor','quantity':2,'cost_cents':100000,'resale_cents':140000}]})
  self.assertEqual(self.request('GET','sales_inventory',token=self.tech)[0],403)
 def test_stock_deletion_cannot_create_negative_balance(self):
  stock=self.create('stock',{'name':'Peça','sku':'TRASH-STOCK','minimum':1});incoming=self.create('movements',{'stock_id':stock['id'],'quantity':4,'reason':'Entrada'});self.create('movements',{'stock_id':stock['id'],'quantity':-3,'reason':'Uso'})
  self.assertEqual(self.request('DELETE',f"movements/{incoming['id']}",{},self.admin,{'HTTP_IF_MATCH':'1'})[0],409)
  self.assertEqual(self.request('GET','stock',token=self.admin)[1][0]['quantity'],1)
  status,result=self.request('DELETE',f"stock/{stock['id']}",{'cascade':True},self.admin,{'HTTP_IF_MATCH':'1'});self.assertEqual(status,200,result)
  self.assertEqual(self.request('POST',f"trash/{result['trash_id']}/restore",token=self.admin)[0],200)
  self.assertEqual(self.request('GET','stock',token=self.admin)[1][0]['quantity'],1)

if __name__=='__main__': unittest.main()
