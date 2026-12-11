// No GitHub Pages, a interface usa o servidor Debian. No Debian, usa a mesma origem.
window.HUB_API = location.hostname.endsWith('.github.io')
  ? 'https://debian.tail4baef6.ts.net:8443'
  : '';
