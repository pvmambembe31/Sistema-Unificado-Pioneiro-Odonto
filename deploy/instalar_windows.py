"""Instalador iniciado pelo usuario no Windows; nao recebe nem guarda senha do sudo."""
import getpass
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import webbrowser

HERE=Path(__file__).resolve().parent
USER='helena'
HOSTS=('debian.local','192.168.1.10','100.81.76.69')

def run(args,**kwargs):
 return subprocess.run(args,check=True,**kwargs)

def main():
 recovery='--recover' in sys.argv
 if os.name!='nt': raise RuntimeError('Execute este instalador no Windows.')
 if not shutil.which('ssh.exe') or not shutil.which('scp.exe'): raise RuntimeError('OpenSSH do Windows nao foi encontrado.')
 bundle=HERE/'Pioneiro-Debian.pyz'
 expected=(HERE/'Pioneiro-Debian.sha256').read_text().split()[0]
 if hashlib.sha256(bundle.read_bytes()).hexdigest()!=expected: raise RuntimeError('O pacote esta incompleto ou foi alterado. Extraia novamente o ZIP original.')
 key=Path(os.environ['LOCALAPPDATA'])/'AbrirDebian'/'id_ed25519'
 if not key.is_file(): raise RuntimeError('A chave do aplicativo Abrir Debian nao foi encontrada. Nenhuma alteracao foi realizada.')
 options=['-i',str(key),'-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','HostKeyAlias=192.168.0.5','-o','ConnectTimeout=6','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2']
 print('HUB PIONEIRO ODONTO - '+('recuperar acessos' if recovery else 'instalacao automatica no seu Debian'),flush=True)
 print('Localizando o servidor pelo acesso existente do Debian Hub...',flush=True)
 host=None;failures=[]
 for candidate in HOSTS:
  result=subprocess.run(['ssh.exe',*options,USER+'@'+candidate,'printf PIONEIRO_SSH_OK'],capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=15)
  if result.returncode==0 and result.stdout=='PIONEIRO_SSH_OK':host=candidate;break
  failures.append(candidate+': '+result.stderr.strip()[-300:])
 if not host: raise RuntimeError('Nao foi possivel conectar com a chave e identidade existentes.\n'+'\n'.join(failures))
 print('Conectado. Conferindo o pacote e transferindo os arquivos...',flush=True)
 target=USER+'@'+host
 stage_result=run(['ssh.exe',*options,target,"umask 077; mktemp -d /home/helena/.pioneiro-instalar-XXXXXXXX"],capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=15)
 stage=stage_result.stdout.strip()
 if not stage.startswith('/home/helena/.pioneiro-instalar-') or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/._-' for c in stage):raise RuntimeError('O destino de transferencia retornado pelo servidor e invalido.')
 run(['scp.exe',*options,str(bundle),target+':'+stage+'/Pioneiro-Debian.pyz'])
 print('\nDigite a senha administrativa do Debian quando aparecer o pedido. Ela nao sera exibida nem salva.\n',flush=True)
 remote='sudo -p '+shlex.quote('Senha administrativa do Debian: ')+' /usr/bin/python3 -u '+shlex.quote(stage+'/Pioneiro-Debian.pyz')+(' --recover' if recovery else '')
 run(['ssh.exe',*options,'-t',target,remote])
 print('Buscando o comprovante da instalacao...',flush=True)
 result=subprocess.run(['ssh.exe',*options,target,'cat "$HOME/.local/state/pioneiro-hub/resultado-instalacao.json"'],capture_output=True,text=True,encoding="utf-8",errors="replace")
 if result.returncode:
  print('O comando no Debian terminou com sucesso, mas o Windows nao conseguiu ler o comprovante.\nExecute Recuperar-Acessos.bat; nao e necessario reinstalar o HUB.\nDetalhe: '+result.stderr.strip(),flush=True)
  return 2
 report=json.loads(result.stdout)
 local=Path(os.environ['LOCALAPPDATA'])/'PioneiroOdonto';local.mkdir(parents=True,exist_ok=True)
 report_file=local/'resultado-instalacao.json';report_file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 accounts_result=subprocess.run(['ssh.exe',*options,target,'cat "$HOME/.local/state/pioneiro-hub/acessos-iniciais.json"'],capture_output=True,text=True,encoding="utf-8",errors="replace")
 if accounts_result.returncode==0:
  accounts=json.loads(accounts_result.stdout)
  access_file=local/'ACESSOS-PRIVADOS.txt'
  lines=['HUB PIONEIRO ODONTO — acessos administrativos iniciais','', 'Endereco: '+(report.get('url') or 'Consulte o relatorio de instalacao'),'']
  for account in accounts:lines.extend(['Nome: '+account['name'],'Usuario: '+account['username'],'Senha: '+account['password'],''])
  lines.append('Guarde este arquivo em local privado. Uma reinstalacao preserva as contas existentes.')
  access_file.write_text('\n'.join(lines),encoding='utf-8')
  owner=os.environ.get('USERDOMAIN','')+'\\'+getpass.getuser()
  subprocess.run(['icacls.exe',str(access_file),'/inheritance:r','/grant:r',owner+':F'],capture_output=True)
  print('Seus dois acessos estao em: '+str(access_file),flush=True)
  os.startfile(access_file)
 else:
  print('O HUB esta instalado, mas a leitura dos acessos falhou. Execute Recuperar-Acessos.bat.',flush=True)
 print('\nServico: '+report['service']+' | Teste do banco: '+report['database_check'],flush=True)
 if report.get('proofread')=='active':print('Corretor de portugues: ativo e testado no Debian.',flush=True)
 if report.get('online_verified'):
  print('HUB ONLINE: '+report['url'],flush=True);webbrowser.open(report['url'])
 else:
  print('O servico esta instalado, mas a verificacao publica nao foi concluida.',flush=True)
  print(report.get('online_error','Consulte o relatorio em '+str(report_file)),flush=True)
 print('Comprovante salvo em: '+str(report_file),flush=True)

if __name__=='__main__':
 try:sys.exit(main() or 0)
 except KeyboardInterrupt:print('\nOperacao interrompida. Execute novamente para verificar e continuar.');sys.exit(1)
 except Exception as e:print('\nNao foi possivel concluir esta etapa:\n'+str(e));sys.exit(1)
