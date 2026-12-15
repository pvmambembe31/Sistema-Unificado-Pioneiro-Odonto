"""Instalador autocontido. Executado pelo usuario com sudo no Debian."""
import hashlib
import getpass
from http.client import HTTPException
import importlib.util
import io
import json
import os
import re
from pathlib import Path
import secrets
import string
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import urllib.parse
import zipfile

PORT=43129
TARGET=Path('/opt/pioneiro-hub')
STATE=Path('/var/lib/pioneiro-hub')
EXPECTED_PROXY=f'http://127.0.0.1:{PORT}'

def run(*args,timeout=60):
 r=subprocess.run(args,capture_output=True,text=True,timeout=timeout)
 if r.returncode: raise RuntimeError('Falha em '+args[0]+': '+r.stderr.strip()[-500:])
 return r.stdout

def write(path,text,mode=0o644):
 path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
 if path.is_symlink():raise RuntimeError('Destino inesperado: '+str(path))
 path.write_text(text,encoding='utf-8');path.chmod(mode)

def choose_funnel_port(config):
 for port in (8443,10000):
  entries=[v for k,v in config.get('Web',{}).items() if k.endswith(':'+str(port))]
  tcp=config.get('TCP',{}).get(str(port))
  if not entries and tcp is None:return port
  if len(entries)==1 and entries[0].get('Handlers')=={'/':{'Proxy':EXPECTED_PROXY}} and (tcp is None or tcp.get('HTTPS') is True):return port
 raise RuntimeError('As portas HTTPS 8443 e 10000 ja atendem outros aplicativos. Nenhuma rota existente foi alterada.')

def response(url,body=None,headers=None):
 if isinstance(body,dict):body=json.dumps(body).encode();headers={**(headers or {}),'Content-Type':'application/json'}
 with urllib.request.urlopen(urllib.request.Request(url,data=body,headers=headers or {}),timeout=15) as r:return r.read()

LT_VERSION = '6.6'
LT_SHA256 = '53600506b399bb5ffe1e4c8dec794fd378212f14aaf38ccef9b6f89314d11631'
LT_ARCHIVE = 'LanguageTool-'+LT_VERSION+'.zip'
LT_SIZE = 251998221
LT_SOURCES = (
 ('MacPorts', 'https://distfiles.macports.org/LanguageTool/'+LT_ARCHIVE),
 ('espelho MacPorts dos EUA', 'https://bos.us.distfiles.macports.org/LanguageTool/'+LT_ARCHIVE),
 ('espelho MacPorts da Europa', 'https://vie.at.distfiles.macports.org/LanguageTool/'+LT_ARCHIVE),
 ('LanguageTool', 'https://languagetool.org/download/LanguageTool-stable.zip'),
)
LT_PORT = 43131
LT_SERVICE = 'pioneiro-corretor.service'

def java_runtime():
 paths=[shutil.which('java'),*sorted(Path('/usr/lib/jvm').glob('*/bin/java'),reverse=True)]
 for java in filter(None,paths):
  result=subprocess.run([str(java),'-version'],capture_output=True,text=True,timeout=15)
  match=re.search(r'version "(\d+)',result.stderr+result.stdout)
  if result.returncode==0 and match and int(match.group(1))>=17:return str(java)
 return None

def download_languagetool(archive):
 opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
 failures=[]
 for label,url in LT_SOURCES:
  try:
   print('Baixando o LanguageTool via '+label+' (240 MiB na primeira instalação)...',flush=True)
   digest=hashlib.sha256()
   total=0
   with opener.open(url,timeout=45) as source, archive.open('wb') as out:
    size=source.headers.get('Content-Length')
    if size is not None and size!=str(LT_SIZE):
     raise ValueError('tamanho anunciado diferente do original')
    while chunk:=source.read(1024*1024):
     total+=len(chunk)
     if total>LT_SIZE:raise ValueError('tamanho maior que o original')
     digest.update(chunk)
     out.write(chunk)
   if total!=LT_SIZE or digest.hexdigest()!=LT_SHA256:
    raise ValueError('arquivo incompleto ou com SHA-256 diferente do original')
   print('Integridade do LanguageTool confirmada.',flush=True)
   return
  except (OSError,ValueError,HTTPException) as error:
   archive.unlink(missing_ok=True)
   failures.append(f'{label}: {error}')
   print(f'Fonte indisponível ({label}): {error}',flush=True)
 raise RuntimeError('Nenhuma fonte entregou o arquivo original do LanguageTool. O HUB existente foi preservado. '+ ' | '.join(failures))

