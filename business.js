/* Fluxos de documentos, exclusão e impressão da Pioneiro. */
const BUSINESS={
 contracts:{
  title:'Resumo de contrato',prefix:'CT',
  fields:[['client_id','Empresa','clients',true],['name','Título do contrato','text',true],['reference','Nº de contrato ou licitação'],['date','Início da vigência','date',true],['end_date','Fim da vigência','date',true],['amount_cents','Valor total do contrato (R$)','money',true],['installment_cents','Parcela prevista (R$)','money'],['billing_notes','Condições de faturamento','textarea']],
  columns:[['category','Categoria',['Manutenção corretiva','Manutenção preventiva','Atendimento presencial','Peça','Equipamento','Outro']],['name','Serviço, peça ou equipamento','text'],['coverage','Cobertura',['Incluído','À parte']],['details','Frequência, modelo, escopo ou limites','textarea'],['price_cents','Valor unitário à parte (R$)','money']]
 },
 purchase_orders:{title:'Pedido de compras',prefix:'PC',fields:[['client_id','Cliente','clients',true],['date','Data','date',true],['responsible','Solicitante'],['equipment_name','Equipamento relacionado'],['unit','Unidade'],['room','Consultório / sala'],['supplier','Fornecedor'],['status','Situação',['Solicitado','Aprovado','Recebido','Cancelado']],['notes','Observações','textarea']],columns:[['name','Produto / material','text'],['quantity','Quantidade','number'],['photo','Imagem','photo']]},
 preventive:{title:'Manutenção preventiva',prefix:'MP',fields:[['client_id','Cliente','clients',true],['date','Data da manutenção','date',true],['technician','Técnico responsável','text',true],['unit','Unidade ou unidade móvel'],['room','Consultório / sala'],['status','Situação',['Planejada','Em andamento','Concluída']],['notes','Observações e recomendações','textarea']],columns:[['name','Equipamento','text'],['issue','Problemas encontrados','textarea'],['requests','Trocas / reparos solicitados','textarea'],['services','Serviços realizados','textarea'],['parts_replaced','Peças efetivamente trocadas','textarea'],['photo','Foto','photo']]},
 withdrawals:{title:'Retirada de peças e equipamentos',prefix:'RP',fields:[['client_id','Cliente','clients',true],['date','Data da retirada','date',true],['technician','Técnico responsável','text',true],['unit','Unidade de origem'],['room','Consultório / sala'],['return_date','Previsão de retorno','date'],['urgency','Prioridade',['Normal','Urgente']],['status','Situação',['Retirado','Devolvido','Cancelado']],['notes','Observações adicionais','textarea']],columns:[['name','Equipamento / peça','text'],['brand','Marca','text'],['serial','Número de série','text'],['quantity','Qtd.','number'],['issue','Problema relatado','textarea'],['accessories','Acessórios retirados','textarea'],['photo','Foto','photo']]},
 sales_inventory:{title:'Inventário de vendas',prefix:'IV',fields:[['date','Data do inventário','date',true],['responsible','Responsável','text',true],['department','Departamento / localização'],['client_id','Cliente relacionado (opcional)','clients'],['notes','Observações','textarea']],columns:[['photo','Foto','photo'],['name','Produto','text'],['brand','Marca','text'],['code','Código','text'],['quantity','Qtd.','number'],['cost_cents','Custo (R$)','money'],['market_cents','Mercado (R$)','money'],['resale_cents','Revenda (R$)','money'],['warranty','Garantia (meses)','number'],['status','Situação','text'],['supplier','Fornecedor','text']]}
};
function businessNumber(kind,r){return BUSINESS[kind].prefix+'-'+String(r.id||0).padStart(6,'0');}
function deleteButton(kind,r){return isTI()&&can(kind==='documents'?'documents':kind,true)?`<button class="danger-text" data-delete-kind="${kind}" data-delete-id="${r.id}" aria-label="Excluir ${esc(labels[kind]||'documento')} ${r.id}">Excluir</button>`:'';}
function businessList(kind,rows){const spec=BUSINESS[kind];return table(['Documento','Cliente / localização','Data','Responsável','Itens','Situação','Ações'],rows.map(r=>[`<strong>${businessNumber(kind,r)}</strong>`,esc(data.clients?.find(c=>c.id===Number(r.client_id))?.name||r.department||'Estoque da empresa'),humanDate(r.date),esc(r.technician||r.responsible||'—'),(r.items||[]).length,`<span class="badge">${esc(r.status||'Registrado')}</span>`,`<button data-business-print="${kind}" data-id="${r.id}">Gerar PDF</button> ${can(kind,true)?`<button data-business-edit="${kind}" data-id="${r.id}">Editar</button> ${deleteButton(kind,r)}`:''}`]));}
function fixBusinessPermissions(p){for(const kind of ['purchase_orders','preventive','withdrawals'])if(p[kind])p.clients||=['read'];if(p.sales_inventory){p.finance||=['read'];if(p.sales_inventory.includes('write')&&!p.finance.includes('write'))p.finance.push('write');}}
function fieldsHTML(fields,record){return fields.filter(([key,,type])=>type!=='clients'||can('clients')).map(([key,title,type='text',required])=>{const value=record[key]??'',attrs=`id="business-${key}" name="${key}" ${required?'required':''}`;let input;
 if(type==='clients')input=`<div class="client-picker"><select ${attrs}><option value="">Selecione o cliente</option>${(data.clients||[]).map(c=>`<option value="${c.id}" ${String(c.id)===String(value)?'selected':''}>${esc(c.name)}</option>`).join('')}</select>${can('clients',true)?'<button type="button" id="business-new-client">Cadastrar novo</button>':''}</div>`;
 else if(Array.isArray(type))input=`<select ${attrs}>${type.map(v=>`<option ${v===value?'selected':''}>${esc(v)}</option>`).join('')}</select>`;
 else if(type==='textarea')input=`<textarea ${attrs} data-proofread lang="pt-BR" spellcheck="true">${esc(value)}</textarea>`;
 else if(type==='money')input=`<input ${attrs} type="number" min="0.01" step="0.01" value="${value===''?'':esc(Number(value)/100)}">`;
 else input=`<input spellcheck="false" autocorrect="off" ${attrs} type="${type}" value="${esc(value)}">`;
 return `<div class="${type==='textarea'?'full':''}"><label for="business-${key}">${title}${required?' *':''}</label>${input}</div>`;}).join('');}
