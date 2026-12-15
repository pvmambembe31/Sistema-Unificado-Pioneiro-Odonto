'use strict';

const catalogConditions=['Novo','Usado','Recondicionado','Não informado'];
const catalogAvailability=['Disponível','Sob consulta','Indisponível'];
let catalogData={categories:[],products:[]};

function catalogPage(){
 if(view==='catalog_metrics'){
  const {start,end}=financeMonth();
  return `<section class="card"><h2>Desempenho da vitrine</h2><p class="muted">Aberturas de ficha e cliques no WhatsApp. Os cliques indicam interesse e podem se repetir.</p>
   <form id="catalog-metrics" class="finance-filter-fields">
    <div><label for="metrics-start">De</label><input id="metrics-start" name="start" type="date" value="${esc(start)}" required></div>
    <div><label for="metrics-end">Até</label><input id="metrics-end" name="end" type="date" value="${esc(end)}" required></div>
    <button class="primary">Aplicar</button>
   </form><div id="catalog-content" aria-live="polite"></div></section>`;
 }
 return `<section class="card"><div class="row"><div><h2>Produtos da vitrine</h2><p class="muted">Prepare a ficha e publique quando estiver pronta para aparecer no site.</p></div>
  ${can('catalog',true)?'<div class="actions"><button id="catalog-new-category">+ Categoria</button><button id="catalog-new-product" class="primary">+ Produto</button></div>':''}</div>
  <div id="catalog-content" aria-live="polite"><p class="muted">Carregando…</p></div></section>`;
}

function inventoryForCatalog(){
 const items=new Map();
 for(const doc of data.sales_inventory||[]){
  for(const item of doc.items||[]){
   const key=item.code?.trim().toLocaleLowerCase('pt-BR');
   if(key&&!items.has(key))items.set(key,item);
  }
 }
 return [...items.values()];
}

function catalogResultTable(result){
 const t=result.rows.reduce((a,row)=>({views:a.views+row.views,whatsapp:a.whatsapp+row.whatsapp}),{views:0,whatsapp:0});
 return `<p class="muted"><strong>${t.views}</strong> aberturas de ficha · <strong>${t.whatsapp}</strong> cliques no WhatsApp</p>`+
  table(['Produto','Código','Categoria','Marca','Aberturas','Cliques no WhatsApp'],result.rows.map(row=>[
   esc(row.name+(row.archived?' · Arquivado':'')),esc(row.code||'—'),esc(row.category||'—'),esc(row.brand||'—'),row.views,row.whatsapp
  ]));
}

async function bindCatalogPage(){
 const panel=$('#catalog-content');
 if(!panel)return;
 try{
  if(view==='catalog_metrics'){
   const form=$('#catalog-metrics');
   let request=0;
   const load=async()=>{
    const sequence=++request;
    panel.setAttribute('aria-busy','true');
    try{
     const result=await api('catalog/metrics?'+new URLSearchParams(new FormData(form)));
     if(sequence===request&&panel.isConnected)panel.innerHTML=catalogResultTable(result);
    }catch(error){
     if(sequence===request&&panel.isConnected)panel.textContent=error.message;
    }finally{if(sequence===request)panel.removeAttribute('aria-busy');}
   };
   form.onsubmit=event=>{event.preventDefault();load();};
   await load();
   return;
  }
  const [categories,products]=await Promise.all([api('catalog/categories'),api('catalog/products')]);
  if(!panel.isConnected)return;
  catalogData={categories:categories.rows,products:products.rows};
  const names=new Map(catalogData.categories.map(category=>[category.id,category.name]));
  const writable=can('catalog',true);
  panel.innerHTML=`<div class="catalog-tools"><label for="catalog-filter">Categoria</label><select id="catalog-filter"><option value="">Todas</option>
    ${catalogData.categories.map(row=>`<option value="${row.id}">${esc(row.name)}</option>`).join('')}</select>
    <label for="catalog-search">Buscar produto</label><input id="catalog-search" type="search">
   </div><div id="catalog-products"></div><h3>Categorias</h3>`+
   table(['Nome','Produtos','Ações'],catalogData.categories.map(row=>[
    esc(row.name),catalogData.products.filter(p=>p.category_id===row.id).length,
    writable?`<button data-catalog-category="${row.id}">Editar</button> <button data-catalog-delete-category="${row.id}">Excluir</button>`:'—'
   ]));
  if(writable){
   $('#catalog-new-category').onclick=()=>catalogCategoryForm();
   $('#catalog-new-product').onclick=()=>catalogProductForm();
   panel.querySelectorAll('[data-catalog-category]').forEach(button=>button.onclick=()=>catalogCategoryForm(catalogData.categories.find(row=>row.id===Number(button.dataset.catalogCategory))));
   panel.querySelectorAll('[data-catalog-delete-category]').forEach(button=>button.onclick=()=>catalogRemove('categories',catalogData.categories.find(row=>row.id===Number(button.dataset.catalogDeleteCategory))));
  }
  const draw=()=>{
   const category=$('#catalog-filter').value,query=$('#catalog-search').value.trim().toLocaleLowerCase('pt-BR');
   const rows=catalogData.products.filter(p=>(!category||String(p.category_id)===category)&&[p.name,p.code,p.brand,p.inventory_code].join(' ').toLocaleLowerCase('pt-BR').includes(query));
   const target=$('#catalog-products');
   target.innerHTML=table(['Produto','Código','Categoria','Código no inventário','Preço público','Publicação','Ações'],rows.map(p=>[
    esc([p.brand,p.name].filter(Boolean).join(' · ')),esc(p.code),esc(names.get(p.category_id)||'—'),esc(p.inventory_code||'—'),
    p.price_cents?money(p.price_cents):'Sob consulta',p.published?(p.pending?'Publicado · rascunho pendente':'Publicado'):'Rascunho',
    `<button data-catalog-product="${esc(p.code)}">${writable?'Editar':'Ver'}</button>${writable?` ${p.published?`<button data-catalog-unpublish="${esc(p.code)}">Retirar do site</button>`:''} <button data-catalog-archive="${esc(p.code)}">Arquivar</button>`:''}`
   ]));
   const find=(key,button)=>rows.find(p=>p.code===button.dataset[key]);
   target.querySelectorAll('[data-catalog-product]').forEach(b=>b.onclick=()=>catalogProductForm(find('catalogProduct',b),!writable));
   target.querySelectorAll('[data-catalog-unpublish]').forEach(b=>b.onclick=guard(async()=>{
    const product=find('catalogUnpublish',b);
    await catalogWrite('products',product,'PUT',{action:'unpublish'});
    toast('Produto retirado do site.');
    bindCatalogPage();
   }));
   target.querySelectorAll('[data-catalog-archive]').forEach(b=>b.onclick=()=>catalogRemove('products',find('catalogArchive',b)));
  };
  $('#catalog-search').oninput=draw;
  $('#catalog-filter').onchange=draw;
  draw();
 }catch(error){
  if(panel.isConnected)panel.textContent=error.message;
 }
}

