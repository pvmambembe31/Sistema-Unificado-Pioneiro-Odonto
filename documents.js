/* Documentos Pioneiro: páginas A4 reais, paginação pelo tamanho renderizado. */
(()=>{
 'use strict';
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const css=`
 @page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#edf0f4;color:#172e42;font-family:Arial,"Segoe UI",sans-serif}.paper-stack{padding:20px;display:grid;justify-content:center;gap:20px;width:max-content;min-width:100%;zoom:var(--preview-scale,1)}.doc-page{background:white;width:210mm;height:297mm;padding:11mm 13mm 9mm;display:flex;flex-direction:column;box-shadow:0 3px 22px #102d4920;overflow:hidden;position:relative}.doc-header{display:flex;justify-content:space-between;align-items:center;gap:7mm;border-bottom:1.1mm solid #801537;padding-bottom:3mm;flex:none}.doc-header img{width:29mm;height:29mm;object-fit:contain}.doc-company{text-align:right;font-size:7.4pt;line-height:1.65;color:#5d6875}.doc-company strong{font-size:15pt;color:#102d49;display:block;letter-spacing:-.5pt;margin-bottom:1mm}.doc-title{display:flex;align-items:center;justify-content:space-between;gap:5mm;margin:5mm 0 3.5mm;flex:none}.doc-title h1{font-size:13pt;text-transform:uppercase;letter-spacing:.45pt;line-height:1.35;color:#801537;margin:0}.doc-title>div{text-align:right;white-space:nowrap}.doc-title b{font-size:10pt;color:#102d49}.doc-title small{display:block;font-size:7pt;color:#7c8794;margin-top:1.5mm}.doc-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2.7mm 4mm;background:#f5f7fa;border:1px solid #e3e8ee;border-left:1mm solid #102d49;padding:3mm 3.5mm;margin-bottom:4mm;flex:none}.doc-meta .wide{grid-column:span 2}.doc-meta .full{grid-column:1/-1}.doc-meta label{display:block;color:#7b8794;text-transform:uppercase;letter-spacing:.3pt;font-size:6.3pt;margin-bottom:1mm}.doc-meta span{font-size:8pt;line-height:1.35;font-weight:600;overflow-wrap:anywhere;white-space:pre-wrap;display:block}.doc-content{flex:1;min-height:0;overflow:hidden}.doc-section{margin:0 0 3mm;padding:0}.doc-section h2{font-size:8.5pt;color:#102d49;letter-spacing:.25pt;margin:0 0 1.5mm;padding:1.5mm 2.3mm;background:#eef2f7;border-left:.7mm solid #801537}.doc-section p{font-size:8.4pt;line-height:1.48;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:.5mm 2.3mm 1mm;min-height:4mm}.doc-table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:7.5pt;line-height:1.35;margin-bottom:2mm}.doc-table th{background:#102d49;color:white;padding:2.2mm 1.5mm;text-align:left;font-size:6.8pt;font-weight:600;overflow-wrap:anywhere}.doc-table td{vertical-align:top;padding:2.1mm 1.5mm;border:1px solid #e0e5ec;white-space:pre-wrap;overflow-wrap:anywhere}.doc-table tbody tr:nth-child(even){background:#f8f9fb}.doc-table img{display:block;width:14mm;height:13mm;object-fit:contain;margin:auto}.doc-table.dense td{padding:1.2mm 1.5mm}.doc-table .numeric{text-align:right}.doc-table.compact{font-size:6.7pt}.doc-table.compact th{font-size:6pt;padding:1.9mm 1.1mm}.doc-table.compact td{padding:1.9mm 1.1mm}.doc-total{display:flex;justify-content:flex-end;gap:7mm;font-size:9pt;padding:2.6mm 3mm;background:#f6edf1;color:#801537;margin:2mm 0 3mm}.doc-total strong{font-size:10pt}.doc-footer{flex:none;padding-top:4mm}.doc-signatures{display:grid;grid-template-columns:1fr 1fr;gap:12mm;margin:6mm 3mm 4mm}.doc-signature{border-top:.25mm solid #9aa7b5;padding-top:2mm;text-align:center;min-height:12mm}.doc-signature strong{display:block;font-size:7.5pt;font-weight:500}.doc-signature span{display:block;font-size:6.4pt;color:#84909e;margin-top:1mm}.doc-bottom{border-top:.25mm solid #e0e5eb;padding-top:2mm;display:flex;justify-content:space-between;gap:5mm;color:#8a96a3;font-size:6.2pt;line-height:1.4}.doc-page-count{white-space:nowrap}.doc-section,.doc-table tr,.doc-signatures{break-inside:avoid}thead{display:table-header-group}@media print{html,body{background:white}.paper-stack{padding:0;display:block;zoom:1!important;min-width:0;width:auto}.doc-page{margin:0;box-shadow:none;break-after:page;page-break-after:always;print-color-adjust:exact;-webkit-print-color-adjust:exact}.doc-page:last-child{break-after:auto;page-break-after:auto}}
 `;
 let logoPromise;
 async function logo(){
  if(!logoPromise)logoPromise=fetch('logo-oficial.jpg',{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error('Não foi possível carregar a logo do documento.');return r.blob();}).then(b=>new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=reject;f.readAsDataURL(b);}));
  return logoPromise;
 }
 function field(label,value,span=''){return `<div class="${span}"><label>${escape(label)}</label><span>${escape(value||'—')}</span></div>`;}
 function createPage(spec,image){
  const page=document.createElement('section');page.className='doc-page';
  const metadata=spec.meta.map(x=>field(...x)).join('');
  page.innerHTML=`<header class="doc-header"><img src="${image}" alt="Logo Pioneiro Médico & Odonto"><div class="doc-company"><strong>Pioneiro Médico & Odonto</strong><div>CNPJ: 61.193.795/0001-96</div><div>pioneirodonto2020@gmail.com</div><div>Rua Constança Barbosa, 152 · Sala 207</div><div>Méier · Rio de Janeiro / RJ</div></div></header><div class="doc-title"><h1>${escape(spec.title)}</h1><div><b>${escape(spec.number)}</b><small>${escape(spec.date)}</small></div></div><div class="doc-meta">${metadata}</div><main class="doc-content"></main><footer class="doc-footer"><div class="doc-signatures">${(spec.signatures||['Técnico responsável','Responsável pelo cliente']).map(s=>`<div class="doc-signature"><strong>${escape(s)}</strong><span>Nome e assinatura</span></div>`).join('')}</div><div class="doc-bottom"><span>Pioneiro Médico & Odonto · ${escape(spec.footer||'Documento de controle e acompanhamento técnico')}</span><span class="doc-page-count"></span></div></footer>`;
  return page;
 }
 function section(title,text){const e=document.createElement('section');e.className='doc-section';e.innerHTML=`<h2>${escape(title)}</h2><p></p>`;e.querySelector('p').textContent=text||'—';return e;}
 function makeTable(spec){const table=document.createElement('table');table.className='doc-table'+(spec.compact?' compact':'')+(spec.dense?' dense':'');table.innerHTML=`${spec.widths?'<colgroup>'+spec.widths.map(w=>`<col style="width:${w}%">`).join('')+'</colgroup>':''}<thead><tr>${spec.columns.map(c=>`<th>${escape(c)}</th>`).join('')}</tr></thead><tbody></tbody>`;return table;}
 function makeRow(values){const tr=document.createElement('tr');for(const value of values){const td=document.createElement('td');if(value&&typeof value==='object'&&value.photo){const img=document.createElement('img');img.src=value.photo;img.alt='Foto do item';td.append(img);}else td.textContent=value??'—';tr.append(td);}return tr;}
 async function build(spec){
  spec={...spec,meta:spec.meta.map(x=>[...x]),blocks:[...spec.blocks],signatures:[...(spec.signatures||['Técnico responsável','Responsável pelo cliente'])]};
  const expanded=[];
  for(const entry of spec.meta)if(String(entry[1]||'').length>180){expanded.push({type:'text',title:entry[0]+' · informação completa',text:String(entry[1])});entry[1]=String(entry[1]).slice(0,160)+'… (informação completa no corpo)';}
  spec.signatures=spec.signatures.map((s,i)=>{if(String(s).length<=100)return s;expanded.push({type:'text',title:'Identificação da assinatura '+(i+1),text:s});return 'Responsável (identificação no corpo)';});
  spec.blocks=[...expanded,...spec.blocks];
  const image=await logo(),frame=document.createElement('iframe');frame.className='document-layout-frame';frame.setAttribute('aria-hidden','true');frame.style.cssText='position:fixed;left:-10000px;top:0;width:850px;height:1200px;border:0;visibility:hidden';document.body.append(frame);
  const doc=frame.contentDocument;doc.open();doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>'+css+'</style></head><body><div class="paper-stack"></div></body></html>');doc.close();await doc.fonts.ready;
  const stack=doc.querySelector('.paper-stack');let page,content;
  function newPage(){page=createPage(spec,image);stack.append(doc.adoptNode(page));content=page.querySelector('.doc-content');return page;}
  function fits(){return content.scrollHeight<=content.clientHeight+1;}
  function hasContent(){return content.children.length>0;}
  newPage();
  for(const block of spec.blocks){
   if(block.type==='text'){
    let text=String(block.text||'—'),continued=false;
    while(text.length){
     const label=block.title+(continued?' · continuação':'');let e=section(label,text);content.append(doc.adoptNode(e));
     if(fits())break;e.remove();
     if(hasContent()){newPage();continue;}
     const chars=Array.from(text);let lo=1,hi=chars.length,best=0;
     while(lo<=hi){const mid=Math.floor((lo+hi)/2),trial=section(label,chars.slice(0,mid).join(''));content.append(doc.adoptNode(trial));const ok=fits();trial.remove();if(ok){best=mid;lo=mid+1;}else hi=mid-1;}
     if(!best){frame.remove();throw Error('O documento tem um cabeçalho maior que a área imprimível.');}
     let cut=best;if(cut<chars.length){const recent=chars.slice(Math.max(0,cut-60),cut).lastIndexOf(' ');if(recent>=0)cut=Math.max(0,cut-60)+recent+1;}
     e=section(label,chars.slice(0,cut).join(''));content.append(doc.adoptNode(e));text=chars.slice(cut).join('');continued=true;if(text)newPage();
    }
   }else if(block.type==='table'){
    let table,tbody;
    const startTable=()=>{const head=doc.createElement('h2');head.className='doc-table-title';head.style.cssText='font-size:8.5pt;margin:0 0 2mm;color:#102d49';head.textContent=block.title;content.append(head);table=makeTable(block);content.append(doc.adoptNode(table));tbody=table.querySelector('tbody');return head;};
    let heading=startTable();
    for(const original of block.rows.length?block.rows:[block.columns.map((_,i)=>i===0?'Nenhum item registrado.':'—')]){
     let row=makeRow(original);tbody.append(doc.adoptNode(row));
     if(fits())continue;row.remove();
     if(!tbody.children.length){table.remove();heading.remove();}
     if(hasContent()){newPage();heading=startTable();row=makeRow(original);tbody.append(doc.adoptNode(row));if(fits())continue;row.remove();}
     else if(!table.isConnected)heading=startTable();
     // Uma célula longa é repartida em linhas de continuação sem descartar texto.
     let pending=original.map(v=>v&&typeof v==='object'?v:Array.from(String(v??'—'))),first=true;
     while(pending.some(v=>Array.isArray(v)?v.length:!!v)){
      const max=Math.max(1,...pending.filter(Array.isArray).map(v=>v.length));let lo=1,hi=max,best=0;
      while(lo<=hi){const mid=Math.floor((lo+hi)/2),values=pending.map(v=>Array.isArray(v)?v.slice(0,mid).join(''):v),trial=makeRow(values);tbody.append(doc.adoptNode(trial));const ok=fits();trial.remove();if(ok){best=mid;lo=mid+1;}else hi=mid-1;}
      if(!best){if(!tbody.children.length&&content.children.length<=2){frame.remove();throw Error('Não foi possível ajustar o cabeçalho deste documento à folha A4. Revise os campos de identificação.');}if(!tbody.children.length){table.remove();heading.remove();}newPage();heading=startTable();continue;}
      const values=pending.map(v=>Array.isArray(v)?v.slice(0,best).join(''):v);tbody.append(doc.adoptNode(makeRow(values)));pending=pending.map(v=>Array.isArray(v)?v.slice(best):null);first=false;
      if(pending.some(v=>Array.isArray(v)?v.length:!!v)){newPage();heading=startTable();}
     }
    }
   }else if(block.type==='total'){
    const div=doc.createElement('div');div.className='doc-total';div.innerHTML=`<span>${escape(block.label)}</span><strong>${escape(block.value)}</strong>`;content.append(div);if(!fits()){div.remove();newPage();content.append(div);}
   }
  }
  const pages=[...stack.children];pages.forEach((p,i)=>p.querySelector('.doc-page-count').textContent=`Página ${i+1} de ${pages.length}`);
  for(const img of stack.querySelectorAll('img')){if(!img.complete)await new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;});}
  const html='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>'+escape(spec.number+' - '+spec.title)+'</title><style>'+css+'</style></head><body>'+stack.outerHTML+'</body></html>';
  frame.remove();return {html,pages:pages.length};
 }
 async function open(spec){
  const result=await build(spec);window.PioneiroDocuments.latestHTML=result.html;
  const modal=document.querySelector('#modal');modal.innerHTML=`<div class="document-toolbar"><div><strong>${escape(spec.title)}</strong><span>${escape(spec.number)} · ${result.pages} página${result.pages===1?'':'s'} A4</span></div><div><button id="document-print" class="primary">Gerar PDF / imprimir</button><button id="document-close" aria-label="Fechar documento">Fechar</button></div></div><div class="document-preview"><iframe title="Prévia A4 do documento" id="document-preview-frame"></iframe></div>`;modal.classList.add('document-modal');
  const preview=modal.querySelector('iframe');preview.onload=()=>{const width=preview.clientWidth,scale=Math.min(1,(width-12)/834);preview.contentDocument.documentElement.style.setProperty('--preview-scale',String(scale));};preview.srcdoc=result.html;modal.showModal();
  modal.querySelector('#document-close').onclick=()=>modal.close();
  modal.querySelector('#document-print').onclick=async()=>{await preview.contentDocument.fonts.ready;preview.contentWindow.focus();preview.contentWindow.print();};
  modal.addEventListener('close',()=>modal.classList.remove('document-modal'),{once:true});
 }
 window.PioneiroDocuments={build,open,css,latestHTML:null};
})();