async function photoData(file){if(!file.type.startsWith('image/'))throw Error('Selecione uma imagem.');if(file.size>12*1024*1024)throw Error('A foto precisa ter até 12 MB.');const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),ratio=Math.min(1,200/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas.toDataURL('image/jpeg',.72);}
function businessEditorCell(item,index,[key,title,type]){
 const row=`data-row="${index}" data-field="${key}" aria-label="${title} do item ${index+1}"`;
 if(Array.isArray(type))return `<select ${row} required><option value="">Selecione</option>${type.map(v=>`<option ${v===item[key]?'selected':''}>${v}</option>`).join('')}</select>`;
 if(type==='photo')return `<label class="item-photo" aria-label="${title} do item ${index+1}">${item.photo?`<img src="${esc(item.photo)}" alt="Foto do item">`:'Adicionar foto'}<input type="file" accept="image/jpeg,image/png,image/webp" data-item-photo="${index}" hidden></label>${item.photo?`<button type="button" class="text-button" data-remove-photo="${index}">Remover foto</button>`:''}`;
 if(type==='textarea')return `<textarea data-proofread lang="pt-BR" spellcheck="true" ${row} rows="2">${esc(item[key]||'')}</textarea>`;
 const numeric=['money','number'].includes(type);
 const value=type==='money'&&item[key]!=null&&item[key]!==''?Number(item[key])/100:item[key]??'';
 const range=type==='money'?`step="0.01" min="${key==='price_cents'?'0.01':'0'}"`:type==='number'?`step="1" min="${key==='quantity'?1:0}"`:'';
 return `<input spellcheck="false" autocorrect="off" ${row} data-money="${type==='money'}" type="${numeric?'number':'text'}" ${range} value="${esc(value)}" ${key==='name'?'required':''}>`;
}
function openBusinessForm(kind,existing={}){
 const spec=BUSINESS[kind],r={date:today(),client_id:view==='client'?clientId:'',responsible:user.name,technician:user.name,...existing};
 const contract=kind==='contracts';
 const blankItem=contract?{name:'',category:'',coverage:'Incluído'}:{name:'',quantity:1,cost_cents:0,market_cents:0,resale_cents:0,warranty:0,status:'Disponível'};
 let items=structuredClone(existing.items?.length?existing.items:[blankItem]);
 dialog(contract?(r.id?'Editar contrato':'Novo contrato'):(r.id?'Editar: ':'Novo documento: ')+spec.title,`<form id="business-form"><div class="form-grid">${fieldsHTML(spec.fields,r)}</div><div class="items-section"><div class="row"><div><h3>${contract?'Cobertura e itens à parte':'Itens do documento'}</h3><p class="muted">${contract?'Indique o que o valor total cobre. Para equipamento, informe o tipo e detalhe modelo, quantidade ou condições quando aplicável.':'Inclua os itens e os detalhes que vão aparecer no PDF.'}</p></div><div class="actions"><button type="button" id="business-add-item">+ Adicionar item</button>${['preventive','withdrawals'].includes(kind)?'<button type="button" id="business-from-inventory">Selecionar do inventário</button>':''}</div></div><div class="table-wrap business-editor"><table><thead><tr>${spec.columns.map(([,title])=>`<th>${title}</th>`).join('')}<th></th></tr></thead><tbody id="business-items"></tbody></table></div></div><p class="error" id="business-error"></p><div class="actions"><button type="submit" name="action" value="save">${contract?'Salvar contrato':'Salvar documento'}</button><button type="submit" name="action" value="print" class="primary">Salvar e gerar PDF</button></div></form>`);
 $('#modal').classList.add('business-modal');
 function draft(){const values=Object.fromEntries(new FormData($('#business-form')));delete values.action;for(const [key,,type] of spec.fields)if(type==='money'&&values[key]!=='')values[key]=Math.round(Number(values[key])*100);return {...r,...values,items:structuredClone(items)};}
 function draw(){
  $('#business-items').innerHTML=items.map((item,index)=>`<tr>${spec.columns.map(column=>`<td>${businessEditorCell(item,index,column)}</td>`).join('')}<td><button type="button" class="danger-text" data-remove-item="${index}" aria-label="Remover item ${index+1}">Remover</button></td></tr>`).join('');
  document.querySelectorAll('[data-row][data-field]').forEach(el=>{
   const item=items[Number(el.dataset.row)],field=el.dataset.field;
   function priceAvailability(){
    const price=el.closest('tr').querySelector('[data-field="price_cents"]');
    price.disabled=item.coverage!=='À parte';
    if(price.disabled)price.value=item.price_cents='';
   }
   if(field==='coverage')priceAvailability();
   el.oninput=()=>{
    item[field]=el.dataset.money==='true'?(el.value===''&&field==='price_cents'?'':Math.round(Number(el.value)*100)):el.type==='number'?Number(el.value):el.value;
    if(field==='coverage')priceAvailability();
   };
  });
  document.querySelectorAll('[data-remove-item]').forEach(b=>b.onclick=()=>{items.splice(Number(b.dataset.removeItem),1);draw();});
  document.querySelectorAll('[data-item-photo]').forEach(el=>el.onchange=guard(async()=>{if(el.files[0]){items[Number(el.dataset.itemPhoto)].photo=await photoData(el.files[0]);draw();}}));
  document.querySelectorAll('[data-remove-photo]').forEach(b=>b.onclick=()=>{delete items[Number(b.dataset.removePhoto)].photo;draw();});
 }
 draw();$('#business-add-item').onclick=()=>{const limit=contract?50:100;if(items.length>=limit){toast('Use até '+limit+' itens por documento.');return;}items.push({...blankItem});draw();};
 if($('#business-new-client'))$('#business-new-client').onclick=()=>{const pending=draft();$('#modal').close();form('clients',{}, {onSaved:saved=>openBusinessForm(kind,{...pending,client_id:saved.id})});};
 if($('#business-from-inventory'))$('#business-from-inventory').onclick=()=>{
  const cid=Number($('#business-client_id')?.value),equipment=(data.equipment||[]).filter(e=>e.client_id===cid);if(!cid){toast('Selecione o cliente primeiro.');return;}if(!equipment.length){toast('Esse cliente ainda não tem equipamentos cadastrados. Você pode preencher o item manualmente.');return;}
  const pending=draft();$('#modal').close();dialog('Selecionar equipamento',`<form id="choose-equipment"><label for="equipment-choice">Inventário do cliente</label><select id="equipment-choice">${equipment.map(e=>`<option value="${e.id}">${esc(e.name)} · ${esc(e.brand)} · ${esc(e.serial)} · ${esc(e.room)}</option>`).join('')}</select><div class="actions"><button class="primary">Adicionar ao documento</button></div></form>`);$('#choose-equipment').onsubmit=e=>{e.preventDefault();const eq=equipment.find(x=>x.id===Number($('#equipment-choice').value)),next=pending.items.filter(x=>x.name);next.push({name:eq.name,brand:eq.brand,model:eq.model||'',serial:eq.serial,quantity:1});$('#modal').close();openBusinessForm(kind,{...pending,items:next});};
 };
 let requestKey=crypto.randomUUID(),last='';
 const businessForm=$('#business-form');
 let saving=false;
 businessForm.onsubmit=async event=>{
  event.preventDefault();
  if(saving)return;
  const btn=event.submitter;
  const error=businessForm.querySelector('#business-error');
  if(!items.length){error.textContent='Adicione pelo menos um item.';return;}
  saving=btn.disabled=true;
  error.textContent='';
  try{
   await reviewFormText(businessForm);
   const values=draft(),body=Object.fromEntries(spec.fields.map(([key])=>[key,values[key]??'']));
   body.items=items;
   const serialized=JSON.stringify(body);
   if(last&&last!==serialized)requestKey=crypto.randomUUID();
   last=serialized;
   const saved=await api(kind+(r.id?'/'+r.id:''),{method:r.id?'PUT':'POST',body,
    headers:{'Idempotency-Key':requestKey,...(r.id?{'If-Match':String(r.version)}:{})}});
   $('#modal').close();
   await refresh();
   toast('Documento salvo.');
   if(btn.value==='print')await showBusinessDocument(kind,saved);
  }catch(err){error.textContent=err.message;}
  finally{saving=btn.disabled=false;}
 };
}
function documentMeta(client,r){return [['Cliente',client?.name||'—','wide'],['CPF / CNPJ',client?.document],['Endereço',client?.address,'full'],['Unidade',r.unit],['Consultório / sala',r.room],['Responsável',r.technician||r.responsible]];}
async function showBusinessDocument(kind,r){
 const spec=BUSINESS[kind],client=data.clients?.find(x=>x.id===Number(r.client_id)),base={title:spec.title,number:businessNumber(kind,r),date:humanDate(r.date),meta:documentMeta(client,r),blocks:[]};
 if(kind==='contracts'){
  base.meta.push(['Contrato',r.name,'wide'],['Referência',r.reference],['Vigência',humanDate(r.date)+' a '+humanDate(r.end_date),'wide']);
  base.blocks.push({type:'total',label:'Valor total contratado',value:money(r.amount_cents)});
  if(r.installment_cents)base.blocks.push({type:'total',label:'Parcela prevista',value:money(r.installment_cents)});
  for(const coverage of ['Incluído','À parte']){
   const rows=r.items.filter(item=>item.coverage===coverage).map(item=>[item.category,item.name,item.details||'—',item.price_cents?money(item.price_cents):'—']);
   if(rows.length)base.blocks.push({type:'table',title:coverage==='Incluído'?'Itens incluídos no contrato':'Itens cobrados à parte',columns:['Categoria','Serviço / item','Escopo e condições','Valor adicional unitário'],widths:[20,25,38,17],rows});
  }
  if(r.billing_notes)base.blocks.push({type:'text',title:'Condições de faturamento',text:r.billing_notes});
  return PioneiroDocuments.open({...base,signatures:[],footer:'Resumo cadastral do contrato'});
 }
 if(kind==='purchase_orders'){
  base.meta.push(['Equipamento',r.equipment_name,'wide'],['Fornecedor',r.supplier]);base.blocks.push({type:'table',title:'Produtos e materiais solicitados',columns:['Item','Produto / material','Quantidade','Imagem'],widths:[7,61,14,18],rows:r.items.map((x,i)=>[i+1,x.name,x.quantity,x.photo?{photo:x.photo}:'—'])});
 }else if(kind==='preventive'){
  const hasChanges=r.items.some(item=>item.parts_replaced);
  base.meta.push(['Dia da semana',new Date(r.date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long'})],['Situação',r.status]);base.blocks.push({type:'table',title:'Verificação técnica dos equipamentos',columns:['Equipamento','Problemas encontrados','Trocas / reparos solicitados','Serviços realizados',...(hasChanges?['Peças trocadas']:[]),'Foto'],widths:hasChanges?[17,16,17,23,15,12]:[20,21,22,25,12],rows:r.items.map(x=>[[x.name,x.brand,x.serial&&'Série: '+x.serial].filter(Boolean).join('\n'),x.issue||'Não informado',x.requests||'—',x.services||'—',...(hasChanges?[x.parts_replaced||'—']:[]),x.photo?{photo:x.photo}:'-'])});
 }else if(kind==='withdrawals'){
  base.meta.push(['Previsão de retorno',humanDate(r.return_date)],['Prioridade',r.urgency],['Situação',r.status]);base.blocks.push({type:'table',title:'Itens retirados e condição registrada',columns:['Equipamento / peça','Marca / série','Qtd.','Problema relatado','Acessórios','Foto'],widths:[21,16,7,23,21,12],rows:r.items.map(x=>[x.name,[x.brand,x.serial].filter(Boolean).join('\n'),x.quantity||1,x.issue||'—',x.accessories||'—',x.photo?{photo:x.photo}:'-'])});base.footer='Retirada para avaliação ou manutenção. Acompanhe a previsão de retorno.';
 }else{
  base.meta=[['Responsável',r.responsible,'wide'],['Departamento',r.department],...(client?[['Cliente',client.name,'full']]:[])];base.blocks.push({type:'table',title:'Produtos, preços de referência e garantia',compact:true,columns:['Foto','Produto / marca','Código','Qtd.','Custo un.','Mercado un.','Revenda un.','Garantia','Situação / fornecedor'],widths:[10,20,10,5,11,11,11,8,14],rows:r.items.map(x=>[x.photo?{photo:x.photo}:'—',[x.name,x.brand].filter(Boolean).join('\n'),x.code||'—',x.quantity,money(x.cost_cents),money(x.market_cents),money(x.resale_cents),x.warranty?x.warranty+' meses':'—',[x.status,x.supplier].filter(Boolean).join('\n')])});for(const [key,title] of [['cost_cents','Custo total'],['resale_cents','Valor total de revenda']])base.blocks.push({type:'total',label:title,value:money(r.items.reduce((a,x)=>a+(x[key]||0)*x.quantity,0))});
 }
 if(r.notes)base.blocks.push({type:'text',title:'Observações',text:r.notes});
 const roles={
  purchase_orders:['Solicitante','Autorização / responsável pelo cliente'],
  preventive:['Técnico responsável','Responsável pelo cliente'],
  withdrawals:['Técnico responsável','Responsável pela entrega / cliente'],
  sales_inventory:['Responsável pelo inventário','Conferência / direção']
 };
 base.signatures=roles[kind];
 await PioneiroDocuments.open(base,{kind,id:r.id,version:r.version,write:can(kind,true),names:[r.technician||r.responsible,client?.contact]});
}
async function printServiceOrder(order){
 let photos=[];
 try{
  const bundle=await loadOrderPhotos(order.id);
  order=bundle.order;photos=bundle.photos;
 }catch(error){if(error.status!==404)throw error;}
 const client=data.clients?.find(x=>x.id===order.client_id);
 const equipment=data.equipment?.find(x=>x.id===order.equipment_id);
 const blocks=[
  {type:'text',title:'Problema relatado',text:order.issue},
  {type:'text',title:'Condição do equipamento ao receber',text:order.condition},
  {type:'text',title:'Serviços executados',text:order.services},
  ...(order.parts_replaced?[{type:'text',title:'Peças efetivamente trocadas',text:order.parts_replaced}]:[]),
  {type:'text',title:'Observações e recomendações',text:order.notes}
 ];
 if(photos.length)blocks.push({type:'photos',items:photos});
 await PioneiroDocuments.open({
  title:'Ordem de serviço',number:num(order),date:humanDate(order.date),
  meta:[...documentMeta(client,{...equipment,...order}),['Equipamento',order.equipment_name||equipment?.name,'wide'],
   ['Marca / modelo',[order.brand||equipment?.brand,order.model||equipment?.model].filter(Boolean).join(' / ')],
   ['Número de série',order.serial||equipment?.serial],['Tipo de atendimento',order.type],['Situação',order.document_status||order.status]],
  blocks,signatures:['Técnico responsável','Responsável pelo cliente']
 },{kind:'orders',id:order.id,version:order.version,write:can('orders',true),names:[order.technician,client?.contact]});
}
function inventoryPicker(pending={}){
 const preferred=pending.client_id||(view==='client'?clientId:'');dialog('Gerar inventário do cliente',`<form id="inventory-print-form"><div class="form-grid">${fieldsHTML([['client_id','Cliente','clients',true],['date','Data do inventário','date',true],['responsible','Responsável','text',true],['unit','Filtrar unidade (opcional)'],['room','Filtrar sala (opcional)']],{date:today(),responsible:user.name,...pending,client_id:preferred})}</div><div class="actions"><button class="primary">Gerar inventário em A4</button></div></form>`);
 if($('#business-new-client'))$('#business-new-client').onclick=()=>{const pending=Object.fromEntries(new FormData($('#inventory-print-form')));$('#modal').close();form('clients',{}, {onSaved:saved=>inventoryPicker({...pending,client_id:saved.id})});};
 $('#inventory-print-form').onsubmit=guard(async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target)),client=data.clients.find(c=>c.id===Number(f.client_id)),rows=(data.equipment||[]).filter(x=>x.client_id===client.id&&(!f.unit||x.unit.toLocaleLowerCase().includes(f.unit.toLocaleLowerCase()))&&(!f.room||x.room.toLocaleLowerCase().includes(f.room.toLocaleLowerCase()))).sort((a,b)=>(a.unit+' '+a.room+' '+a.name).localeCompare(b.unit+' '+b.room+' '+b.name,'pt-BR'));if(!rows.length){toast('Nenhum equipamento encontrado para os filtros escolhidos.');return;}$('#modal').close();await PioneiroDocuments.open({title:'Inventário de equipamentos',number:'INV-'+String(client.id).padStart(4,'0')+'-'+f.date.replaceAll('-',''),date:humanDate(f.date),meta:documentMeta(client,{unit:f.unit||'Todas as unidades',room:f.room||'Todas as salas',responsible:f.responsible}),blocks:[{type:'table',dense:rows.length>12,title:rows.length+' equipamentos registrados',columns:['#','Unidade / sala','Equipamento','Marca','Modelo','Número de série','Patrimônio'],widths:[5,16,24,13,12,18,12],rows:rows.map((x,i)=>[i+1,x.unit+' / '+x.room,x.name,x.brand,x.model||'—',x.serial,x.asset_tag||'—'])}],signatures:['Responsável pelo inventário','Responsável pelo cliente']},{kind:'inventory',id:client.id,write:can('equipment',true),names:[f.responsible,client.contact]});});
}
async function requestDeletion(kind,id){
 const preview=await api(kind+'/'+id+'/deletion-preview'),count=Object.values(preview.counts).reduce((a,n)=>a+n,0);
 dialog('Excluir cadastro',`<div class="delete-confirmation"><h3>${esc(preview.label||labels[kind]||'Documento')} · #${id}</h3><p>O cadastro será removido das listas e enviado à lixeira. Um administrador poderá restaurá-lo.</p><div class="delete-summary">${Object.entries(preview.counts).map(([k,n])=>`<span>${n} ${esc(labels[k]||'documentos')}</span>`).join('')}</div>${preview.cascade?`<label class="check"><input id="confirm-linked-delete" type="checkbox" required><span>Também enviar os ${count-1} registros vinculados à lixeira.</span></label>`:''}<p id="delete-error" class="error"></p><div class="actions"><button id="cancel-delete">Cancelar</button><button id="confirm-delete" class="danger-button">Excluir cadastro</button></div></div>`);
 $('#cancel-delete').onclick=()=>$('#modal').close();const requestKey=crypto.randomUUID();$('#confirm-delete').onclick=async()=>{if(preview.cascade&&!$('#confirm-linked-delete').checked){$('#delete-error').textContent='Confirme os registros vinculados antes de continuar.';return;}const b=$('#confirm-delete');b.disabled=true;try{await api(kind+'/'+id,{method:'DELETE',body:{cascade:preview.cascade},headers:{'Idempotency-Key':requestKey,...(preview.version?{'If-Match':String(preview.version)}:{})}});$('#modal').close();if(kind==='clients'&&clientId===id){clientId=null;view='clients';}await refresh();toast('Cadastro enviado à lixeira.');}catch(err){$('#delete-error').textContent=err.message;}finally{b.disabled=false;}};
}
function trashPage(){
 return `<section class="card"><div class="section-heading"><div><h2>Lixeira</h2>
  <p class="muted">Restaure um item ou exclua de vez o cadastro e os registros que foram enviados junto com ele.</p></div>
  ${isTI()?'<button type="button" id="empty-trash" class="danger-text" disabled>Esvaziar lixeira</button>':''}</div>
  <div id="trash-list" class="empty">Carregando itens.</div></section>`;
}

