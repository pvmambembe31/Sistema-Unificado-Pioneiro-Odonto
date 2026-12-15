# Pioneiro Odonto HUB

Nova central de operações com clientes, inventário por unidade/sala, ordens de serviço, estoque, financeiro, documentos, funcionários e permissões.

**Endereco principal do HUB (GitHub Pages):** https://pvmambembe31.github.io/Sistema-Unificado-Pioneiro-Odonto/

**Servidor Debian (API, banco e anexos):** https://debian.tail4baef6.ts.net:8443/

O GitHub guarda o código e pode servir a interface. O login, o banco de dados e os anexos são processados e armazenados no Debian. A interface do Pages se conecta ao mesmo servidor Debian.

A pagina inicial do Pages carrega diretamente o novo HUB, com seus arquivos na raiz. O formulario antigo foi preservado em [legacy-index.html](legacy-index.html), com seus arquivos originais em `css/`, `js/` e `assets/`.

O código atual fica em `hub/` e `server/`. Veja [IMPLEMENTACAO.md](IMPLEMENTACAO.md) para os detalhes técnicos. Não coloque senhas, chaves ou os arquivos de acesso inicial neste repositório.

A versão 3 acrescenta documentos personalizados em A4 (OS, inventários, compras, preventiva e retirada), itens com fotos, cadastro de cliente durante o preenchimento e exclusão com lixeira e restauração administrativa. Para aplicar a API no Debian, extraia `Pioneiro-Atualizar-HUB-v3.9.zip` e execute `Atualizar-Pioneiro.bat` no Windows. Cadastros e acessos existentes são preservados.

A versão 3.1 gera o PDF A4 no navegador e oferece opções para baixar, abrir e compartilhar. A OS e os outros cinco documentos operacionais aceitam assinatura manuscrita em cada campo de assinatura, com nome e data registrados no Debian. Alterações no conteúdo exigem novas assinaturas.

Toque na caixa da assinatura para bloquear a rolagem durante o desenho. Toque em **OK** para liberar a tela e revisar, salvar ou limpar a assinatura.

Na versão 3.2, a aba **Fotos** de cada ordem de serviço recebe até oito imagens da câmera ou da galeria. Cada foto pode ter uma legenda. O registro fotográfico acompanha o PDF, e alterações nele exigem nova assinatura.

Na versão 3.3, adicione fotos enquanto preenche uma nova OS e salve tudo de uma vez. Administradores podem excluir um item definitivamente ou esvaziar a lixeira após confirmação. Backups já existentes podem conter cópias dos itens apagados.

A versão 3.3.1 coloca as fotos lado a lado na própria OS. Se faltar espaço, a página extra identifica a continuação pelo mesmo número e preserva todas as fotos e legendas.

A versão 3.4 integra o LanguageTool 6.6 de código aberto em português do Brasil. O atualizador baixa a distribuição original a partir de espelhos MacPorts ou do LanguageTool e compara o SHA-256 com o publicado pelo projeto, prepara Java 17 ou superior quando necessário e testa o serviço antes de ativar o HUB. O Debian precisa de internet na primeira instalação. O corretor escuta somente na interface local e os textos são revisados ao sair dos campos ou salvar. Alterações de ortografia claras são aplicadas e as demais aparecem como sugestões. Se o serviço estiver indisponível, o HUB ainda permite salvar o formulário.

Na versão 3.5, o acesso `adm/ti` recebe uma senha escolhida no terminal do Debian durante a primeira atualização. O painel TI permite baixar o backup e reiniciar a numeração em uma nova série sem renumerar as ordens antigas. A permissão de revogar/excluir acessos pode ser concedida pelo TI. O backup inclui SQLite, anexos e arquivos da aplicação. Guarde uma cópia fora do servidor e mantenha o arquivo privado.

O Debian mantém até três backups completos (`backup-*.tar.gz`). A retenção é aplicada após gravar com sucesso cada backup diário ou manual. Em **Painel ADM/TI → Backup geral**, é possível baixar ou excluir definitivamente uma cópia do Debian. As cópias SQLite de segurança criadas antes de instalar atualizações (`antes-instalar-*.sqlite3`) ficam fora dessa retenção.

A versão 3.6 organiza cada empresa em abas por situação de OS e permite alterá-la diretamente na lista. Ordens novas usam um número exclusivo por empresa e série, por exemplo `OS-E0007-S01-000001`. Ordens antigas preservam o número emitido. O ADM/TI reinicia somente a empresa escolhida, abrindo uma nova série em 000001. A mudança operacional de situação preserva o estado exibido em um PDF já assinado. Alterações no conteúdo ou nas fotos criam uma nova versão do PDF.

## Financeiro

Use **Financeiro** para consultar o consolidado, as operações sem cliente vinculado ou uma empresa. A aba **Financeiro** no cadastro já abre a empresa selecionada. O caixa usa a data de recebimento ou pagamento, e o resultado gerencial usa a data da operação. Lançamentos pendentes entram em contas a receber e a pagar pelo vencimento.

Registre compras de equipamentos e vendas em lançamentos distintos. Em uma venda, informe o custo total dos itens vendidos para apurar a margem. Compras de equipamentos aparecem em separado e saem do caixa quando pagas. Pedidos de compras e inventários continuam disponíveis como documentos e não geram lançamentos automaticamente.

## Contratos e relatório mensal de serviços

Em **Clientes → Contratos**, cadastre o valor total da vigência, a parcela prevista (opcional) e o que está incluído ou é cobrado à parte. O resumo tem acesso restrito ao Financeiro. **Lançar cobrança** abre o Financeiro com a referência do contrato preenchida para conferência e gravação manual.

Em **Relatórios → Relatório mensal de serviços**, escolha a empresa e o período. O documento para envio com a nota agrupa as OS e as preventivas concluídas por unidade, unidade móvel ou consultório. Informe na OS e na preventiva os serviços executados e as peças efetivamente trocadas. Use “Nenhuma” quando não houve troca e registre a troca efetiva no campo próprio, separado de solicitações e recomendações.

## Vitrine pública

Em **Acessos**, o ADM/TI define quem pode consultar ou manter a **Vitrine** e quem pode consultar **Métricas da vitrine**. No cadastro do produto, vincule o código do Inventário de Vendas, preencha a ficha e publique. Salvar um rascunho mantém a ficha publicada até a próxima publicação. Arquivar preserva as métricas.

O site consulta uma ficha pública com os campos aprovados e envia contagens agregadas de abertura e WhatsApp. O login abre no Debian, usa cookie de sessão e pede nova autenticação na atualização.