function catalogWrite(resource,row,method,body,key=crypto.randomUUID()){
 const id=row.code||row.id;
 return api('catalog/'+resource+(id?'/'+encodeURIComponent(id):''),{
  method,body,headers:{'Idempotency-Key':key,...(id?{'If-Match':String(row.version)}:{})}
 });
}

function catalogRemove(resource,row){
 const archive=resource==='products';
 confirmSystemAction(archive?'Arquivar produto':'Excluir categoria',
  archive?'O produto sai do site. As contagens anteriores continuam no relatório.':'A categoria será removida se estiver sem produtos ativos.',
  ()=>catalogWrite(resource,row,'DELETE',{}),bindCatalogPage);
}

function catalogSubmit(form,save){
 let key,previous;
 form.onsubmit=async event=>{
  event.preventDefault();
  const error=form.querySelector('.error');
  const buttons=[...form.querySelectorAll('button')];
  if(buttons.some(button=>button.dataset.saving))return;
  buttons.forEach(button=>{button.disabled=true;button.dataset.saving='1';});
  try{
   const data=await save(event);
   const payload=JSON.stringify(data.body);
   if(previous!==payload)key=crypto.randomUUID();
   previous=payload;
   await catalogWrite(data.resource,data.row,data.row.id||data.row.version?'PUT':'POST',data.body,key);
   $('#modal').close();
   toast(data.body.action==='publish'?'Produto publicado na vitrine.':'Cadastro salvo.');
   bindCatalogPage();
  }catch(err){error.textContent=err.message;}
  finally{buttons.forEach(button=>{button.disabled=false;delete button.dataset.saving;});}
 };
}

function catalogCategoryForm(row={}){
 dialog(row.id?'Editar categoria':'Nova categoria',`<form id="catalog-record"><label for="catalog-category-name">Nome</label>
  <input id="catalog-category-name" name="name" value="${esc(row.name)}" maxlength="90" required><p class="error"></p><div class="actions"><button class="primary">Salvar categoria</button></div></form>`);
 catalogSubmit($('#catalog-record'),async event=>({resource:'categories',row,body:Object.fromEntries(new FormData(event.target))}));
}

async function catalogPhoto(file){
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas'),scale=Math.min(1,850/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.78);
 }finally{bitmap.close();}
}