def install_languagetool():
 existing=subprocess.run(['systemctl','is-active','--quiet',LT_SERVICE]).returncode==0
 if not existing:
  with socket.socket() as sock:
   try:sock.bind(('127.0.0.1',LT_PORT))
   except OSError:raise RuntimeError('A porta local do corretor está em uso. O HUB existente foi preservado.')
 java=java_runtime()
 if not java:
  print('Preparando Java para o corretor local...',flush=True)
  os.environ['DEBIAN_FRONTEND']='noninteractive'
  run('apt-get','update',timeout=300)
  run('apt-get','install','-y','--no-install-recommends','default-jre-headless',timeout=900)
  java=java_runtime()
  if not java:raise RuntimeError('O corretor precisa de Java 17 ou superior no Debian.')

 folder='LanguageTool-'+LT_VERSION
 root=TARGET/'corretor'
 root.mkdir(exist_ok=True);root.chmod(0o755)
 installed=root/folder
 marker=installed/'.pioneiro-sha256'
 if not marker.is_file() or marker.read_text().strip()!=LT_SHA256:
  if installed.exists():raise RuntimeError('Já existe um diretório do corretor sem a verificação esperada.')
  with tempfile.TemporaryDirectory(prefix='lt-',dir=root) as tmp:
   archive=Path(tmp)/LT_ARCHIVE
   download_languagetool(archive)
   with zipfile.ZipFile(archive) as package:
    for name in package.namelist():
     member=Path(name)
     if not member.parts or member.parts[0]!=folder or '..' in member.parts or '\\' in name:
      raise RuntimeError('Caminho inesperado no pacote do LanguageTool.')
    package.extractall(tmp)
   unpacked=Path(tmp)/folder
   for path in [unpacked,*unpacked.rglob('*')]:path.chmod(0o755 if path.is_dir() else 0o644)
   write(unpacked/'.pioneiro-sha256',LT_SHA256+'\n')
   unpacked.replace(installed)
 jar=installed/'languagetool-server.jar'
 if not jar.is_file():raise RuntimeError('O componente servidor do corretor não foi encontrado.')
 config=root/'server.properties'
 write(config,'maxTextLength=10000\nmaxCheckTimeMillis=2500\nmaxCheckThreads=3\n')
 service=f"""[Unit]
Description=Corretor local de portugues Pioneiro
After=network.target
[Service]
DynamicUser=yes
WorkingDirectory={installed}
ExecStart={java} -Xms64m -Xmx768m -cp {jar} org.languagetool.server.HTTPServer --config {config} --port {LT_PORT}
Restart=on-failure
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
IPAddressDeny=any
IPAddressAllow=localhost
[Install]
WantedBy=multi-user.target
"""
 unit=Path('/etc/systemd/system')/LT_SERVICE
 changed=not unit.is_file() or unit.read_text()!=service
 if changed:
  write(unit,service);run('systemctl','daemon-reload')
  if existing:run('systemctl','restart',LT_SERVICE)
 run('systemctl','enable','--now',LT_SERVICE)
 check=urllib.parse.urlencode({'language':'pt-BR','text':'O equipamnto foi revisado.'}).encode()
 url=f'http://127.0.0.1:{LT_PORT}/v2/check'
 for _ in range(35):
  try:
   with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url,check,timeout=4) as result:
    if json.load(result)['matches']:return
  except (OSError,ValueError,KeyError):pass
  time.sleep(1)
 raise RuntimeError('O LanguageTool não passou no teste em português. O HUB existente foi preservado.')

