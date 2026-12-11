# Pioneiro Odonto HUB — primeira versão

## Atualização 3.0 — documentos e exclusão com recuperação

- OS, inventário por cliente, pedido de compras, ordem preventiva, retirada de peças e inventário de vendas com a logo oficial, identificação da empresa, numeração, assinaturas e prévia A4 isolada da interface.
- Novos documentos aceitam múltiplos itens, edição e fotos nos pedidos/inventários de vendas. Retirada e preventiva permitem selecionar equipamentos do inventário. O cadastro de cliente pode ser aberto durante o preenchimento, preservando o rascunho.
- PDF pela impressão do navegador: modelos usuais cabem em uma folha A4; conteúdos longos continuam em páginas numeradas, com cabeçalhos repetidos e preservação do texto. A janela de impressão deve usar A4, escala 100% e sem cabeçalhos/rodapés do navegador.
- Exclusão de clientes, equipamentos, OS, documentos, compras, preventivas, retiradas, estoque, financeiro e funcionários, respeitando permissões e revisões. Registros vinculados exigem confirmação explícita de administrador. Vínculos indiretos de movimentações também são incluídos; saldos negativos bloqueiam a operação.
- Lixeira administrativa recupera cadastros e vínculos do mesmo lote, mantém os mesmos IDs e impede restaurar duplicidades. Arquivos permanecem guardados no Debian. Ao excluir funcionário, seus acessos são desativados; restaurar o cadastro não reativa o login automaticamente.
- Migração aditiva no SQLite, com backup anterior à instalação e preservação de registros, arquivos, logins e senhas. Extraia `Pioneiro-Atualizar-HUB-v3.zip` e execute `Atualizar-Pioneiro.bat` pelo Windows.
- `node tests/documents.cjs` verifica os seis tipos, A4, inventário de 20 equipamentos em uma página, texto longo, cadastro de cliente na retirada e exclusão/restauração. Requer Playwright, Chrome e pdfinfo; PDF/screenshot de conferência ficam em diretório temporário ou em `HUB_PDF_OUTPUT`.

## Atualização 2.0 — identidade, relatórios e acesso persistente

- Logo oficial da Pioneiro Médico & Odonto, cores vinho `#801537` e azul-marinho `#102d49`, novas telas de login, painel e gerador de relatórios.
- O gerador está no menu e no painel: relatórios de OS, financeiro, inventário, estoque e gerencial completo; atalhos diário, semanal, mensal e mês anterior; filtros por cliente, técnico e situação; PDF pela impressão e CSV compatível com Excel. Inventário e estoque são posições atuais; serviços e financeiro respeitam o período.
- A opção marcada “Continuar conectado” guarda o token neste navegador, com sessão sem data de expiração no servidor. Sair, revogar o acesso ou apagar os dados do navegador encerra esse acesso. A senha não é salva em texto no armazenamento do aplicativo; o formulário usa o gerenciador de senhas do navegador quando suportado.
- Senhas a partir de 8 caracteres; troca da própria senha em “Meu acesso”, mantendo a sessão atual e revogando as outras.
- O atualizador migra somente as contas iniciais `rachel` e `diretor` para `paulovictor` (Paulo Victor) e `flavio` (Flávio), conserva IDs/autoria e gera senhas iniciais de 8 caracteres. Novas execuções não redefinem essas senhas. Outros usuários permanecem como cadastrados.
- Extraia `Pioneiro-Atualizar-HUB-v3.zip` e execute `Atualizar-Pioneiro.bat` no Windows para aplicar a API, relatórios, sessões e contas no Debian. O pacote verifica a instalação e abre o arquivo privado dos acessos.
- Verificação local: 10 testes da API, 7 testes do instalador/migração e teste E2E no Chrome aprovados. Cobrem sessão sem prazo, persistência em novo contexto de navegador, exportação CSV, inventário por cliente, isolamento financeiro e preservação dos IDs na migração. A aplicação no Debian depende da execução do atualizador.

