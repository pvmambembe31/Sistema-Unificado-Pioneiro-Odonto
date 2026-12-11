import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import app

class HubTest(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();app.DATA=Path(self.temp.name);app.init()
  with app.db() as c:
   for username,role,permissions in [('admin','admin',{}),('tech','staff',{'clients':['read'],'orders':['read','write'],'reports':['read'],'documents':['read']}),('finance','staff',{'finance':['read','write'],'reports':['read'],'orders':['read'],'clients':['read'],'documents':['read','write']})]:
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
  status=[];result=b''.join(app.app(env,lambda s,h:status.append(s)))
  try: result=json.loads(result)
  except ValueError: pass
  return int(status[0].split()[0]),result
 def create(self,kind,body):
  status,result=self.request('POST',kind,body,self.admin);self.assertEqual(status,201,result);return result
 def client(self): return self.create('clients',{'name':'SECONCI','document':'123'})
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

if __name__=='__main__': unittest.main()
