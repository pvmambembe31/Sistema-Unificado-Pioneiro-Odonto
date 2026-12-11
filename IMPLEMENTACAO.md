# Pioneiro Odonto HUB — primeira versão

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

## Pendências de ativação

Endereço/acesso ao Debian, domínio HTTPS, contas iniciais, configuração da URL da API e publicação. Requer teste integrado em celular real e restauração do backup antes da entrada em produção. O backend padrão Python opera em threads atrás do Nginx; a capacidade precisa ser validada para a quantidade real de usuários. O histórico completo de movimentações está disponível pela API `/api/movements`; a interface oferece lançamento e saldo. Anexos são organizados por cliente, sem vínculo individual à OS nesta versão.