Nova aplicação em `hub/`, API em `server/`. O sistema antigo da raiz foi preservado. Referência analisada: `js/modules/serviceOrder.js`, `inventory.js` e `main.js` do repositório Sistema-Unificado-Pioneiro-Odonto. Antes, os formulários usavam localStorage; não havia banco compartilhado nem autenticação no servidor. Dados antigos não são importados automaticamente.

## Recursos implementados

- Cadastro de clientes com contato, documento, endereço, contrato/licitação e observações.
- Central de cada cliente: cadastro, equipamentos, OS, documentos e financeiro conforme permissões.
- Inventário: cliente → unidade → sala → equipamento, marca, modelo, série e patrimônio.
- OS com número único baseado no identificador do banco, cliente/equipamento, técnico, data, tipo, defeito, condição, serviço, observações e situação; impressão/salvar PDF pelo navegador. Não há assinatura digital certificada nesta versão.
- Estoque com código único, estoque mínimo, entradas/saídas, motivo e vínculo à OS. Movimentações imutáveis e saldo negativo bloqueado.
- Financeiro: receitas/despesas, valores em centavos, pendente/pago, cliente e data.
- Relatórios por data do atendimento e data do lançamento financeiro; atalhos diário, semanal (segunda a hoje), mensal (dia 1 a hoje), período livre e impressão/PDF. Valores financeiros aparecem somente para quem tem essa permissão.
- Funcionários e logins individuais vinculáveis. Administradores têm acesso total. Equipe recebe leitura/gravação por módulo. Administrador pode ajustar permissões, ativar/desativar acessos e redefinir senhas; essas alterações encerram as sessões do usuário afetado.
- Upload de JPEG, PNG, WebP e PDF até 15 MB. Armazenamento em disco do Debian, metadados no SQLite, download autenticado e notas fiscais restritas ao financeiro. Sem OCR ou emissão de nota fiscal.
- Botão atualizar dados, idempotência nas gravações de registros, revisões para impedir sobrescrita simultânea, unicidade por documento, série/marca/cliente e código de estoque. Sem documento, clientes homônimos ainda exigem conferência humana. OS diferentes para o mesmo serviço não são semanticamente detectadas.
- Registro de auditoria no banco (consulta administrativa em `/api/audit`).
- PWA responsiva com manifest e service worker: instala nos navegadores compatíveis, abre no celular e PC. Offline só carrega a interface; dados e gravações exigem conexão. Não guarda documentos ou respostas privadas no cache.
- Backup do SQLite por API de backup consistente e arquivo tar.gz com anexos. Não faz cópia externa automática.

## Rodar localmente

Requisito: Python 3.11 ou superior.

```powershell
python server/app.py create-admin
python server/app.py serve
```

Abra `http://127.0.0.1:8080`. Crie dois administradores separados para o proprietário e você. Não há senha padrão ou dados fictícios carregados.

## Instalar pelo Windows sem operar a tela do Debian

O pacote `downloads/Pioneiro-Instalar-pelo-Windows.zip` contém o `.bat`, o coordenador Python e o instalador Debian autocontido. Extraia todos os arquivos no Windows e execute `Instalar-Pioneiro.bat`. Ele usa a configuração existente do aplicativo Abrir Debian (nome de rede, endereço atual e chave local; nenhuma chave é incluída no pacote), transfere por SCP e executa sudo com terminal interativo. A senha administrativa é digitada diretamente no sudo e não é recebida ou armazenada pelo programa.

O instalador cria uma versão em `/opt/pioneiro-hub/releases`, mantém os dados em `/var/lib/pioneiro-hub`, ativa o serviço na porta local 43129 e o timer de backup. Os logins iniciais `paulovictor` e `flavio` têm senhas aleatórias, salvas no Windows em `%LOCALAPPDATA%\PioneiroOdonto\ACESSOS-PRIVADOS.txt`. Reinstalação preserva contas e dados. O comprovante fica em `resultado-instalacao.json` na mesma pasta. O instalador valida login, gravação e recuperação de anexo, integridade do SQLite e geração de backup; os registros sintéticos de verificação são removidos pelo próprio instalador.