def prepare_private_directory(home,uid,gid):
 home=Path(home)
 for part in (home/'.local',home/'.local/state',home/'.local/state/pioneiro-hub'):
  if part.is_symlink() or (part.exists() and not part.is_dir()):raise RuntimeError('Diretorio privado inesperado: '+str(part))
  part.mkdir(exist_ok=True,mode=0o700)
  # A versao inicial podia criar os diretorios-pai como root:700.
  os.chown(part,uid,gid)
  if part==home/'.local/state/pioneiro-hub':part.chmod(0o700)
 return home/'.local/state/pioneiro-hub'

def recover():
 if sys.platform!='linux' or os.geteuid()!=0:raise RuntimeError('A recuperacao requer autorizacao administrativa no Debian.')
 import pwd
 caller=pwd.getpwnam('helena')
 private=prepare_private_directory(caller.pw_dir,caller.pw_uid,caller.pw_gid)
 for name in ('resultado-instalacao.json','acessos-iniciais.json'):
  file=private/name
  if file.is_symlink() or not file.is_file():raise RuntimeError('Arquivo esperado nao encontrado: '+name+'. Nenhuma senha foi trocada.')
  json.loads(file.read_text(encoding='utf-8'))
  os.chown(file,caller.pw_uid,caller.pw_gid);file.chmod(0o600)
 run('systemctl','is-active','--quiet','pioneiro-hub.service')
 if b'Pioneiro' not in response(f'http://127.0.0.1:{PORT}/'):raise RuntimeError('O servico nao respondeu ao teste local.')
 print('Acesso aos comprovantes e aos logins corrigido. Servico ativo; contas e dados preservados.',flush=True)

def configure_administrators(app,private,uid,gid):
 """Migra somente as duas contas iniciais; mantem IDs, autoria e demais usuarios."""
 alphabet='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
 file=private/'acessos-iniciais.json'
 previous=file.read_bytes() if file.exists() else None
 saved=json.loads(previous.decode('utf-8')) if previous else []
 changed=[]
 try:
  with app.db() as c:
   has_admin=c.execute("SELECT COUNT(*) FROM users WHERE role IN ('admin','ti') AND active=1").fetchone()[0]
   definitions=[('rachel','paulovictor','Paulo Victor'),('diretor','flavio','Flávio')]
   for old,username,name in definitions:
    source=c.execute("SELECT * FROM users WHERE username=? AND role='admin'",(old,)).fetchone() if has_admin else None
    target=c.execute('SELECT * FROM users WHERE username=?',(username,)).fetchone()
    if source and target and source['id']!=target['id']:raise RuntimeError('O usuario '+username+' ja existe. Nenhum usuario foi unido automaticamente.')
    if not has_admin or source:
     password=''.join(secrets.choice(alphabet) for _ in range(8))
     if source:
      c.execute('UPDATE users SET username=?,name=?,password=? WHERE id=?',(username,name,app.password_hash(password),source['id']))
      c.execute('DELETE FROM sessions WHERE user_id=?',(source['id'],))
     else:c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',(username,name,app.password_hash(password),'admin','{}'))
     changed.append({'username':username,'name':name,'password':password})
     saved=[x for x in saved if x.get('username') not in (old,username)]
     saved.append(changed[-1])
   if changed:
    write(file,json.dumps(saved,ensure_ascii=False,indent=2),0o600);os.chown(file,uid,gid)
 except Exception:
  if changed:
   if previous is None:file.unlink(missing_ok=True)
   else:file.write_bytes(previous)
  raise
 return changed

def configure_technical_admin(app):
 with app.db() as c:
  existing=c.execute("SELECT role FROM users WHERE username='adm/ti'").fetchone()
  if existing:
   if existing['role']!='ti':raise RuntimeError('O nome adm/ti já pertence a outra conta.')
   return
 print('Escolha a senha do novo acesso ADM/TI. Ela nao aparece na tela.',flush=True)
 first=getpass.getpass('Senha do ADM/TI: ')
 if not 8<=len(first)<=128 or first!=getpass.getpass('Confirme a senha do ADM/TI: '):
  raise RuntimeError('As senhas devem ser iguais e conter pelo menos 8 caracteres.')
 with app.db() as c:
  c.execute("INSERT INTO users(username,name,password,role,permissions) VALUES('adm/ti','ADM/TI',?,'ti','{}')",(app.password_hash(first),))