function catalogProductForm(row={},readonly=false){
 const inventories=inventoryForCatalog();
 const textField=(key,label,extra='')=>`<div><label for="cp-${key}">${label}</label><input id="cp-${key}" name="${key}" value="${esc(row[key])}" ${extra}></div>`;
 const select=(key,label,items,chosen)=>`<div><label for="cp-${key}">${label}</label><select id="cp-${key}" name="${key}" required>${items.map(([value,title])=>`<option value="${esc(value)}" ${String(value)===String(chosen)?'selected':''}>${esc(title)}</option>`).join('')}</select></div>`;
 dialog(row.version?'Ficha da vitrine':'Novo produto na vitrine',`<form id="catalog-record"><fieldset ${readonly?'disabled':''}><div class="form-grid">
  ${textField('code','Código público',row.version?'readonly':'required maxlength="64"')}
  ${textField('name','Nome do produto','required maxlength="130"')}
  ${select('category_id','Categoria',[['','Selecione'],...catalogData.categories.map(c=>[c.id,c.name])],row.category_id)}
  ${textField('inventory_code','Código no Inventário de Vendas','list="catalog-stock-codes" maxlength="110"')}
  <datalist id="catalog-stock-codes">${inventories.map(item=>`<option value="${esc(item.code)}">${esc(item.name)}</option>`).join('')}</datalist>
  ${textField('brand','Marca','maxlength="90"')}${textField('model','Modelo','maxlength="130"')}${textField('line','Linha','maxlength="90"')}
  ${select('condition','Condição',catalogConditions.map(c=>[c,c]),row.condition||'Não informado')}
  ${select('availability','Disponibilidade',catalogAvailability.map(c=>[c,c]),row.availability||'Sob consulta')}
  ${textField('publicPrice','Preço público (R$)',`type="number" step="0.01" min="0.01" placeholder="Sob consulta"`).replace('value=""',`value="${row.price_cents?row.price_cents/100:''}"`)}
  ${textField('warranty','Garantia','maxlength="250"')}${textField('capacity','Capacidade em consultórios (opcional)','type="number" min="1" max="999"')}
  ${textField('reference','Link de referência HTTPS','type="url"')}
  <label class="check"><input type="checkbox" name="authorized" ${row.authorized?'checked':''}> Exibir revenda autorizada desta marca</label>
  <div class="full"><label for="cp-description">Sobre o produto</label><textarea id="cp-description" name="description" maxlength="3000">${esc(row.description)}</textarea></div>
  <div class="full"><label for="cp-condition-detail">Estado, testes e marcas de uso</label><textarea id="cp-condition-detail" name="condition_detail" maxlength="1800">${esc(row.condition_detail)}</textarea></div>
  <div class="full"><label for="cp-specs">Especificações, uma por linha</label><textarea id="cp-specs" name="specs" placeholder="Medida = 1/4 pol.">${esc((row.specs||[]).map(([name,value])=>name+' = '+value).join('\n'))}</textarea></div>
  ${textField('image_url','Endereço HTTPS da foto','type="url"')}
  <div><label for="cp-photo">Ou envie uma foto</label><input id="cp-photo" type="file" accept="image/jpeg,image/png,image/webp">
  ${row.has_photo?`<img class="catalog-thumb" src="/api/catalog/products/${encodeURIComponent(row.code)}/photo" alt="Foto atual"><label class="check"><input id="cp-remove-photo" type="checkbox"> Remover foto enviada</label>`:''}</div>
 </div></fieldset><p class="error"></p>${readonly?'':`<div class="actions"><button value="draft">Salvar rascunho</button><button value="publish" class="primary">Publicar na vitrine</button></div>`}</form>`);
 if(readonly)return;
 if(inventories.length)$('#cp-inventory_code').onchange=()=>{
  const selected=inventories.find(item=>item.code.toLocaleLowerCase('pt-BR')===$('#cp-inventory_code').value.trim().toLocaleLowerCase('pt-BR'));
  if(!selected)return;
  for(const [key,value] of Object.entries({name:selected.name,brand:selected.brand,code:selected.code})){
   const input=$('#cp-'+key);
   if(!input.value&&value)input.value=value;
  }
 };
 catalogSubmit($('#catalog-record'),async event=>{
  const fields=Object.fromEntries(new FormData(event.target));
  const specs=fields.specs.split('\n').filter(line=>line.trim()).map(line=>{
   const equals=line.indexOf('=');
   if(equals<1)throw Error('Use o formato “Nome = valor” em cada especificação.');
   return [line.slice(0,equals).trim(),line.slice(equals+1).trim()];
  });
  const file=$('#cp-photo').files[0];
  const photo=file?await catalogPhoto(file):$('#cp-remove-photo')?.checked?null:undefined;
  const {publicPrice,...body}=fields;
  return {resource:'products',row:{...row,code:row.version?row.code:undefined},body:{
   ...body,specs,category_id:Number(fields.category_id),capacity:fields.capacity?Number(fields.capacity):null,
   price_cents:publicPrice?Math.round(Number(publicPrice)*100):null,authorized:fields.authorized==='on',
   action:event.submitter?.value||'draft',...(photo!==undefined?{photo}:{})
  }};
 });
}