O acesso externo utiliza o Tailscale já existente, com Funnel HTTPS em porta exclusiva 8443 ou 10000. O instalador verifica ocupação e não altera as rotas 443 de outros aplicativos. Se a configuração do Tailscale exigir autorização adicional, ou se a conta Debian não puder usar sudo, a execução informa a falha; não declara acesso online sem verificar. Python 3.11+, systemd, sudo e Tailscale são pré-requisitos. Nenhuma reinstalação automática do sistema é feita.

Para reconstruir o ZIP: `python -B deploy/build_installer.py`. Quatro testes locais do instalador aprovados: hashes/conteúdo do pacote, preservação de rotas existentes, escolha de porta livre e reconhecimento da própria rota em reinstalação. Não houve execução administrativa real no Debian durante a preparação do pacote.

## Debian

1. Instalar Python 3, Nginx e ferramenta de certificado TLS. Copiar `server/`, `hub/` e `deploy/` para `/opt/pioneiro-hub`. O usuário de serviço deve conseguir ler esses diretórios.
2. Criar usuário de sistema `pioneiro`, diretório `/var/lib/pioneiro-hub`, proprietário pioneiro e modo 700.
3. Definir `HUB_DATA=/var/lib/pioneiro-hub` ao executar `create-admin` como o usuário de serviço. Criar os dois administradores interativamente. Senhas não entram no GitHub.
4. Copiar o serviço para `/etc/systemd/system/`, recarregar systemd e habilitar `pioneiro-hub`.
5. Ajustar o domínio em `nginx.conf`, ativar o site, configurar DNS e certificado HTTPS. O exemplo HTTP é somente a base para configuração TLS; não liberar acesso externo sem TLS.
6. Habilitar o timer de backup fornecido. Copiar os backups regularmente para outro dispositivo. O timer conserva os arquivos; definir retenção de acordo com o espaço disponível. Restauração: parar serviço, extrair `hub.sqlite3` e `uploads/` para diretório de dados vazio, corrigir proprietário, iniciar serviço e conferir os registros.

## GitHub Pages + Debian

O código fica neste repositório. Para servir a interface pelo GitHub Pages, publique somente `hub/` como artefato do Pages e configure `window.HUB_API` em `hub/config.js` com a URL HTTPS do Debian. Em `/etc/pioneiro-hub.env`, definir `HUB_ORIGINS=https://pvmambembe31.github.io` (origem sem caminho). A API continua no Debian. A hospedagem Pages sozinha não executa esta API nem guarda os anexos. Alternativamente, servir interface e API no domínio do Debian dispensa CORS e mantém o código no GitHub.

## Verificação

```powershell
python -m unittest discover -s tests -v
node --check hub/app.js
node --check hub/sw.js
```

Testes cobrem isolamento financeiro, autenticação, revogação de sessão, limite de login, idempotência, duplicidade, conflito de revisão, relacionamento cliente/equipamento, numeração de OS, saldo de estoque e proteção de documentos fiscais.

Validação realizada: sete testes da API aprovados, incluindo duas edições concorrentes, e teste E2E no Chrome com login, cadastro de cliente, equipamento por sala, OS, entrada de estoque, relatório mensal, criação de funcionário com acesso restrito, tela de 390 px e botão de atualização. O E2E usa banco temporário e não deixa contas de teste no sistema. Para repetir, disponibilize Playwright e Chrome e execute `node tests/browser.cjs`; as variáveis `HUB_PLAYWRIGHT` (caminho do pacote) e `HUB_CHROME` (executável) são opcionais para instalações já existentes. Não houve teste em aparelho físico ou servidor Debian.

## Estado da publicação

O GitHub Pages e o Debian já foram ativados pelo instalador Windows. Alterações de servidor exigem executar o atualizador correspondente; publicar o Pages atualiza somente a interface. Os novos módulos retornando 404 em servidores anteriores não impedem a entrada na interface.

O histórico de movimentações permanece na API `/api/movements`; a interface oferece lançamento e saldo. Anexos são organizados por cliente. A validação local não substitui o comprovante emitido pelo instalador após executar a nova versão no Debian.