def initialize_app(release):
 server=release/'server'
 spec=importlib.util.spec_from_file_location('pioneiro_installed',server/'app.py')
 app=importlib.util.module_from_spec(spec)
 sys.path.insert(0,str(server))
 try:spec.loader.exec_module(app)
 finally:sys.path.pop(0)
 app.init()
 return app

def main():
 if sys.platform!='linux' or os.geteuid()!=0:raise RuntimeError('Este pacote precisa ser executado no Debian com autorizacao administrativa.')
 if sys.version_info<(3,11):raise RuntimeError('O servidor precisa de Python 3.11 ou superior. Nenhuma atualizacao automatica do sistema foi feita.')
 import pwd
 caller=pwd.getpwnam('helena')
 private=Path(caller.pw_dir)/'.local/state/pioneiro-hub'
 for p in (TARGET,STATE,private):
  if p.is_symlink():raise RuntimeError('Diretorio inesperado: '+str(p))
 print('[1/7] Verificando o pacote e os servicos existentes.',flush=True)
 tailscale=shutil.which('tailscale')
 if not tailscale:raise RuntimeError('Tailscale nao foi encontrado. O instalador nao alterou os outros aplicativos.')
 funnel=json.loads(run(tailscale,'funnel','status','--json',timeout=20) or '{}')
 public_port=choose_funnel_port(funnel)
 status=json.loads(run(tailscale,'status','--json',timeout=20))
 dns=status.get('Self',{}).get('DNSName','').rstrip('.')
 if not dns.endswith('.ts.net') or not all(c.isalnum() or c in '.-' for c in dns):raise RuntimeError('O endereco HTTPS do Tailscale nao esta disponivel.')
 url=f'https://{dns}:{public_port}/'
 with zipfile.ZipFile(sys.argv[0]) as package:
  files=json.loads(package.read('manifest.json'))
  payload={name:package.read('release/'+name) for name in files}
  for name,digest in files.items():
   p=Path(name)
   if p.is_absolute() or '..' in p.parts or not name.startswith(('hub/','server/','deploy/')):raise RuntimeError('Caminho invalido no pacote.')
   if hashlib.sha256(payload[name]).hexdigest()!=digest:raise RuntimeError('Arquivo corrompido: '+name)
 release_id=hashlib.sha256(json.dumps(files,sort_keys=True).encode()).hexdigest()[:20]
 release=TARGET/'releases'/release_id
 old_current=TARGET/'current'
 if old_current.exists() and not old_current.is_symlink():raise RuntimeError('O caminho de ativacao atual nao e um vinculo de versao.')
 old_link=os.readlink(old_current) if old_current.is_symlink() else None
 old_active=subprocess.run(['systemctl','is-active','--quiet','pioneiro-hub.service']).returncode==0
 if not old_active:
  with socket.socket() as sock:
   try:sock.bind(('127.0.0.1',PORT))
   except OSError:raise RuntimeError(f'A porta local {PORT} esta ocupada. O aplicativo existente foi preservado.')
 try:service_user=pwd.getpwnam('pioneiro')
 except KeyError:
  run('/usr/sbin/useradd','--system','--home-dir',str(STATE),'--shell','/usr/sbin/nologin','pioneiro');service_user=pwd.getpwnam('pioneiro')
 os.umask(0o077);STATE.mkdir(parents=True,exist_ok=True);STATE.chmod(0o700);os.chown(STATE,service_user.pw_uid,service_user.pw_gid)
 print('[2/7] Preparando a versao do HUB e preservando os dados existentes.',flush=True)
 release.mkdir(parents=True,exist_ok=True);release.chmod(0o755)
 for parent in (TARGET,TARGET/'releases'):parent.chmod(0o755)
 for name,content in payload.items():
  destination=release/name
  if destination.exists() and destination.read_bytes()!=content:raise RuntimeError('Uma versao diferente ocupa o mesmo destino.')
  destination.parent.mkdir(parents=True,exist_ok=True)
  for parent in destination.parents:
   if parent==release:break
   parent.chmod(0o755)
  destination.write_bytes(content);destination.chmod(0o644)
 print('Instalando e conferindo a revisão de português no próprio Debian.',flush=True)
 install_languagetool()
 if (STATE/'hub.sqlite3').exists():
  import sqlite3
  backup=STATE/('antes-instalar-'+time.strftime('%Y%m%d-%H%M%S')+'.sqlite3')
  source=sqlite3.connect(STATE/'hub.sqlite3');target=sqlite3.connect(backup)
  try:source.backup(target)
  finally:source.close();target.close()
  os.chown(backup,service_user.pw_uid,service_user.pw_gid)
 os.environ['HUB_DATA']=str(STATE)
 app=initialize_app(release)
 print('[3/7] Preparando os acessos de Paulo Victor e Flavio.',flush=True)
 private=prepare_private_directory(caller.pw_dir,caller.pw_uid,caller.pw_gid)
 accounts=configure_administrators(app,private,caller.pw_uid,caller.pw_gid)
 configure_technical_admin(app)
 for path in STATE.rglob('*'):
  if path.is_symlink():raise RuntimeError('Vinculo inesperado no diretorio de dados.')
  os.chown(path,service_user.pw_uid,service_user.pw_gid);path.chmod(0o700 if path.is_dir() else 0o600)
 private=prepare_private_directory(caller.pw_dir,caller.pw_uid,caller.pw_gid)
 print('[4/7] Configurando inicializacao automatica e backup diario.',flush=True)
 previous_service=Path('/etc/systemd/system/pioneiro-hub.service')
 old_service=previous_service.read_text() if previous_service.exists() else None
 if old_active:run('systemctl','stop','pioneiro-hub.service')
 next_link=TARGET/'current.next';next_link.unlink(missing_ok=True);next_link.symlink_to(release,target_is_directory=True);next_link.replace(old_current)
 service=f'''[Unit]
Description=Pioneiro Odonto HUB
After=network.target
[Service]
User=pioneiro
Group=pioneiro
WorkingDirectory={TARGET}/current
Environment=HUB_DATA={STATE}
Environment=HUB_ORIGINS=https://pvmambembe31.github.io
ExecStart=/usr/bin/python3 {TARGET}/current/server/app.py serve --host 127.0.0.1 --port {PORT}
Restart=on-failure
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths={STATE}
[Install]
WantedBy=multi-user.target
'''
 write(previous_service,service)
 backup_service=payload['deploy/pioneiro-backup.service'].decode().replace('/opt/pioneiro-hub/server/','/opt/pioneiro-hub/current/server/')
 write('/etc/systemd/system/pioneiro-backup.service',backup_service)
 write('/etc/systemd/system/pioneiro-backup.timer',payload['deploy/pioneiro-backup.timer'].decode())
 run('systemctl','daemon-reload')
 try:
  run('systemctl','enable','--now','pioneiro-hub.service');run('systemctl','enable','--now','pioneiro-backup.timer')
  for _ in range(20):
   try:
    if b'Pioneiro' not in response(f'http://127.0.0.1:{PORT}/'):raise RuntimeError('Pagina inesperada.')
    break
   except Exception:time.sleep(.5)
  else:raise RuntimeError('O servico nao respondeu ao teste local.')
  run('systemctl','is-active','--quiet','pioneiro-hub.service')
 except Exception:
  run('systemctl','stop','pioneiro-hub.service')
  if old_link:
   next_link.unlink(missing_ok=True);next_link.symlink_to(old_link,target_is_directory=True);next_link.replace(old_current)
  if old_service is not None:write(previous_service,old_service)
  run('systemctl','daemon-reload')
  if old_active:run('systemctl','start','pioneiro-hub.service')
  raise RuntimeError('A nova versao falhou no teste local. A versao anterior foi restaurada quando disponivel.')
 print('[5/7] Ativando o HTTPS para celular e computador.',flush=True)
 write(STATE/('funnel-antes-'+time.strftime('%Y%m%d-%H%M%S')+'.json'),json.dumps(funnel,indent=2),0o600)
 online_error='';verified=False
 try:
  run(tailscale,'funnel','--bg','--https='+str(public_port),EXPECTED_PROXY,timeout=60)
  for _ in range(6):
   try:
    if b'Pioneiro' not in response(url):raise RuntimeError('Endereco retornou outro aplicativo.')
    verified=True;break
   except Exception as e:online_error=str(e);time.sleep(2)
 except Exception as e:online_error=str(e)
 print('[6/7] Conferindo banco, login, anexos e backup.',flush=True)
 with app.db() as c:check=c.execute('PRAGMA integrity_check').fetchone()[0]
 if check!='ok':raise RuntimeError('A verificacao de integridade do banco falhou.')
 catalog=json.loads(response(f'http://127.0.0.1:{PORT}/api/vitrine'))
 if not isinstance(catalog.get('products'),list):raise RuntimeError('A vitrine publica retornou uma resposta invalida.')
 # Conta de verificacao temporaria: valida gravacao autenticada e e removida ao terminar.
 check_user='_install_'+secrets.token_hex(8);check_password=secrets.token_urlsafe(24);uid=None;client_id=None;document_id=None
 try:
  with app.db() as c:uid=c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',(check_user,'Verificacao temporaria',app.password_hash(check_password),'admin','{}')).lastrowid
  login=json.loads(response(f'http://127.0.0.1:{PORT}/api/login',{'username':check_user,'password':check_password}))
  auth={'Authorization':'Bearer '+login['token']}
  if json.loads(response(f'http://127.0.0.1:{PORT}/api/me',headers=auth))['id']!=uid:raise RuntimeError('Teste de autenticacao falhou.')
  review=json.loads(response(f'http://127.0.0.1:{PORT}/api/proofread',{'text':'O equipamnto foi revisado.'},headers=auth))
  if not review.get('matches'):raise RuntimeError('O teste do corretor integrado ao HUB falhou.')
  created=json.loads(response(f'http://127.0.0.1:{PORT}/api/clients',{'name':check_user},headers={**auth,'Idempotency-Key':secrets.token_hex(16)}));client_id=created['id']
  pdf=b'%PDF-1.4\nPioneiro installation check '+secrets.token_hex(8).encode()
  uploaded=json.loads(response(f'http://127.0.0.1:{PORT}/api/documents/upload',pdf,headers={**auth,'Content-Type':'application/pdf','X-File-Name':'verificacao-instalacao.pdf','X-Client-Id':str(client_id),'X-Category':'technical','Idempotency-Key':secrets.token_hex(16)}));document_id=uploaded['id']
  if response(f'http://127.0.0.1:{PORT}/api/documents/{document_id}',headers=auth)!=pdf:raise RuntimeError('O teste de salvar e recuperar o anexo falhou.')
 finally:
  if uid:
   with app.db() as c:
    if document_id:
     doc=c.execute('SELECT path FROM documents WHERE id=? AND author=?',(document_id,uid)).fetchone()
     if doc:(STATE/'uploads'/doc['path']).unlink(missing_ok=True)
     c.execute('DELETE FROM documents WHERE id=? AND author=?',(document_id,uid))
    if client_id:c.execute('DELETE FROM records WHERE id=? AND author=?',(client_id,uid))
    c.execute('DELETE FROM requests WHERE user_id=?',(uid,));c.execute('DELETE FROM audit WHERE user_id=?',(uid,));c.execute('DELETE FROM sessions WHERE user_id=?',(uid,));c.execute('DELETE FROM users WHERE id=?',(uid,))
 run('/usr/sbin/runuser','-u','pioneiro','--','env','HUB_DATA='+str(STATE),'/usr/bin/python3',str(TARGET/'current/server/app.py'),'backup',timeout=120)
 report={'installed':True,'release':release_id,'service':'active','database_check':check,'proofread':'active','url':url,'online_verified':verified,'online_error':online_error,'data':str(STATE),'verified_at':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
 write(private/'resultado-instalacao.json',json.dumps(report,ensure_ascii=False,indent=2),0o600);os.chown(private/'resultado-instalacao.json',caller.pw_uid,caller.pw_gid)
 print('[7/7] HUB instalado. '+('HTTPS verificado: '+url if verified else 'O HTTPS ainda precisa de verificacao; o motivo foi salvo no relatorio.'),flush=True)

if __name__=='__main__':
 try:recover() if '--recover' in sys.argv else main()
 except Exception as e:print('\nINSTALACAO NAO CONFIRMADA: '+str(e),flush=True);sys.exit(1)