function trashLabel(row){
 return row.kind==='orders'&&!row.label.startsWith('OS-')?num({id:row.record_id}):row.label;
}

function confirmTrashPurge(rows, all=false){
 const title=all?'Esvaziar lixeira':'Excluir definitivamente';
 const total=rows.reduce((sum,row)=>sum+Object.values(row.counts).reduce((a,n)=>a+n,0),0);
 dialog(title,`<form id="purge-trash-form"><p>${all?`Apagar os ${rows.length} itens da lixeira?`:`Apagar <strong>${esc(trashLabel(rows[0]))}</strong>?`}</p>
  <p>${total===1?'O registro será apagado':`Os ${total} registros serão apagados`} do HUB. Depois desta confirmação, não será possível restaurar pela lixeira.</p>
  <p class="error" role="alert"></p><div class="actions"><button type="button" id="cancel-purge-trash">Cancelar</button>
  <button type="submit" class="danger-button">${title}</button></div></form>`);
 const form=$('#purge-trash-form'),modal=$('#modal');
 $('#cancel-purge-trash').onclick=()=>modal.close();
 const requestKey=crypto.randomUUID();
 let busy=false;
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  busy=true;
  const submit=event.submitter,cancel=$('#cancel-purge-trash'),close=$('#close-modal');
  submit.disabled=cancel.disabled=close.disabled=true;
  const preventClose=event=>event.preventDefault();
  modal.addEventListener('cancel',preventClose);
  const error=form.querySelector('.error');
  error.textContent='';
  let completed=false;
  try{
   const body={confirm:true};
   if(all){
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(rows.map(row=>row.id).sort().join(',')));
    body.selection=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   }
   await api(all?'trash':'trash/'+rows[0].id,{method:'DELETE',body,headers:{'Idempotency-Key':requestKey}});
   completed=true;
  }catch(err){
   error.textContent=err.status===404?'Atualize a lixeira ou aplique a atualização do HUB no Debian.':err.message;
  }finally{
   busy=submit.disabled=cancel.disabled=close.disabled=false;
   modal.removeEventListener('cancel',preventClose);
  }
  if(completed){
   modal.close();
   await guard(loadTrash)();
   toast(all?'Lixeira esvaziada.':'Item excluído definitivamente.');
  }
 };
}

