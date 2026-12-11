# Pioneiro Odonto HUB

Nova central de operações com clientes, inventário por unidade/sala, ordens de serviço, estoque, financeiro, documentos, funcionários e permissões.

**Endereco principal do HUB (GitHub Pages):** https://pvmambembe31.github.io/Sistema-Unificado-Pioneiro-Odonto/

**Servidor Debian (API, banco e anexos):** https://debian.tail4baef6.ts.net:8443/

O GitHub guarda o código e pode servir a interface. O login, o banco de dados e os anexos são processados e armazenados no Debian. A interface do Pages se conecta ao mesmo servidor Debian.

A pagina inicial do Pages carrega diretamente o novo HUB, com seus arquivos na raiz. O formulario antigo foi preservado em [legacy-index.html](legacy-index.html), com seus arquivos originais em `css/`, `js/` e `assets/`.

O código atual fica em `hub/` e `server/`. Veja [IMPLEMENTACAO.md](IMPLEMENTACAO.md) para os detalhes técnicos. Não coloque senhas, chaves ou os arquivos de acesso inicial neste repositório.
