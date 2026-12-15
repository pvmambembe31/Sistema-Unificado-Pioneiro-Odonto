"""Monta pacote Windows + instalador Debian autocontido, sem senhas/chaves."""
import hashlib
import json
from pathlib import Path
import zipfile

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'downloads'

def build():
 OUT.mkdir(exist_ok=True)
 release={}
 for folder in ('hub','server','deploy'):
  for path in sorted((ROOT/folder).rglob('*')):
   if path.is_file() and '__pycache__' not in path.parts and (folder!='deploy' or path.suffix in ('.service','.timer')):
    release[path.relative_to(ROOT).as_posix()]=path.read_bytes()
 manifest={name:hashlib.sha256(content).hexdigest() for name,content in release.items()}
 pyz=OUT/'Pioneiro-Debian.pyz'
 with zipfile.ZipFile(pyz,'w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('__main__.py',(ROOT/'deploy/installer_debian.py').read_bytes())
  z.writestr('manifest.json',json.dumps(manifest,sort_keys=True))
  for name,content in release.items():z.writestr('release/'+name,content)
 sha=hashlib.sha256(pyz.read_bytes()).hexdigest()+'  Pioneiro-Debian.pyz\n'
 (OUT/'Pioneiro-Debian.sha256').write_text(sha,encoding='ascii')
 instructions='''HUB PIONEIRO ODONTO — INSTALAR PELO WINDOWS

1. Extraia TODOS os arquivos deste ZIP para uma pasta no Windows.
2. Abra Atualizar-Pioneiro.bat (ou Instalar-Pioneiro.bat) com dois cliques, usando o mesmo usuario Windows do app Abrir Debian.
3. Digite a senha administrativa do Debian quando ela for solicitada. A senha nao aparece enquanto voce digita.
4. Aguarde. Se o HTTPS for confirmado, o navegador abre o HUB.

Os acessos iniciais paulovictor (Paulo Victor) e flavio (Flavio), com senhas de 8 caracteres, sao salvos em:
%LOCALAPPDATA%\\PioneiroOdonto\\ACESSOS-PRIVADOS.txt
O comprovante fica em resultado-instalacao.json nessa mesma pasta.

O Debian precisa estar ligado e o acesso existente do aplicativo Abrir Debian precisa funcionar.
O instalador usa a chave ja existente; nao inclui chaves nem senhas no pacote.
Ele pede autorizacao sudo e pode falhar se a conta helena nao tiver esse direito.
O servico, o banco, os anexos e os backups ficam no Debian, em /var/lib/pioneiro-hub.
O HTTPS usa Tailscale Funnel em porta livre 8443 ou 10000. Nao altera a rota 443 dos outros aplicativos.
Pode haver uma autorizacao adicional do Tailscale se o Funnel nao estiver habilitado para o servidor.
Esta atualizacao corrige as contas iniciais rachel/diretor para paulovictor/flavio, mantendo os mesmos IDs e dados. As novas senhas iniciais tem 8 caracteres. Depois dessa migracao, reexecutar preserva as senhas existentes.

Novidade 3.9: vitrine publica ligada ao HUB, permissoes por perfil, metricas e login em endereco separado do site.
Depois de atualizar, entre novamente com seu usuario e senha no endereco do Debian.
Recurso 3.8: cadastro de contratos, cobertura e itens extras, e relatorio mensal dos servicos executados por local.
Recurso 3.7: financeiro por empresa, caixa consolidado e resultado gerencial com compras e vendas de equipamentos.
Recurso 3.6: mudanca de situacao direto na lista, abas por situacao e numeracao independente de OS por empresa.
Recurso 3.5.1: o Debian mantem os 3 backups gerais mais recentes e o painel ADM/TI permite apagar backups definitivamente.
Recurso 3.5: modo escuro, filtros por empresa, painel ADM/TI, numeracao por serie, backups e fotos nos documentos. Na primeira instalacao desta versao, crie e confirme a senha do login adm/ti no terminal.
Recurso 3.4.1: o atualizador baixa o LanguageTool pelos espelhos MacPorts, com verificacao do SHA-256 oficial.
Recurso 3.4: corretor de portugues LanguageTool local. O Debian precisa de internet na primeira instalacao para baixar o LanguageTool e preparar o Java, se necessario.
Recurso 3.3.1: duas fotos lado a lado na OS e paginas extras identificadas como continuacao.
Recurso 3.3: fotos no formulario de criacao da OS; exclusao definitiva e limpeza da lixeira.
Recurso 3.2: fotos com legenda na ordem de servico, salvas no Debian e incluidas no PDF.
Recurso 3.1.1: a rolagem para durante a assinatura e volta ao tocar em OK.
Recursos 3.1: PDF direto no celular e assinatura manuscrita nos documentos.
Recursos 3.0: excluir e restaurar cadastros; documentos personalizados em A4; pedidos de compras, preventiva, retirada de pecas e inventario de vendas com itens e fotos; selecao ou cadastro de cliente dentro do formulario.
Atualizar preserva os cadastros, arquivos, acessos e senhas existentes.

Este pacote foi validado localmente; a instalacao so e confirmada apos sua execucao real no Debian.
'''
 package=OUT/'Pioneiro-Instalar-pelo-Windows.zip'
 with zipfile.ZipFile(package,'w',zipfile.ZIP_DEFLATED) as z:
  for name in ('Instalar-Pioneiro.bat','Recuperar-Acessos.bat','instalar_windows.py'):
   content=(ROOT/'deploy'/name).read_bytes()
   if name.endswith('.bat'):content=content.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
   z.writestr(name,content)
  z.write(pyz,arcname=pyz.name);z.writestr('Pioneiro-Debian.sha256',sha);z.writestr('LEIA-ME.txt',instructions)
 update=OUT/'Pioneiro-Atualizar-HUB-v3.9.zip'
 with zipfile.ZipFile(package) as source,zipfile.ZipFile(update,'w',zipfile.ZIP_DEFLATED) as z:
  for entry in source.infolist():z.writestr(entry,source.read(entry.filename))
  z.writestr('Atualizar-Pioneiro.bat',(ROOT/'deploy/Instalar-Pioneiro.bat').read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
 repair=OUT/'Pioneiro-Corrigir-Acessos.zip'
 with zipfile.ZipFile(repair,'w',zipfile.ZIP_DEFLATED) as z:
  for name in ('Recuperar-Acessos.bat','instalar_windows.py'):
   content=(ROOT/'deploy'/name).read_bytes()
   if name.endswith('.bat'):content=content.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
   z.writestr(name,content)
  z.write(pyz,arcname=pyz.name);z.writestr('Pioneiro-Debian.sha256',sha)
  z.writestr('LEIA-ME.txt','Extraia todos os arquivos e execute Recuperar-Acessos.bat no Windows. Digite a senha administrativa do Debian quando pedir. Corrige o acesso aos comprovantes e recupera os logins existentes, sem reinstalar, trocar senhas ou alterar dados. O arquivo privado com os logins sera aberto no Windows ao terminar.\n')
 return package

if __name__=='__main__':print(build())
