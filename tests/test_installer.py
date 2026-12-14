import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

ROOT=Path(__file__).resolve().parents[1]
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
installer=module('debian_installer',ROOT/'deploy/installer_debian.py')
builder=module('package_builder',ROOT/'deploy/build_installer.py')

class InstallerTest(unittest.TestCase):
 def test_initializes_release_with_finance_module(self):
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as directory,patch.dict(installer.os.environ,{'HUB_DATA':directory}):
   app=installer.initialize_app(ROOT)
   self.assertTrue((Path(directory)/'hub.sqlite3').is_file())
   self.assertEqual(app.ledger_summary([], '2026-12-01', '2026-12-31', '2026-12-14')['totals']['result'],0)

 def test_preserves_existing_funnel_applications(self):
  config={'TCP':{'443':{'HTTPS':True}},'Web':{'debian.example.ts.net:443':{'Handlers':{'/':{'Proxy':'http://127.0.0.1:43127'},'/tellmeyou':{'Proxy':'http://127.0.0.1:43128'}}}}}
  before=json.dumps(config,sort_keys=True)
  self.assertEqual(installer.choose_funnel_port(config),8443)
  self.assertEqual(before,json.dumps(config,sort_keys=True))
 def test_skips_occupied_https_port(self):
  config={'TCP':{'8443':{'HTTPS':True}},'Web':{'host:8443':{'Handlers':{'/':{'Proxy':'http://127.0.0.1:9999'}}}}}
  self.assertEqual(installer.choose_funnel_port(config),10000)
  config['TCP']['10000']={'HTTPS':True}
  with self.assertRaises(RuntimeError):installer.choose_funnel_port(config)
 def test_reinstallation_recognizes_own_route_only(self):
  config={'TCP':{'8443':{'HTTPS':True}},'Web':{'host:8443':{'Handlers':{'/':{'Proxy':installer.EXPECTED_PROXY}}}}}
  self.assertEqual(installer.choose_funnel_port(config),8443)
  config['Web']['host:8443']['Handlers']['/another']={'Proxy':'http://127.0.0.1:9999'}
  self.assertEqual(installer.choose_funnel_port(config),10000)
 def test_languagetool_download_retries_403_and_rejects_corrupt_copy(self):
  import io
  from urllib.error import HTTPError
  from unittest.mock import patch
  good=b'original'
  bad=b'modified'
  sources=installer.LT_SOURCES[:3]
  blocked=HTTPError(sources[0][1],403,'Forbidden',None,None)
  damaged=io.BytesIO(bad);damaged.headers={'Content-Length':str(len(bad))}
  original=io.BytesIO(good);original.headers={'Content-Length':str(len(good))}
  with tempfile.TemporaryDirectory() as temporary, patch.object(installer,'LT_SOURCES',sources), patch.object(installer,'LT_SIZE',len(good)), patch.object(installer,'LT_SHA256',hashlib.sha256(good).hexdigest()), patch.object(installer.urllib.request,'build_opener') as factory:
   archive=Path(temporary)/'LanguageTool.zip'
   fetch=factory.return_value.open
   fetch.side_effect=[blocked,damaged,original]
   installer.download_languagetool(archive)
   self.assertEqual(archive.read_bytes(),good)
   self.assertEqual([call.args[0] for call in fetch.call_args_list],[url for _,url in sources])

 def test_bundle_complete_hashes_and_no_keys(self):
  original=builder.OUT
  with tempfile.TemporaryDirectory() as temporary:
   builder.OUT=Path(temporary)
   try:
    package=builder.build()
    with zipfile.ZipFile(package) as z:
     self.assertEqual(set(z.namelist()),{'Instalar-Pioneiro.bat','Recuperar-Acessos.bat','instalar_windows.py','Pioneiro-Debian.pyz','Pioneiro-Debian.sha256','LEIA-ME.txt'})
     raw=z.read('Pioneiro-Debian.pyz');self.assertEqual(hashlib.sha256(raw).hexdigest(),z.read('Pioneiro-Debian.sha256').decode().split()[0])
     import io
     with zipfile.ZipFile(io.BytesIO(raw)) as payload:
      manifest=json.loads(payload.read('manifest.json'))
      for name,digest in manifest.items():self.assertEqual(hashlib.sha256(payload.read('release/'+name)).hexdigest(),digest)
      self.assertIn('server/app.py',manifest);self.assertIn('hub/index.html',manifest)
      self.assertFalse(any('id_ed25519'in n or n.endswith('.env') or 'acessos-iniciais'in n for n in payload.namelist()))
   finally:builder.OUT=original
 def test_private_directory_repairs_all_ancestors(self):
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as temporary:
   home=Path(temporary)
   with patch.object(installer.os,'chown',create=True) as chown:
    private=installer.prepare_private_directory(home,1000,1000)
   self.assertTrue(private.is_dir())
   self.assertEqual([call.args[0] for call in chown.call_args_list],[home/'.local',home/'.local/state',home/'.local/state/pioneiro-hub'])
 def test_repair_package_preserves_installation(self):
  original=builder.OUT
  with tempfile.TemporaryDirectory() as temporary:
   builder.OUT=Path(temporary)
   try:
    builder.build()
    with zipfile.ZipFile(builder.OUT/'Pioneiro-Corrigir-Acessos.zip') as z:
     self.assertIn('Recuperar-Acessos.bat',z.namelist())
     self.assertNotIn('Instalar-Pioneiro.bat',z.namelist())
     self.assertIn(b'--recover',z.read('Recuperar-Acessos.bat'))
   finally:builder.OUT=original
 def test_provisions_ti_without_resetting_existing_password(self):
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as temporary:
   app=module('installer_ti_app',ROOT/'server/app.py')
   app.DATA=Path(temporary);app.init()
   with patch.object(installer.getpass,'getpass',side_effect=['senha-escolhida','senha-escolhida']) as prompt:
    installer.configure_technical_admin(app)
    installer.configure_technical_admin(app)
    self.assertEqual(prompt.call_count,2)
   with app.db() as c:
    account=c.execute("SELECT role,password FROM users WHERE username='adm/ti'").fetchone()
    self.assertEqual(account['role'],'ti')
    self.assertTrue(app.check_password('senha-escolhida',account['password']))

 def test_migrates_initial_admins_with_short_passwords_once(self):
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as temporary:
   root=Path(temporary);app=module('installer_test_app',ROOT/'server/app.py');app.DATA=root/'data';app.init()
   with app.db() as c:
    for username in ('rachel','diretor'):c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',(username,username,app.password_hash('senha-antiga-grande'),'admin','{}'))
    ids={r['username']:r['id'] for r in c.execute('SELECT id,username FROM users')}
    c.execute('INSERT INTO records(kind,data,created,updated,author) VALUES(?,?,?,?,?)',('clients','{"name":"Cliente preservado"}',app.now(),app.now(),ids['rachel']))
   private=root/'private';private.mkdir()
   with patch.object(installer.os,'chown',create=True):
    accounts=installer.configure_administrators(app,private,1000,1000)
    self.assertEqual({a['username'] for a in accounts},{'paulovictor','flavio'});self.assertTrue(all(len(a['password'])==8 for a in accounts))
    self.assertEqual(installer.configure_administrators(app,private,1000,1000),[])
   with app.db() as c:
    self.assertEqual(c.execute("SELECT id FROM users WHERE username='paulovictor'").fetchone()['id'],ids['rachel'])
    self.assertEqual(c.execute('SELECT author FROM records').fetchone()['author'],ids['rachel'])
    for a in accounts:self.assertTrue(app.check_password(a['password'],c.execute('SELECT password FROM users WHERE username=?',(a['username'],)).fetchone()['password']))

if __name__=='__main__':unittest.main()
