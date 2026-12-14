const themeKey='pioneiro-theme';
const deviceTheme=matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){
 const dark=(localStorage.getItem(themeKey)||(deviceTheme.matches?'dark':'light'))==='dark';
 document.documentElement.dataset.theme=dark?'dark':'light';
 const button=$('#theme-toggle');
 if(button){
  button.textContent=dark?'Modo claro':'Modo escuro';
  button.setAttribute('aria-pressed',String(dark));
 }
}
function bindTheme(){
 applyTheme();
 const button=$('#theme-toggle');
 if(button)button.onclick=()=>{
  localStorage.setItem(themeKey,document.documentElement.dataset.theme==='dark'?'light':'dark');
  applyTheme();
 };
}
deviceTheme.addEventListener('change',applyTheme);
document.documentElement.dataset.theme=localStorage.getItem(themeKey)||(deviceTheme.matches?'dark':'light');

function confirmSystemAction(title,description,action,onDone,confirmation=''){
 dialog(title,`<form id="system-confirm"><p>${description}</p>
 ${confirmation?`<label for="system-confirm-text">Digite ${esc(confirmation)} para confirmar</label><input id="system-confirm-text" required autocomplete="off">`:''}
 <p class="error" role="alert"></p><div class="actions"><button type="button" id="system-cancel">Cancelar</button>
 <button type="submit" class="primary">Confirmar</button></div></form>`);
 const form=$('#system-confirm'),modal=$('#modal'),cancel=$('#system-cancel'),close=$('#close-modal');
 cancel.onclick=()=>modal.close();
 const stop=event=>event.preventDefault();
 form.onsubmit=async event=>{
  event.preventDefault();
  const button=event.submitter,error=form.querySelector('.error');
  if(button.disabled)return;
  if(confirmation&&form.querySelector('input').value!==confirmation){error.textContent='Confirmação incorreta.';return;}
  button.disabled=cancel.disabled=close.disabled=true;
  modal.addEventListener('cancel',stop);
  try{
   await action();
   modal.close();
   toast('Alteração salva.');
   if(onDone)await onDone();
  }catch(err){
   if(modal.open)error.textContent=err.message;
   else toast(err.message);
  }finally{
   button.disabled=cancel.disabled=close.disabled=false;
   modal.removeEventListener('cancel',stop);
  }
 };
}

function systemPage(){
 return `<section class="card system-card"><h2>Numeração das ordens de serviço</h2>
 <p id="order-counter-status" class="muted">Consultando numeração…</p>
 <button id="reset-order-counter" class="danger-text" disabled>Reiniciar numeração das OS</button></section>
 <section class="card system-card"><h2>Backup geral</h2>
 <p class="muted">Inclui banco de dados, anexos e arquivos da aplicação. O Debian guarda os 3 backups completos mais recentes. Baixe uma cópia para guardar fora do servidor.</p>
 <button id="create-backup" class="primary">Gerar backup agora</button>
 <p id="backup-status" role="status"></p><div id="backup-list"></div></section>`;
}

async function loadBackupList(){
 const panel=$('#backup-list');
 const rows=await api('backups');
 if(!panel?.isConnected)return;
 panel.innerHTML=table(['Arquivo','Data','Tamanho','Ação'],rows.map(row=>[
  esc(row.name),esc(new Date(row.created).toLocaleString('pt-BR')),
  (row.size/1024/1024).toLocaleString('pt-BR',{maximumFractionDigits:2})+' MB',
  `<div class="row-actions"><button type="button" data-backup="${esc(row.name)}">Baixar backup</button>
  <button type="button" class="danger-text" data-delete-backup="${esc(row.name)}">Excluir backup</button></div>`
 ]));
 panel.querySelectorAll('[data-backup]').forEach(button=>button.onclick=guard(async()=>{
  button.disabled=true;
  try{
   const name=button.dataset.backup;
   const file=await api('backups/'+encodeURIComponent(name),{binary:true});
   const url=URL.createObjectURL(file),link=document.createElement('a');
   link.href=url;link.download=name;link.click();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }finally{button.disabled=false;}
 }));
 panel.querySelectorAll('[data-delete-backup]').forEach(button=>button.onclick=()=>{
  const name=button.dataset.deleteBackup;
  confirmSystemAction('Excluir backup',`O arquivo <strong>${esc(name)}</strong> será apagado definitivamente do Debian. Esta ação afeta somente a cópia de backup.`,async()=>{
   await api('backups/'+encodeURIComponent(name),{method:'DELETE',body:{confirm:true}});
   const status=$('#backup-status');
   if(status)status.textContent='Backup excluído do Debian.';
  },loadBackupList);
 });

}

function bindSystemPage(){
 const status=$('#order-counter-status'),reset=$('#reset-order-counter');
 guard(async()=>{
  const counter=await api('order-counter');
  if(!status.isConnected)return;
  status.textContent='Série '+counter.series+' · Próximo número: '+String(counter.next).padStart(6,'0');
  reset.disabled=false;
 })();
 reset.onclick=()=>{
  const key=crypto.randomUUID();
  confirmSystemAction('Reiniciar numeração das OS','A próxima ordem será 000001 em uma nova série. As ordens já emitidas conservarão seus números.',
   ()=>api('order-counter',{method:'POST',body:{confirm:'REINICIAR'},headers:{'Idempotency-Key':key}}),bindSystemPage,'REINICIAR');
 };
 const create=$('#create-backup'),message=$('#backup-status');
 create.onclick=guard(async()=>{
  create.disabled=true;message.textContent='Gerando backup no Debian…';
  try{
   await api('backups',{method:'POST'});
   message.textContent='Backup pronto para baixar.';
   await loadBackupList();
  }catch(error){message.textContent=error.message;}
  finally{create.disabled=false;}
 });
 guard(loadBackupList)();
}
