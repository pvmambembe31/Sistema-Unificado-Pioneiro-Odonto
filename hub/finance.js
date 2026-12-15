'use strict';

const financeCategories = {
 equipment_sale:['Venda de equipamento','Receita'],
 contract_service:['Contrato de serviços','Receita'],
 service:['Serviços e manutenção','Receita'],
 other_income:['Outras receitas','Receita'],
 resale_purchase:['Compra para revenda','Despesa'],
 own_equipment:['Equipamento para uso da Pioneiro','Despesa'],
 direct_cost:['Custo direto de serviço','Despesa'],
 operating_expense:['Despesa operacional','Despesa'],
 other_expense:['Outras despesas','Despesa']
};
const financeEquipmentKinds = ['equipment_sale','resale_purchase','own_equipment'];
const financeFields = [
 ['category','Categoria','finance-category',true],['client_id','Empresa cliente','clients'],
 ['description','Descrição','text',true],['equipment','Equipamento / modelo'],
 ['date','Data da operação','date',true],['amount_cents','Valor total (R$)','money',true],
 ['cost_cents','Custo total dos equipamentos vendidos (R$)','money-zero'],
 ['status','Situação',['Pendente','Pago'],true],['due_date','Vencimento','date'],
 ['settled_date','Data do pagamento ou recebimento','date'],['counterparty','Fornecedor / contraparte'],
 ['reference','Nº da nota fiscal ou referência']
];
const financeTabs = {overview:'Resumo',cash:'Fluxo de caixa',results:'Resultado',entries:'Lançamentos'};
const financeView = {scope:'',tab:'overview',clients:[]};

function financeMonth(previous=false){
 const day = new Date(today()+'T12:00:00');
 day.setDate(1);
 if(previous)day.setMonth(day.getMonth()-1);
 const start=day.toLocaleDateString('en-CA');
 day.setMonth(day.getMonth()+1,0);
 return {start,end:day.toLocaleDateString('en-CA')};
}

function financeActiveScope(){
 return view==='client'?String(clientId):financeView.scope;
}

function financeClientName(id){
 return id?((data.clients||[]).find(row=>row.id===Number(id))||
  financeView.clients.find(row=>row.id===Number(id)))?.name||'Empresa #'+id:'Sem cliente vinculado';
}

function financePage(){
 financeView.period||=financeMonth();
 const {start,end}=financeView.period;
 return `<section class="finance-panel" aria-label="Financeiro">
  <div class="finance-filter">
   <form id="finance-period" class="finance-filter-fields">
    ${view==='finance'?`<div><label for="finance-scope">Empresa</label><select id="finance-scope" name="scope">
     <option value="">Visão geral · todas as operações</option><option value="internal" ${financeView.scope==='internal'?'selected':''}>Sem cliente vinculado</option>
     ${(data.clients||financeView.clients).map(client=>`<option value="${client.id}" ${String(client.id)===financeView.scope?'selected':''}>${esc(client.name)}</option>`).join('')}
    </select></div>`:''}
    <div><label for="finance-start">De</label><input type="date" id="finance-start" name="start" value="${esc(start)}" required></div>
    <div><label for="finance-end">Até</label><input type="date" id="finance-end" name="end" value="${esc(end)}" required></div>
    <button type="submit">Aplicar período</button>
   </form>
   <div class="actions"><button data-finance-month="current">Este mês</button><button data-finance-month="previous">Mês anterior</button>
    ${can('finance',true)?'<button class="primary" id="finance-new" disabled>+ Novo lançamento</button>':''}
   </div>
  </div>
  <div class="tabs finance-tabs" aria-label="Visões financeiras">${Object.entries(financeTabs).map(([key,label])=>`<button data-finance-tab="${key}" class="${financeView.tab===key?'active':''}" aria-pressed="${financeView.tab===key}">${label}</button>`).join('')}</div>
  <div id="finance-content" aria-busy="true"><p class="muted" role="status">Carregando financeiro…</p></div>
 </section>`;
}

function financeMetrics(items){
 return `<div class="finance-metrics">${items.map(([label,value,note])=>`<div><span>${label}</span><strong ${value<0?'class="finance-negative"':''}>${money(value)}</strong>${note?`<small>${note}</small>`:''}</div>`).join('')}</div>`;
}

function financeSection(title,body,description=''){
 return `<section class="finance-section"><h3>${title}</h3>${description?`<p class="muted">${description}</p>`:''}${body}</section>`;
}

function financeIncomplete(totals){
 return totals.missing_cost?`<p class="finance-alert" role="status">${totals.missing_cost} venda(s) somam ${money(totals.unpriced_sales)} e estão sem custo informado. Elas aparecem na receita, mas ficam fora do resultado calculado até o preenchimento.</p>`:'';
}