async function loadTrash(){
 const list=$('#trash-list'),empty=$('#empty-trash');
 if(!list)return;
 const rows=await api('trash');
 if(!list.isConnected)return;
 list.classList.remove('empty');
 list.innerHTML=table(['Cadastro','Tipo','Excluído em','Registros','Ações'],rows.map(row=>[
  esc(trashLabel(row)),esc(labels[row.kind]||row.kind),new Date(row.deleted_at).toLocaleString('pt-BR'),
  Object.values(row.counts).reduce((a,n)=>a+n,0),
  `<div class="row-actions"><button data-restore="${row.id}">Restaurar</button>
  ${isTI()?`<button class="danger-text" data-purge="${row.id}">Excluir definitivamente</button>`:''}</div>`
 ]));
 if(empty){empty.disabled=!rows.length;empty.onclick=()=>confirmTrashPurge(rows,true);}
 list.querySelectorAll('[data-purge]').forEach(button=>{
  button.onclick=()=>confirmTrashPurge([rows.find(row=>row.id===button.dataset.purge)]);
 });
 list.querySelectorAll('[data-restore]').forEach(button=>button.onclick=guard(async()=>{
  button.disabled=true;
  try{
   await api('trash/'+button.dataset.restore+'/restore',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()}});
   await refresh();
   toast('Cadastro restaurado.');
  }finally{button.disabled=false;}
 }));
}
function bindBusinessActions(){
 document.querySelectorAll('[data-business-edit]').forEach(b=>b.onclick=()=>openBusinessForm(b.dataset.businessEdit,data[b.dataset.businessEdit].find(r=>r.id===Number(b.dataset.id))));
 document.querySelectorAll('[data-business-print]').forEach(b=>b.onclick=guard(()=>showBusinessDocument(b.dataset.businessPrint,data[b.dataset.businessPrint].find(r=>r.id===Number(b.dataset.id)))));
 document.querySelectorAll('[data-delete-kind]').forEach(b=>b.onclick=guard(()=>requestDeletion(b.dataset.deleteKind,Number(b.dataset.deleteId))));
 if(view==='equipment'&&can('equipment')&&!document.querySelector('[data-inventory-print]')){const button=document.createElement('button');button.className='outline-button';button.dataset.inventoryPrint='true';button.textContent='Gerar inventário em A4';button.onclick=inventoryPicker;$('.page-head').append(button);}
 if(view==='client'&&clientTab==='equipment'&&can('equipment')&&!document.querySelector('[data-inventory-print]')){const button=document.createElement('button');button.className='outline-button';button.dataset.inventoryPrint='true';button.textContent='Gerar inventário em A4';button.onclick=inventoryPicker;$('.tabs').append(button);}
 if(view==='trash')guard(loadTrash)();
}
