'use strict';
localStorage.removeItem('pioneiro_token');
sessionStorage.removeItem('pioneiro_token');
const entry=document.getElementById('abrir-hub');
if(entry)location.replace(entry.href);