function financeResultRows(t){
 return [
  ['Receitas registradas',t.revenue],['Vendas de equipamentos',t.sales],['Vendas sem custo informado',t.unpriced_sales],
  ['Custos diretos registrados',t.direct_costs],['Despesas operacionais e outras',t.expenses],
  [t.missing_cost?'Resultado parcial':'Resultado gerencial',t.result],['Compras de equipamentos registradas',t.equipment_purchases],
  ['Entradas recebidas',t.received],['Saídas pagas',t.paid],['Movimento de caixa',t.received-t.paid],
  ['A receber',t.receivable],['A pagar',t.payable]
 ];
}

function financeCash(ledger){
 const t=ledger.totals;
 const balance=t.received-t.paid;
 const pending=ledger.entries.filter(entry=>entry.pending).sort((a,b)=>(a.due_date||a.date).localeCompare(b.due_date||b.date));
 const settled=ledger.entries.filter(entry=>entry.settled).sort((a,b)=>b.payment_date.localeCompare(a.payment_date));
 return financeMetrics([
  ['Saldo registrado anterior',t.opening,'Até a véspera do período'],['Entradas recebidas',t.received],
  ['Saídas pagas',t.paid],['Saldo registrado ao fim',t.opening+balance]
 ])+financeMetrics([
  ['Movimento de caixa',balance,'Entradas menos saídas'],['A receber',t.receivable,'Vencido no período: '+money(t.overdue_receivable)],
  ['A pagar',t.payable,'Vencido no período: '+money(t.overdue_payable)]
 ])+financeSection('Contas a receber e a pagar',financeEntryTable(pending,'pending'),'Contas pendentes com vencimento no período. Sem vencimento informado, vale a data da operação.')+
 financeSection('Movimentações pagas ou recebidas',financeEntryTable(settled,'settled'),'O caixa segue a data do pagamento ou recebimento.');
}

function financeResults(ledger){
 const t=ledger.totals;
 const categories=[...ledger.categories].sort((a,b)=>Math.abs(b.revenue-b.direct_costs-b.expenses)+b.equipment_purchases-Math.abs(a.revenue-a.direct_costs-a.expenses)-a.equipment_purchases);
 return financeMetrics([
  ['Receitas registradas',t.revenue],['Custos diretos',t.direct_costs],['Despesas da operação',t.expenses],
  [t.missing_cost?'Resultado parcial':'Resultado gerencial',t.result]
 ])+financeIncomplete(t)+financeSection('Receitas, custos e despesas por categoria',
  table(['Categoria','Receita','Custo direto','Despesa','Compra de equipamentos','Resultado'],categories.map(row=>[
   esc(row.label),money(row.revenue),money(row.direct_costs),money(row.expenses),money(row.equipment_purchases),
   money(row.result)+(row.missing_cost?' *':'')
  ])),'O resultado segue a data da operação. Compras de equipamentos ficam separadas. Nas vendas, preencha o custo total dos itens vendidos para calcular a margem.')+
 financeSection('Compras e margem por equipamento',
  table(['Equipamento','Vendas','Compras registradas','Custo das vendas','Margem apurada','Vendas sem custo'],ledger.products.map(row=>[
   esc(row.name),money(row.sales),money(row.purchases),money(row.costs),
   row.known_sales?money(row.known_sales-row.costs)+' ('+((row.known_sales-row.costs)/row.known_sales).toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:1})+')':'—',
   esc(row.missing_cost)
  ])),'Use o mesmo nome ou modelo para agrupar operações do mesmo equipamento. A margem considera somente vendas com custo preenchido.');
}

function financeOverview(ledger){
 const t=ledger.totals;
 return financeMetrics([
  ['Movimento de caixa',t.received-t.paid,'Entradas recebidas menos saídas pagas'],['Receita do período',t.revenue],
  [t.missing_cost?'Resultado parcial':'Resultado gerencial',t.result],['Compras de equipamentos',t.equipment_purchases]
 ])+financeMetrics([
  ['Vendas de equipamentos',t.sales],['Custos diretos',t.direct_costs],['Despesas da operação',t.expenses],
  ['A receber',t.receivable,'A pagar: '+money(t.payable)]
 ])+financeIncomplete(t)+(view==='finance'&&!financeView.scope?financeSection('Comparativo por empresa',
  table(['Empresa', 'Receita', 'Custos e despesas', 'Resultado', 'Recebido', 'Pago', 'A receber', 'A pagar'],
   [...ledger.companies].sort((a,b)=>b.revenue-a.revenue).map(row=>[
    `<button class="text-button" data-finance-company="${row.client_id||'internal'}">${esc(financeClientName(row.client_id))}</button>`,
    money(row.revenue),money(row.direct_costs+row.expenses),money(row.result)+(row.missing_cost?' *':''),
    money(row.received),money(row.paid),money(row.receivable),money(row.payable)
   ])),'As operações sem cliente vinculado incluem compras e despesas da própria Pioneiro.'):financeSection('Lançamentos do período',financeEntryTable(ledger.entries)));
}

