'use strict';

function monthlyReportAllowed(){
 return ['reports','clients','orders','preventive'].every(module=>can(module));
}

function serviceLocation(record){
 return [record.unit,record.room].filter(Boolean).join(' · ')||'Local não informado';
}

function serviceEquipment(name,record){
 return [name,[record.brand,record.model].filter(Boolean).join(' '),record.serial&&'Série: '+record.serial].filter(Boolean).join('\n')||'Não informado';
}

function monthlyReportSections(report){
 const groups=new Map();
 function add(record,date,number,type,equipment,services,parts){
  const category=type==='Preventiva'?'Manutenções preventivas':'Atendimentos e demais serviços';
  const location=serviceLocation(record);
  const key=JSON.stringify([category,location]);
  if(!groups.has(key))groups.set(key,{category,location,activities:[]});
  groups.get(key).activities.push({date,row:[
   [humanDate(date),number,type].filter(Boolean).join('\n'),record.technician||'Não informado',
   equipment,services||'Não registrado',parts||'Não registrado'
  ]});
 }
 for(const order of report.orders||[]){
  add(order,order.date,num(order),order.type,serviceEquipment(order.equipment_name,order),order.services,order.parts_replaced);
 }
 for(const preventive of report.preventive||[]){
  for(const item of preventive.items){
   add(preventive,preventive.date,businessNumber('preventive',preventive),'Preventiva',serviceEquipment(item.name,item),item.services,item.parts_replaced);
  }
 }
 const columns=['Data / referência','Técnico','Equipamento','Serviços realizados','Peças trocadas'];
 return [...groups.values()].sort((a,b)=>a.category.localeCompare(b.category,'pt-BR')||a.location.localeCompare(b.location,'pt-BR')).map(group=>({
  title:group.category+' · '+group.location,columns,
  rows:group.activities.sort((a,b)=>a.date.localeCompare(b.date)).map(activity=>activity.row)
 }));
}

function monthlyReportMetrics(report){
 const orders=report.orders||[],preventive=report.preventive||[];
 return [['Ordens de serviço concluídas',orders.length],
  ['Preventivas documentadas',preventive.length+orders.filter(order=>order.type==='Preventiva').length],
  ['Locais identificados',new Set([...orders,...preventive].filter(record=>record.unit||record.room).map(serviceLocation)).size]];
}

function monthlyReportHTML(report){
 const sections=monthlyReportSections(report);
 return sections.length?sections.map(section=>`<section class="report-section"><h3>${esc(section.title)}</h3>${table(section.columns,section.rows.map(row=>row.map(cell=>esc(cell).replaceAll('\n','<br>'))))}</section>`).join(''):
  '<p class="empty">Nenhum serviço concluído para esta empresa no período.</p>';
}

function contractPage(client){
 const contracts=(data.contracts||[]).filter(contract=>contract.client_id===client.id);
 const writable=can('contracts',true);
 const cards=contracts.map(contract=>`<article class="contract-summary">
  <div class="row"><div><h3>${esc(contract.name)}</h3><p class="muted">${esc(contract.reference||businessNumber('contracts',contract))} · ${esc(humanDate(contract.date))} a ${esc(humanDate(contract.end_date))}</p></div>
   <div class="actions"><button data-business-print="contracts" data-id="${contract.id}">Gerar resumo em PDF</button>
    ${writable?`<button data-business-edit="contracts" data-id="${contract.id}">Editar</button><button data-contract-charge="${contract.id}">Lançar cobrança</button>${deleteButton('contracts',contract)}`:''}</div>
  </div>
  <div class="contract-value"><strong>${money(contract.amount_cents)}</strong> valor total da vigência
   ${contract.installment_cents?`<span>${money(contract.installment_cents)} por parcela prevista</span>`:''}
  </div>
  ${contract.billing_notes?`<p>${esc(contract.billing_notes)}</p>`:''}
  ${['Incluído','À parte'].map(coverage=>{
   const items=contract.items.filter(item=>item.coverage===coverage);
   return items.length?`<h4>${coverage==='Incluído'?'Incluído no contrato':'Cobrado à parte'}</h4>${table(['Categoria','Serviço ou item','Escopo e condições','Valor adicional unitário'],items.map(item=>[esc(item.category),esc(item.name),esc(item.details||'—'),item.price_cents?money(item.price_cents):'—']))}`:'';
  }).join('')}
 </article>`);
 return `<div class="contract-list"><div class="row"><h2>Contratos</h2>${writable?'<button class="primary" data-new="contracts">+ Novo contrato</button>':''}</div>
  ${cards.join('')||'<p class="empty">Nenhum contrato cadastrado para esta empresa.</p>'}
 </div>`;
}

function bindContractCharges(){
 document.querySelectorAll('[data-contract-charge]').forEach(button=>button.onclick=()=>{
  const contract=data.contracts.find(row=>row.id===Number(button.dataset.contractCharge));
  openFinanceForm({
   client_id:contract.client_id,category:'contract_service',
   description:'Cobrança de contrato · '+contract.name,reference:contract.reference||businessNumber('contracts',contract),
   amount_cents:contract.installment_cents||'',status:'Pendente'
  });
 });
}