function financeEntryTable(entries,mode='all'){
 const dateLabel=mode==='settled'?'Pago em':mode==='pending'?'Vencimento':'Data da operação';
 return table([dateLabel,'Lançamento','Categoria','Empresa','Valor','Situação','Ações'],entries.map(entry=>[
  esc(humanDate(mode==='settled'?entry.payment_date:mode==='pending'?(entry.due_date||entry.date):entry.date)),
  `<strong>${esc(entry.description)}</strong>${[entry.equipment,entry.counterparty,entry.reference].filter(Boolean).map(value=>`<small class="finance-row-detail">${esc(value)}</small>`).join('')}`,
  esc(entry.category_label),esc(financeClientName(entry.client_id)),
  `<span class="${entry.type==='Despesa'?'finance-negative':''}">${entry.type==='Despesa'?'−':'+'}${money(entry.amount_cents)}</span>`,
  esc(entry.status==='Pendente'?(entry.type==='Receita'?'A receber':'A pagar'):(entry.type==='Receita'?'Recebido':'Pago')),
  editBtn('finance',entry)
 ]));
}

async function bindFinancePage(){
 const panel=$('#finance-content');
 if(!panel)return;
 const form=$('#finance-period');
 const scope=financeActiveScope();
 form.onsubmit=event=>{
  event.preventDefault();
  const {start,end,scope}=Object.fromEntries(new FormData(form));
  if(start>end){toast('A data inicial deve ser anterior ou igual à final.');return;}
  financeView.period={start,end};
  if(view==='finance')financeView.scope=scope;
  render();
 };
 const selector=$('#finance-scope');
 if(selector)selector.onchange=()=>form.requestSubmit();
 document.querySelectorAll('[data-finance-month]').forEach(button=>button.onclick=()=>{
  financeView.period=financeMonth(button.dataset.financeMonth==='previous');
  render();
 });
 document.querySelectorAll('[data-finance-tab]').forEach(button=>button.onclick=()=>{
  financeView.tab=button.dataset.financeTab;
  render();
 });
 try{
  const ledger=await api('finance/overview?'+new URLSearchParams({...financeView.period,scope}));
  if(!panel.isConnected)return;
  financeView.clients=ledger.clients;
  if(selector&&!data.clients){
   selector.length=2;
   for(const client of ledger.clients)selector.add(new Option(client.name,String(client.id)));
   selector.value=scope;
  }
  const pages={overview:financeOverview,cash:financeCash,results:financeResults,entries:result=>financeEntryTable(result.entries)};
  panel.innerHTML=pages[financeView.tab](ledger);
  const add=$('#finance-new');
  if(add){add.disabled=false;add.onclick=()=>openFinanceForm({client_id:scope==='internal'?'':scope});}
  panel.querySelectorAll('[data-edit="finance"]').forEach(button=>button.onclick=()=>openFinanceForm(
   ledger.entries.find(entry=>entry.id===Number(button.dataset.id))
  ));
  panel.querySelectorAll('[data-finance-company]').forEach(button=>button.onclick=()=>{
   financeView.scope=button.dataset.financeCompany;
   render();
  });
  bindBusinessActions();
 }catch(error){
  if(panel.isConnected)panel.innerHTML=`<p class="error" role="alert">${esc(error.status===404?'Execute o atualizador do HUB no Debian para abrir o novo financeiro.':error.message)}</p>`;
 }finally{panel.removeAttribute('aria-busy');}
}

function openFinanceForm(entry={}){
 const clientScope=view==='client'?clientId:null;
 form('finance',entry,{financeFields,clientScope});
}

function bindFinanceFields(entry){
 const category=$('#field-category'),status=$('#field-status');
 const equipment=$('#field-equipment'),cost=$('#field-cost_cents'),payment=$('#field-settled_date');
 const requirements=()=>{
  equipment.required=financeEquipmentKinds.includes(category.value);
  cost.disabled=category.value!=='equipment_sale';
  cost.closest('div').hidden=cost.disabled;
  payment.disabled=status.value!=='Pago';
  payment.required=!payment.disabled&&Boolean(category.value);
  payment.closest('div').hidden=payment.disabled;
 };
 category.onchange=requirements;
 status.onchange=requirements;
 if(entry.status==='Pago'&&!entry.settled_date)payment.value=entry.date;
 requirements();
}

function financePayload(body,entry){
 body.type=financeCategories[body.category]?.[1]||entry.type;
 if(body.cost_cents==='')delete body.cost_cents;
 else body.cost_cents=Math.round(Number(body.cost_cents)*100);
}
