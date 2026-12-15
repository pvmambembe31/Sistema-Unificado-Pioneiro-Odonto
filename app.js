'use strict';
const $=s=>document.querySelector(s), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const API=(window.HUB_API||'').replace(/\/$/,'');
let token=localStorage.getItem('pioneiro_token')||sessionStorage.getItem('pioneiro_token')||'',user=null,view='dashboard',clientId=null,clientTab='summary',data={},lastSync='',report=null,installPrompt=null;
const companyFilters={orders:'',equipment:''};
const labels={system:'Painel ADM/TI',dashboard:'Visão geral',clients:'Clientes',equipment:'Inventário dos clientes',orders:'Ordens de serviço',stock:'Estoque',finance:'Financeiro',employees:'Funcionários',reports:'Gerador de relatórios',purchase_orders:'Pedidos de compras',preventive:'Manutenção preventiva',withdrawals:'Retirada de peças',sales_inventory:'Inventário de vendas',users:'Acessos',trash:'Lixeira'};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
const money=v=>(Number(v||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const isTI=()=>user?.role==='ti';
function can(m,w=false){
 if(!user)return false;
 if(m==='contracts')return can('clients')&&can('finance',w);
 if(isTI())return true;
 if(m==='system'||(m==='employees'&&w))return false;
 if(m==='users')m='access_control';
 const has=key=>(user.permissions[key]||[]).includes(w?'write':'read');
 if(m==='access_control')return has(m);
 return user.role==='admin'||(m!=='trash'&&has(m)&&(m!=='sales_inventory'||has('finance')));
}
const toast=s=>{$('#toast').textContent=s;$('#toast').style.display='block';setTimeout(()=>$('#toast').style.display='none',6000);};
async function api(path,options={}){
 if(!API&&location.hostname.endsWith('github.io'))throw Error('O endereço do servidor Debian ainda precisa ser configurado.');
 const headers={...(token?{Authorization:'Bearer '+token}:{}),...options.headers};
 if(options.body&&!(options.body instanceof Blob)){headers['Content-Type']='application/json';options.body=JSON.stringify(options.body);}
 const r=await fetch(API+'/api/'+path,{...options,headers,cache:'no-store'});
 if(!r.ok){let message='Não foi possível concluir a operação.';try{message=(await r.json()).error;}catch{}if(r.status===401&&path!=='login'){token='';sessionStorage.removeItem('pioneiro_token');localStorage.removeItem('pioneiro_token');user=null;login();}const error=Error(message);error.status=r.status;throw error;}
 return options.binary?r.blob():r.json();
}
function guard(fn){return async(...args)=>{try{await fn(...args);}catch(e){toast(e.message||'Falha de conexão.');}};}
const icons={dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',clients:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',equipment:'M4 5h16v12H4z M8 21h8 M12 17v4 M8 9h8 M8 13h5',orders:'M9 3H5v18h14V3h-4 M9 2h6v4H9z M8 11h8 M8 15h8',stock:'m3 7 9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',finance:'M12 2v20 M17 5H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6',employees:'M20 21v-2a7 7 0 0 0-14 0v2 M13 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M3 8v6 M0 11h6',reports:'M4 3h12l4 4v14H4z M15 3v5h5 M8 17v-3 M12 17v-6 M16 17v-2',users:'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7z M8 12l3 3 5-6',refresh:'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-2l2 2 M4 17l2 2a7 7 0 0 0 12-2',arrow:'M5 12h14 M13 6l6 6-6 6',plus:'M12 5v14 M5 12h14',download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5'};
const icon=(name)=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.orders}"/></svg>`;
const brand=()=>'<div class="brand"><img src="logo-oficial.jpg" alt="Pioneiro Médico & Odonto — logo oficial"><span>HUB DE GESTÃO</span></div>';
const humanDate=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR'):'—';
function login(){
 const saved=localStorage.getItem('pioneiro_username')||'';
 const username=saved==='rachel'?'paulovictor':saved==='diretor'?'flavio':saved;
 $('#app').innerHTML=`<div class="login"><section class="login-intro">${brand()}<div class="login-message"><span class="eyebrow">Gestão que acompanha sua operação</span><h1>Mais controle.<br>Mais tempo para<br><em>cuidar do cliente.</em></h1><p>Atendimentos, equipamentos e resultados conectados em uma única central.</p><div class="login-pills"><span>${icon('orders')} Ordens de serviço</span><span>${icon('reports')} Relatórios</span><span>${icon('equipment')} Inventários</span></div></div><div class="login-foot">Pioneiro Médico & Odonto<span>Gestão · Assistência · Confiança</span></div></section><section class="login-panel"><form class="login-form" id="login-form" autocomplete="on"><span class="eyebrow">Área da equipe</span><h2>Bem-vindo à Pioneiro.</h2><p class="muted">Entre para acompanhar sua operação.</p><label for="username">Usuário</label><input id="username" name="username" autocomplete="username" value="${esc(username)}" autocapitalize="none" spellcheck="false" required><label for="password">Senha</label><div class="password-field"><input id="password" name="password" type="password" autocomplete="current-password" required><button type="button" id="show-password" aria-label="Mostrar senha">Mostrar</button></div><label class="check remember"><input id="remember" name="remember" type="checkbox" checked><span>Continuar conectado neste dispositivo<small>Sem prazo de expiração. Encerre em “Sair” quando quiser.</small></span></label><p class="error" id="login-error"></p><button class="primary login-submit" type="submit">Entrar no HUB ${icon('arrow')}</button><p class="login-help">Acesso individual para a equipe Pioneiro.<br>Seus registros ficam guardados no servidor da empresa.</p></form></section></div>`;
 $('#show-password').onclick=()=>{const input=$('#password');input.type=input.type==='password'?'text':'password';$('#show-password').textContent=input.type==='password'?'Mostrar':'Ocultar';};
 $('#login-form').onsubmit=async e=>{e.preventDefault();const form=e.target,btn=e.submitter;btn.disabled=true;try{const remember=$('#remember').checked,r=await api('login',{method:'POST',body:{username:$('#username').value,password:$('#password').value,remember}});token=r.token;localStorage.setItem('pioneiro_username',$('#username').value);localStorage.removeItem('pioneiro_token');sessionStorage.removeItem('pioneiro_token');(remember?localStorage:sessionStorage).setItem('pioneiro_token',token);try{if(window.PasswordCredential&&navigator.credentials)navigator.credentials.store(new PasswordCredential(form)).catch(()=>{});}catch{}user=r.user;await refresh();}catch(err){$('#login-error').textContent=err.message;}finally{btn.disabled=false;}};
}
async function refresh(){
 const modules=Object.keys(labels).filter(m=>!['dashboard','reports','users','trash','system'].includes(m)&&can(m));
 if(can('contracts'))modules.push('contracts');
 const results=await Promise.all(modules.map(async m=>[m,await api(m).catch(e=>{if(BUSINESS[m]&&e.status===404)return [];throw e;})]));data=Object.fromEntries(results);if(view==='client'&&clientId&&can('documents'))data.documents=await api('documents?client_id='+clientId);lastSync=new Date().toLocaleTimeString('pt-BR');render();
}
function table(columns,rows){return `<div class="table-wrap"><table><thead><tr>${columns.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${columns.length}" class="empty">Nenhum registro encontrado.</td></tr>`}</tbody></table></div>`;}
function recordName(kind,id){return data[kind]?.find(x=>x.id===Number(id))?.name||'—';}
const ORDER_STATUSES=['Aberta','Em andamento','Aguardando peça','Concluída','Cancelada'];
const orderTabs=new Map();
const padOrder=(number,places=6)=>String(number).padStart(places,'0');
function num(order){
 if(order.order_company_id)return `OS-E${padOrder(order.order_company_id,4)}-S${padOrder(order.order_series,2)}-${padOrder(order.order_number)}`;
 return 'OS-'+padOrder(order.order_number??order.id)+(order.order_series>1?' · Série '+order.order_series:'');
}
function companyOrders(id){return (data.orders||[]).filter(order=>String(order.client_id)===String(id));}
function ordersForTab(id,rows=companyOrders(id)){
 const selected=orderTabs.get(Number(id));
 return selected?rows.filter(order=>order.status===selected):rows;
}
function orderStatusTabs(id){
 const rows=companyOrders(id),active=orderTabs.get(Number(id))||'';
 const tabs=[['','Todas'],['Aberta','Em aberto'],['Em andamento','Em andamento'],['Aguardando peça','Aguardando peças'],['Concluída','Concluídas'],['Cancelada','Canceladas']];
 return `<div class="tabs order-status-tabs" role="group" aria-label="Filtrar OS por situação">
 ${tabs.map(([value,label])=>`<button type="button" data-order-tab="${esc(value)}" data-company-id="${Number(id)}"
 aria-pressed="${value===active}" class="${value===active?'active':''}">${label} <span>${value?rows.filter(order=>order.status===value).length:rows.length}</span></button>`).join('')}</div>`;
}
function orderStatusControl(order){
 if(!can('orders',true))return `<span class="badge ${order.status==='Concluída'?'':'warning'}">${esc(order.status)}</span>`;
 return `<select class="order-status-select" data-order-status="${order.id}" aria-label="${esc('Situação da '+num(order))}">
 ${ORDER_STATUSES.map(status=>`<option ${status===order.status?'selected':''}>${esc(status)}</option>`).join('')}</select>`;
}
function editBtn(kind,r){return can(kind,true)?`<button data-edit="${kind}" data-id="${r.id}">Editar</button> ${deleteButton(kind,r)}`:'';}
function list(kind,rows=data[kind]||[]){
 if(BUSINESS[kind])return businessList(kind,rows);
 if(kind==='clients')return table(['Cliente','Contato','Contrato',''],rows.map(r=>[`<strong>${esc(r.name)}</strong><div class="muted">${esc(r.document)}</div>`,esc(r.phone||r.email),esc(r.contract||'—'),`<button data-client="${r.id}">Abrir cadastro</button> ${deleteButton(kind,r)}`]));
 if(kind==='equipment')return table(['Equipamento','Cliente / local','Marca / modelo','Nº de série',''],rows.map(r=>[esc(r.name),`${esc(recordName('clients',r.client_id))}<div class="muted">${esc(r.unit)} · ${esc(r.room)}</div>`,`${esc(r.brand)} / ${esc(r.model)}`,esc(r.serial),editBtn(kind,r)]));
 if(kind==='orders')return table(['Ordem','Cliente / equipamento','Data','Técnico','Situação',''],rows.map(r=>[`<strong>${num(r)}</strong>`,`${esc(recordName('clients',r.client_id))}<div class="muted">${esc(recordName('equipment',r.equipment_id))}</div>`,esc(r.date),esc(r.technician||'—'),orderStatusControl(r),`<button data-os="${r.id}">Ver / imprimir</button> <button data-os-photos="${r.id}">Fotos</button> ${editBtn(kind,r)}`]));
 if(kind==='stock')return table(['Peça / material','Código','Saldo','Mínimo',''],rows.map(r=>[esc(r.name),esc(r.sku),`<span class="badge ${r.quantity<=r.minimum?'warning':''}">${r.quantity} ${esc(r.unit)}</span>`,esc(r.minimum),`${editBtn(kind,r)} ${can('stock',true)?`<button data-move="${r.id}">Entrada / saída</button>`:''}`]));
 if(kind==='employees')return table(['Funcionário','Cargo','Contato','Situação',''],rows.map(r=>[esc(r.name),esc(r.job),esc(r.email||r.phone),esc(r.active||'Ativo'),editBtn(kind,r)]));
 return '';
}
function dashboard(){
 const orders=data.orders||[],stock=data.stock||[],open=orders.filter(o=>!['Concluída','Cancelada'].includes(o.status)),todayOrders=orders.filter(o=>o.date===today());
 const first=user.name.split(' ')[0];
 const stats=[['orders','OS em aberto',open.length,'Acompanhe os atendimentos pendentes'],['clients','Clientes atendidos',(data.clients||[]).length,'Cadastros e histórico centralizados'],['equipment','Equipamentos',(data.equipment||[]).length,'Inventário por unidade e sala'],['stock','Atenção ao estoque',stock.filter(s=>s.quantity<=s.minimum).length,'Itens no mínimo ou abaixo dele']].filter(([m])=>can(m));
 const actions=[['orders','Nova ordem de serviço','Registre um atendimento'],['clients','Cadastrar cliente','Organize os dados de contato'],['equipment','Inventariar equipamento','Marca, série, unidade e sala']].filter(([m])=>can(m,true));
 return `<section class="hero"><div><span class="eyebrow">Sua central de operações</span><h2>Olá, ${esc(first)}.<br><span>Vamos colocar o dia em ordem.</span></h2><p>Uma visão clara dos atendimentos e dos próximos passos da Pioneiro.</p><div class="hero-meta"><span>${todayOrders.length} atendimento${todayOrders.length===1?'':'s'} hoje</span><span>Dados atualizados às ${lastSync}</span></div></div>${can('reports')?`<div class="hero-report">${icon('reports')}<strong>Transforme sua operação em resultados.</strong><span>Relatórios diários, semanais e mensais em poucos cliques.</span><button class="light-button" data-nav="reports">Gerar relatório ${icon('arrow')}</button></div>`:''}</section><section class="grid stat-grid">${stats.map(([m,title,n,caption])=>`<button class="card stat" data-nav="${m}"><div class="stat-top"><span>${title}</span><i>${icon(m)}</i></div><strong>${n}</strong><span class="stat-caption">${caption}</span></button>`).join('')}</section><section class="quick-grid">${actions.map(([m,title,caption])=>`<button class="quick-action" data-new="${m}"><i>${icon('plus')}</i><span><strong>${title}</strong><small>${caption}</small></span>${icon('arrow')}</button>`).join('')}</section><div class="dashboard-columns"><section class="card orders-card"><div class="section-heading"><div><span class="eyebrow">Rotina de atendimento</span><h2>Ordens de serviço recentes</h2></div>${can('orders')?'<button class="text-button" data-nav="orders">Consultar por empresa</button>':''}</div>${can('orders')?'<p class="muted">Escolha uma empresa em Ordens de serviço para ver o histórico.</p>':'<div class="empty">Os módulos disponíveis seguem as permissões do seu acesso.</div>'}</section><section class="card operation-card"><span class="eyebrow">Atenção na operação</span><h2>Próximos passos</h2>${can('orders')?`<div class="operation-item"><i>${icon('orders')}</i><div><strong>${open.filter(o=>o.status==='Aguardando peça').length} aguardando peça</strong><p>Confira as OS que dependem de materiais.</p></div></div>`:''}${can('stock')?`<div class="operation-item"><i>${icon('stock')}</i><div><strong>${stock.filter(s=>s.quantity<=s.minimum).length} itens para reposição</strong><p>Revise o estoque antes dos atendimentos.</p></div></div>`:''}<div class="operation-note">${icon('equipment')}<p>Cada cliente tem seu próprio histórico, com equipamentos organizados por unidade e consultório.</p></div>${can('reports')?'<button class="outline-button" data-nav="reports">Abrir gerador de relatórios</button>':''}</section></div>`;
}
async function openClient(id,tab='summary'){clientId=Number(id);clientTab=tab;view='client';await loadDocs();render();}
async function loadDocs(){data.documents=can('documents')?await api('documents?client_id='+clientId):[];}
function clientPage(){
 const c=data.clients.find(c=>c.id===clientId);if(!c)return '<p>Cliente não encontrado.</p>';
 const tabs={summary:'Cadastro',equipment:'Equipamentos',orders:'Ordens de serviço',preventive:'Preventivas',withdrawals:'Retiradas',purchase_orders:'Compras',documents:'Documentos',contracts:'Contratos',finance:'Financeiro'};
 const visible=Object.entries(tabs).filter(([k])=>k==='summary'||can(k));
 let content='';
 if(clientTab==='summary')content=`<div class="grid">${[['Documento',c.document],['Contato',c.contact],['Telefone',c.phone],['E-mail',c.email],['Endereço',c.address],['Contrato / licitação',c.contract]].map(([a,b])=>`<div><p class="muted">${a}</p><strong>${esc(b||'—')}</strong></div>`).join('')}</div><p>${esc(c.notes)}</p>${editBtn('clients',c)}`;
 else if(clientTab==='documents')content=`<p class="muted">Envie fotos de notas fiscais, PDFs e registros técnicos. Notas fiscais exigem acesso ao financeiro.</p>${can('documents',true)?`<form id="upload-form"><label for="category">Tipo de documento</label><select id="category"><option value="technical">Registro técnico</option>${can('finance',true)?'<option value="fiscal">Nota fiscal / financeiro</option>':''}</select><label for="upload-file">Arquivo (até 15 MB)</label><input id="upload-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required><div class="actions"><button class="primary">Guardar documento</button></div></form>`:''}${table(['Arquivo','Categoria','Enviado em',''],(data.documents||[]).map(d=>[esc(d.name),d.category==='fiscal'?'Fiscal':'Técnico',esc(d.created.slice(0,10)),`<button data-download="${d.id}">Baixar</button> ${deleteButton('documents',d)}`]))}`;
 else if(clientTab==='finance')content=financePage();
 else if(clientTab==='contracts')content=contractPage(c);
 else {
  const rows=(data[clientTab]||[]).filter(r=>r.client_id===clientId);
  const add=can(clientTab,true)?`<div class="actions"><button class="primary" data-new="${clientTab}">+ Adicionar</button></div>`:'';
  content=clientTab==='orders'?add+orderStatusTabs(clientId)+list('orders',ordersForTab(clientId,rows)):add+list(clientTab,rows);
 }
 return `<button class="no-print" data-nav="clients">← Todos os clientes</button><h1>${esc(c.name)}</h1><p class="muted">${esc(c.contract||'Cadastro e histórico de atendimento')}</p><div class="tabs">${visible.map(([k,v])=>`<button data-tab="${k}" class="${clientTab===k?'active':''}">${v}</button>`).join('')}</div>${['orders','preventive'].includes(clientTab)&&monthlyReportAllowed()?'<div class="actions"><button id="client-monthly-report">Relatório de serviços para enviar com a nota</button></div>':''}<section class="card">${content}</section>`;
}
const reportKinds={orders:'Ordens de serviço',monthly_service:'Relatório mensal de serviços',finance:'Financeiro',equipment:'Inventário dos clientes',stock:'Posição de estoque',full:'Relatório gerencial completo'};
let reportDraft={kind:'orders',start:today(),end:today(),client_id:'',technician:'',status:''};
function reportRows(kind,r){
 const names=new Map((r.clients||data.clients||[]).map(c=>[c.id,c.name]));
 if(kind==='orders')return {columns:['OS / data','Cliente / local','Equipamento','Técnico / situação','Defeito relatado','Serviços executados','Peças trocadas'],rows:(r.orders||[]).map(o=>[
  [num(o),humanDate(o.date),o.type].filter(Boolean).join('\n'),[names.get(o.client_id)||'—',serviceLocation(o)].join('\n'),
  serviceEquipment(o.equipment_name,o),[o.technician,o.status].filter(Boolean).join('\n'),o.issue,o.services||'—',o.parts_replaced||'—'
 ])};
 if(kind==='finance')return {columns:['Operação','Pagamento','Empresa','Descrição','Categoria','Valor','Custo venda','Situação'],rows:(r.finance||[]).map(o=>[
  humanDate(o.date),o.payment_date?humanDate(o.payment_date):'—',names.get(o.client_id)||financeClientName(o.client_id),
  [o.description,o.equipment,o.counterparty,o.reference].filter(Boolean).join(' · '),o.category_label||o.type,
  (o.type==='Despesa'?'−':'')+money(o.amount_cents),o.cost_cents==null?'—':money(o.cost_cents),o.status
 ])};
 if(kind==='equipment')return {columns:['Cliente','Unidade','Sala','Equipamento','Marca','Modelo','Número de série','Patrimônio','Situação'],rows:(r.equipment||[]).map(o=>[names.get(o.client_id)||'—',o.unit,o.room,o.name,o.brand,o.model||'—',o.serial,o.asset_tag||'—',o.status||'—'])};
 return {columns:['Material','Código','Saldo','Unidade','Estoque mínimo','Reposição'],rows:(r.stock||[]).map(o=>[o.name,o.sku,o.quantity,o.unit||'un.',o.minimum,o.quantity<=o.minimum?'Repor':'Regular'])};
}
function bindReportKind(){
 const kind=$('#kind'),client=$('#report-client');
 function update(resetPeriod=false){
  const monthly=kind.value==='monthly_service';
  client.required=monthly;
  client.options[0].textContent=monthly?'Selecione a empresa':'Todos os clientes';
  for(const id of ['#report-technician','#report-status']){
   $(id).disabled=monthly;
   $(id).closest('div').hidden=monthly;
  }
  for(const shortcut of ['day','week'])$('[data-period="'+shortcut+'"]').hidden=monthly;
  if(monthly&&resetPeriod){
   const period=financeMonth(true);
   $('#start').value=period.start;
   $('#end').value=period.end;
  }
 }
 kind.onchange=()=>update(true);
 update();
}
function reportSection(kind,r){const v=reportRows(kind,r);return `<section class="report-section"><h3>${reportKinds[kind]}</h3>${kind==='finance'&&r.finance_totals?financeIncomplete(r.finance_totals)+table(['Indicador','Valor'],financeResultRows(r.finance_totals).map(([label,value])=>[label,money(value)])):''}${table(v.columns,v.rows.map(row=>row.map(esc)))}</section>`;}
function reportsPage(){
 const available=Object.keys(reportKinds).filter(k=>k==='monthly_service'?monthlyReportAllowed():k==='full'||can(k));if(!available.includes(reportDraft.kind))reportDraft.kind=available[0];
 const technicians=[...new Set((data.orders||[]).map(o=>o.technician).filter(Boolean))].sort();
 const summary=report?`<div class="report-result-heading"><div><span class="eyebrow">Documento gerado</span><h2>${reportKinds[report.kind||reportDraft.kind]}</h2><p class="muted">${humanDate(report.start)} a ${humanDate(report.end)} · ${esc(report.client_id?recordName('clients',report.client_id):'Todos os clientes')}</p></div><div class="actions no-print"><button id="export-csv">${icon('download')} Exportar Excel (CSV)</button><button class="primary" id="print">${icon('reports')} Gerar PDF / imprimir</button></div></div>`:'';
 const kind=report?.kind||reportDraft.kind;
 const metrics=!report?[]:kind==='monthly_service'?monthlyReportMetrics(report):kind==='equipment'?[['Equipamentos',(report.equipment||[]).length],['Unidades',new Set((report.equipment||[]).map(x=>x.unit)).size],['Salas',new Set((report.equipment||[]).map(x=>x.client_id+':'+x.unit+':'+x.room)).size]]:kind==='stock'?[['Itens cadastrados',(report.stock||[]).length],['Itens para reposição',(report.stock||[]).filter(x=>x.quantity<=x.minimum).length],['Saldo em unidades',(report.stock||[]).reduce((a,x)=>a+x.quantity,0)]]:kind==='finance'?[['Recebido',money(report.received_cents)],['Despesas pagas',money(report.paid_cents)],['Saldo do período',money((report.received_cents||0)-(report.paid_cents||0))],['Lançamentos',(report.finance||[]).length]]:[['Atendimentos',report.total],['OS concluídas',report.completed],...(report.finance?[['Recebido',money(report.received_cents)],['Despesas pagas',money(report.paid_cents)]]:[])];
 return `<div class="report-intro no-print"><div><span class="eyebrow">Informação para decidir</span><h2>O relatório certo para cada momento.</h2><p>Selecione os dados, escolha o período e gere um documento com a identidade da Pioneiro.</p></div><div class="report-frequency"><span>Diário</span><span>Semanal</span><span>Mensal</span></div></div><section class="card no-print report-builder"><form id="report-form"><div class="form-grid report-filter-grid"><div><label for="kind">Tipo de relatório</label><select id="kind" name="kind">${available.map(k=>`<option value="${k}" ${k===reportDraft.kind?'selected':''}>${reportKinds[k]}</option>`).join('')}</select></div><div><label for="report-client">Cliente</label><select id="report-client" name="client_id"><option value="">Todos os clientes</option>${(data.clients||[]).map(c=>`<option value="${c.id}" ${String(c.id)===String(reportDraft.client_id)?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div><label for="start">Data inicial</label><input id="start" name="start" type="date" required value="${reportDraft.start}"></div><div><label for="end">Data final</label><input id="end" name="end" type="date" required value="${reportDraft.end}"></div><div><label for="report-technician">Técnico (ordens de serviço)</label><select id="report-technician" name="technician"><option value="">Todos os técnicos</option>${technicians.map(t=>`<option ${t===reportDraft.technician?'selected':''}>${esc(t)}</option>`).join('')}</select></div><div><label for="report-status">Situação da OS</label><select id="report-status" name="status"><option value="">Todas as situações</option>${['Aberta','Em andamento','Aguardando peça','Concluída','Cancelada'].map(v=>`<option ${v===reportDraft.status?'selected':''}>${v}</option>`).join('')}</select></div></div><div class="report-builder-bottom"><div class="period-buttons"><span>Período rápido</span><div class="actions"><button type="button" data-period="day">Hoje</button><button type="button" data-period="week">Esta semana</button><button type="button" data-period="month">Este mês</button><button type="button" data-period="previous-month">Mês anterior</button></div></div><button class="primary report-generate" type="submit">${icon('reports')} Gerar relatório</button></div><p class="muted report-disclaimer">Serviços e lançamentos financeiros seguem o período selecionado. Inventário e estoque mostram a posição atual. Valores financeiros respeitam as permissões do seu acesso.</p></form></section>${report?`<article class="card report-document"><div class="print-only report-letterhead"><img src="logo-oficial.jpg" alt="Pioneiro Médico & Odonto"><div><strong>Pioneiro Médico & Odonto</strong><span>Relatório de gestão</span></div></div>${summary}<div class="report-metrics">${metrics.map(([a,b])=>`<div><span>${a}</span><strong>${b??0}</strong></div>`).join('')}</div>${kind==='monthly_service'?monthlyReportHTML(report):''}${(kind==='orders'||kind==='full')?reportSection('orders',report):''}${(kind==='finance'||kind==='full')&&report.finance?reportSection('finance',report):''}${(kind==='equipment'||kind==='full')&&report.equipment?reportSection('equipment',report):''}${(kind==='stock'||kind==='full')&&report.stock?reportSection('stock',report):''}${(kind==='orders'||kind==='full')&&report.by_day?.length?`<section class="report-section"><h3>Atendimentos por dia</h3>${table(['Data','Atendimentos','Concluídos'],report.by_day.map(d=>[humanDate(d.date),d.total,d.completed]))}</section>`:''}<footer class="report-footer">Gerado por ${esc(user.name)} em ${new Date().toLocaleString('pt-BR')} · Pioneiro Médico & Odonto</footer></article>`:`<div class="report-empty"><i>${icon('reports')}</i><h3>Seu próximo relatório começa aqui.</h3><p>Use os filtros acima. O documento aparece nesta área, pronto para exportar ou imprimir.</p></div>`}`;
}
async function previewReport(){
 const kind=report.kind||reportDraft.kind;
 const kinds=kind==='full'?['orders','finance','equipment','stock'].filter(key=>report[key]):[kind];
 const monthly=kind==='monthly_service';
 const blocks=monthly?monthlyReportSections(report).map(section=>({type:'table',compact:true,widths:[20,13,20,28,19],...section})):kinds.map(key=>({
  type:'table',title:reportKinds[key],compact:true,
  ...(key==='orders'?{widths:[15,15,15,12,13,17,13]}:{}),...reportRows(key,report)
 }));
 if(monthly)blocks.unshift({type:'text',title:'Resumo do período',text:monthlyReportMetrics(report).map(([label,value])=>label+': '+value).join('\n')});
 if(kinds.includes('orders'))blocks.unshift({type:'total',label:'Atendimentos · OS concluídas',
  value:report.total+' · '+report.completed});
 if(kinds.includes('finance')&&report.finance_totals)blocks.unshift({type:'table',title:'Resumo financeiro',
  columns:['Indicador','Valor'],rows:financeResultRows(report.finance_totals).map(([label,value])=>[label,money(value)])});
 if((kind==='orders'||kind==='full')&&report.by_day?.length){
  blocks.push({type:'table',title:'Atendimentos por dia',columns:['Data','Atendimentos','Concluídos'],
   rows:report.by_day.map(day=>[humanDate(day.date),day.total,day.completed])});
 }
 await PioneiroDocuments.open({title:reportKinds[kind],number:'Pioneiro-'+kind+'-'+report.start+'-'+report.end,
  date:today().split('-').reverse().join('/'),meta:[['Período',humanDate(report.start)+' a '+humanDate(report.end),'wide'],
  ['Responsável',user.name],['Cliente',report.client_id?recordName('clients',report.client_id):'Todos os clientes','full'],
  ...(report.technician?[['Técnico',report.technician]]:[]),...(report.status?[['Situação',report.status]]:[])],
  blocks,signatures:[],footer:monthly?'Demonstrativo de serviços executados · Anexo à nota de pagamento':'Relatório de gestão'});
}
function exportReport(){
 const kind=report.kind||reportDraft.kind,sections=kind==='full'?['orders','finance','equipment','stock'].filter(k=>k==='orders'||report[k]):[kind];
 const csvCell=v=>{let value=String(v??'');if(/^[=+\-@\t\r]/.test(value))value="'"+value;return '"'+value.replace(/"/g,'""')+'"';};
 const lines=[['Pioneiro Médico & Odonto'],[reportKinds[kind]],[humanDate(report.start)+' a '+humanDate(report.end)],[]];
 for(const section of sections){
  if(section==='monthly_service'){
   lines.push(['Cliente',recordName('clients',report.client_id)]);
   for(const part of monthlyReportSections(report))lines.push([part.title],part.columns,...part.rows,[]);
   continue;
  }
  const v=reportRows(section,report);
  if(section==='finance'&&report.finance_totals)lines.push(['Resumo financeiro'],['Indicador','Valor'],...financeResultRows(report.finance_totals).map(([label,value])=>[label,money(value)]),[]);
  lines.push([reportKinds[section]],v.columns,...v.rows,[]);
 }
 const blob=new Blob(['\ufeff'+lines.map(row=>row.map(csvCell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`Pioneiro-${kind}-${report.start}-${report.end}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function myAccount(){
 dialog('Meu acesso',`<form id="account-form"><div class="account-heading"><span class="user-avatar">${esc(user.name.split(' ').map(x=>x[0]).slice(0,2).join(''))}</span><div><h3>${esc(user.name)}</h3><p class="muted">Usuário: ${esc(user.username)}</p></div></div><label for="new-password">Nova senha (mínimo de 8 caracteres)</label><input id="new-password" type="password" name="new_password" autocomplete="new-password" minlength="8" maxlength="128" required><label for="confirm-password">Confirmar nova senha</label><input id="confirm-password" type="password" autocomplete="new-password" minlength="8" required><p class="error" id="account-error"></p><div class="actions"><button class="primary">Salvar minha senha</button></div></form>`);
 $('#account-form').onsubmit=async e=>{e.preventDefault();if($('#new-password').value!==$('#confirm-password').value){$('#account-error').textContent='As senhas precisam ser iguais.';return;}e.submitter.disabled=true;try{await api('account',{method:'POST',body:{new_password:$('#new-password').value}});$('#modal').close();toast('Sua senha foi alterada. Este dispositivo continua conectado.');}catch(err){$('#account-error').textContent=err.message;}finally{e.submitter.disabled=false;}};
}
function listingRows(kind){
 const rows=data[kind]||[];
 if(!(kind in companyFilters))return rows;
 const filtered=rows.filter(row=>String(row.client_id)===companyFilters[kind]);
 return kind==='orders'?ordersForTab(companyFilters.orders,filtered):filtered;
}
function modulePage(kind){
 const scoped=kind in companyFilters;
 const selector=scoped?`<div><label for="company-filter">Empresa</label>
  <select id="company-filter"><option value="">Selecione uma empresa</option>
  ${(data.clients||[]).map(client=>`<option value="${client.id}" ${String(client.id)===companyFilters[kind]?'selected':''}>${esc(client.name)}</option>`).join('')}</select></div>`:'';
 const help={stock:'Peças e materiais da Pioneiro. Registre entradas, saídas e saldo para os atendimentos.',
  sales_inventory:'Produtos destinados à venda, com custo, preço, fornecedor e garantia.'};
 return `<div class="card module-card"><h2>${labels[kind]}</h2>
 ${help[kind]?`<p class="muted">${help[kind]}</p>`:''}<div class="list-tools">${selector}
 <input class="search" id="search" aria-label="Buscar registros" placeholder="Buscar neste módulo." ${scoped&&!companyFilters[kind]?'disabled':''}></div>
 ${kind==='orders'&&companyFilters.orders?orderStatusTabs(companyFilters.orders):''}
 <div id="listing">${scoped&&!companyFilters[kind]?'<p class="empty">Escolha a empresa para ver os registros.</p>':list(kind,listingRows(kind))}</div>
 ${scoped&&companyFilters[kind]?'<button id="company-central">Abrir aba da empresa</button>':''}</div>`;
}
function render(){
 const nav=Object.keys(labels).filter(k=>k==='dashboard'||can(k));
 const groups=[['OPERAÇÃO',['dashboard','orders','clients','equipment','stock']],['DOCUMENTOS',['purchase_orders','preventive','withdrawals','sales_inventory']],['GESTÃO',['reports','finance','employees']],['ADMINISTRAÇÃO',['users','trash','system']]];
 const navigation=groups.map(([label,items])=>{items=items.filter(k=>nav.includes(k));return items.length?`<div class="nav-group"><span>${label}</span>${items.map(k=>`<button data-nav="${k}" class="${view===k||(view==='client'&&k==='clients')?'active':''}">${icon(k)}<span>${labels[k]}</span></button>`).join('')}</div>`:'';}).join('');
 let content=view==='dashboard'?dashboard():view==='client'?clientPage():view==='finance'?financePage():view==='reports'?reportsPage():view==='users'?usersPage():view==='trash'?trashPage():view==='system'?systemPage():modulePage(view);
 const initials=user.name.split(' ').map(x=>x[0]).slice(0,2).join('');
 $('#app').innerHTML=`<div class="shell"><aside>${brand()}<nav>${navigation}</nav><footer><span class="footer-brand">Pioneiro Médico & Odonto</span><span>Seu atendimento. Nossa organização.</span><small>HUB · VERSÃO 3.8</small></footer></aside><div class="workspace"><header><div class="breadcrumb">Gestão Pioneiro <span>/</span> <strong>${view==='client'?'Central do cliente':labels[view]}</strong></div><div class="header-tools"><button id="theme-toggle" type="button">Modo escuro</button><button class="refresh-button" id="refresh">${icon('refresh')}<span>Atualizar dados</span></button><button id="install" ${installPrompt?'':'hidden'}>Instalar app</button><div class="user-menu"><button id="my-account"><span class="user-avatar">${esc(initials)}</span><span><strong>${esc(user.name)}</strong><small>${isTI()?'ADM/TI':user.role==='admin'?(user.name.includes('Flávio')?'Diretor':'Administrador'):'Equipe Pioneiro'}</small></span></button><button class="text-button" id="logout">Sair</button></div></div></header><main><div class="page-head"><div><span class="eyebrow">Pioneiro Médico & Odonto</span><h1>${view==='client'?'Central do cliente':labels[view]}</h1></div>${FIELDS[view]&&can(view,true)?`<button class="primary" data-new="${view}">${icon('plus')} ${view==='orders'?'Nova ordem de serviço':'Novo cadastro'}</button>`:''}</div>${content}</main><div class="workspace-footer">Pioneiro Médico & Odonto<span>Última atualização: ${lastSync}</span></div></div></div>`;
 bind();
}
const FIELDS={purchase_orders:[],preventive:[],withdrawals:[],sales_inventory:[],
 clients:[['name','Nome / razão social','text',true],['document','CPF / CNPJ'],['contact','Responsável'],['phone','Telefone'],['email','E-mail','email'],['address','Endereço'],['contract','Contrato / licitação'],['notes','Observações','textarea']],
 equipment:[['client_id','Cliente','clients',true],['unit','Unidade','text',true],['room','Sala / consultório','text',true],['name','Equipamento','text',true],['brand','Marca','text',true],['model','Modelo'],['serial','Número de série','text',true],['asset_tag','Patrimônio'],['status','Situação',['Em uso','Em manutenção','Inativo']],['notes','Observações','textarea']],
 orders:[['client_id','Cliente','clients',true],['equipment_id','Equipamento cadastrado','equipment'],['equipment_name','Equipamento (se não cadastrado)'],['brand','Marca'],['model','Modelo'],['serial','Número de série'],['unit','Unidade ou unidade móvel'],['room','Consultório / sala'],['technician','Técnico responsável'],['date','Data do atendimento','date',true],['type','Tipo',['Corretiva','Preventiva','Instalação','Visita técnica']],['status','Situação',['Aberta','Em andamento','Aguardando peça','Concluída','Cancelada'],true],['issue','Defeito relatado','textarea',true],['condition','Condição do equipamento','textarea'],['services','Serviços executados','textarea'],['parts_replaced','Peças efetivamente trocadas','textarea'],['notes','Observações','textarea']],
 stock:[['name','Peça / material','text',true],['sku','Código único','text',true],['unit','Unidade de medida'],['minimum','Estoque mínimo','number']],
 movements:[['stock_id','Item do estoque','stock',true],['quantity','Quantidade (+ entrada / − saída)','number',true],['reason','Motivo','text',true],['order_id','OS vinculada','orders']],
 employees:[['name','Nome completo','text',true],['job','Cargo'],['email','E-mail','email'],['phone','Telefone'],['active','Situação',['Ativo','Inativo']]]
};
function dialog(title,html){$('#modal').classList.remove('business-modal','document-modal');$('#modal').innerHTML=`<div class="row"><h2>${esc(title)}</h2><button id="close-modal" aria-label="Fechar">×</button></div>${html}`;$('#close-modal').onclick=()=>$('#modal').close();$('#modal').showModal();}
function form(kind,r={},options={}){
 if(BUSINESS[kind])return openBusinessForm(kind,r);
 const defaults={date:today(),client_id:view==='client'?clientId:(companyFilters[kind]||''),minimum:0};r={...defaults,...r};
 const schema=options.financeFields||FIELDS[kind];
 const fields=schema.map(([key,label,type='text',required])=>{
  if(type==='finance-category'&&r.id&&!r.category)required=false;
  const value=r[key]??'', attrs=`id="field-${key}" name="${key}" ${required?'required':''}`;
  let input='';
  if(type==='finance-category'){
   input=`<select ${attrs}><option value="">${r.id&&!r.category?'Sem categoria · lançamento anterior':'Selecione a categoria'}</option>
    ${Object.entries(financeCategories).map(([id,[name]])=>`<option value="${id}" ${id===value?'selected':''}>${name}</option>`).join('')}</select>`;
  }else if(Array.isArray(type)||['clients','equipment','stock','orders'].includes(type)){
   const rows=data[type]||(type==='clients'&&kind==='finance'?financeView.clients:[]);
   const choices=Array.isArray(type)?type.map(v=>[v,v]):rows.map(x=>[x.id,type==='orders'?num(x):type==='equipment'?`${x.name} · ${x.brand} · ${x.serial}`:x.name]);
   const emptyLabel=type==='clients'&&kind==='finance'?'Sem cliente vinculado':'Selecione…';
   input=`<select ${attrs}>${Array.isArray(type)?'':`<option value="">${emptyLabel}</option>`}${choices.map(([id,label])=>`<option value="${esc(id)}" ${String(id)===String(value)?'selected':''} ${type==='equipment'?`data-client-id="${data.equipment.find(x=>x.id===id).client_id}"`:''}>${esc(label)}</option>`).join('')}</select>`;
  }else if(type==='textarea')input=`<textarea ${attrs} data-proofread lang="pt-BR" spellcheck="true">${esc(value)}</textarea>`;
  else {
   const monetary=type==='money'||type==='money-zero';
   input=`<input ${attrs} type="${monetary?'number':type}" ${['description','reason','job'].includes(key)?'data-proofread lang="pt-BR" spellcheck="true"':'spellcheck="false" autocorrect="off"'} ${monetary?`min="${type==='money-zero'?0:0.01}" step="0.01"`:''} ${type==='number'?'step="1"':''} value="${esc(monetary&&value!==''?Number(value)/100:value)}">`;
  }
  return `<div class="${type==='textarea'?'full':''}"><label for="field-${key}">${label}${required?' *':''}</label>${input}</div>`;
 }).join('');
 const newOrder=kind==='orders'&&!r.id;
 const photos=options.photos||[];
 dialog(newOrder?'Nova ordem de serviço':kind==='finance'?(r.id?'Editar lançamento':'Novo lançamento'):r.id?'Editar registro':'Adicionar registro',
  `<form id="record-form"><div class="form-grid">${fields}</div>
  ${newOrder?`<section class="order-photo-fields order-photos-inline"><h3>Fotos da OS <small>opcional</small></h3>${orderPhotoFields()}</section>`:''}
  <p class="error" id="form-error"></p><div class="actions"><button type="submit" class="primary">${newOrder?'Salvar OS':'Salvar registro'}</button></div></form>`);
 const panel=$('#record-form'),submit=panel.querySelector('[type=submit]'),error=$('#form-error');
 const photoEditor=newOrder?mountOrderPhotoFields(panel.querySelector('.order-photo-fields'),photos,{
  onBusy:value=>{submit.disabled=value;}
 }):null;
 const readFields=()=>{
  const values=new FormData(panel);
  return Object.fromEntries(schema.map(([field])=>[field,values.get(field)??'']));
 };
 if(kind==='orders'){
  const filterEquipment=()=>{const s=$('#field-equipment_id');for(const o of s.options)o.hidden=!!o.value&&o.dataset.clientId!==$('#field-client_id').value;if(s.selectedOptions[0]?.hidden)s.value='';};$('#field-client_id').onchange=filterEquipment;filterEquipment();
  if(r.order_company_id){
   const selector=$('#field-client_id');
   for(const option of selector.options)option.disabled=String(r.order_company_id)!==option.value;
  }
 }
 if(kind==='finance'){
  bindFinanceFields(r);
  if(options.clientScope)for(const option of $('#field-client_id').options)option.disabled=option.value!==String(options.clientScope);
 }
 if($('#field-client_id')&&can('clients',true)&&!options.clientScope){
  const add=document.createElement('button');add.type='button';add.className='text-button inline-new-client';add.textContent='Cadastrar novo cliente';$('#field-client_id').after(add);
  add.onclick=()=>{
   if(submitting||photoEditor?.busy)return;
   const draft={...r,...readFields()};
   if(kind==='finance')for(const field of ['amount_cents','cost_cents'])if(draft[field]!=='')draft[field]=Math.round(Number(draft[field])*100);
   $('#modal').close();
   form('clients',{}, {onSaved:saved=>form(kind,{...draft,client_id:saved.id},{...options,photos,creationKey:key})});
  };
 }
 let key=options.creationKey||crypto.randomUUID(),lastPayload='',submitting=false;
 panel.onsubmit=async event=>{
  event.preventDefault();
  if(submitting||photoEditor?.busy)return;
  submitting=submit.disabled=true;
  const saveLabel=submit.textContent;
  submit.textContent=newOrder?'Salvando OS…':'Salvando…';
  photoEditor?.setBusy(true);
  error.textContent='';
  const modal=$('#modal'),close=$('#close-modal');
  const preventClose=event=>event.preventDefault();
  close.disabled=true;
  modal.addEventListener('cancel',preventClose);
  let saved;
  try{
   await reviewFormText(panel);
   const body=readFields();
   if(kind==='orders'&&body.equipment_id){
    const eq=data.equipment?.find(x=>x.id===Number(body.equipment_id));
    if(eq)for(const [field,value] of Object.entries({equipment_name:eq.name,brand:eq.brand,model:eq.model,serial:eq.serial,unit:eq.unit,room:eq.room}))if(!body[field])body[field]=value||'';
   }
   if('amount_cents'in body)body.amount_cents=Math.round(Number(body.amount_cents)*100);
   if(kind==='finance')financePayload(body,r);
   if(newOrder&&photos.length)body.photos=photos;
   const payload=JSON.stringify(body);
   if(!newOrder&&lastPayload&&lastPayload!==payload)key=crypto.randomUUID();
   lastPayload=payload;
   saved=await api(kind+(r.id?'/'+r.id:''),{
    method:r.id?'PUT':'POST',body,headers:{'Idempotency-Key':key,...(r.id?{'If-Match':String(r.version)}:{})},
    ...(newOrder&&AbortSignal.timeout?{signal:AbortSignal.timeout(45000)}:{})
   });
  }catch(err){
   if(newOrder&&photos.length&&err.status===422&&err.message==='Campos não reconhecidos.'){
    error.textContent='Atualize o HUB no Debian para salvar a OS com as fotos no mesmo formulário.';
   }else if(newOrder&&!err.status){
    error.textContent='Não foi possível confirmar a gravação. Toque em Salvar OS novamente para tentar com os mesmos dados.';
   }else if(newOrder&&err.status===409&&err.message.startsWith('Identificador reutilizado')){
    error.textContent='Este envio já foi usado para salvar uma OS. Confira a lista antes de criar outra.';
   }else error.textContent=err.message;
  }finally{
   modal.removeEventListener('cancel',preventClose);
   close.disabled=false;
   if(!saved){
    submitting=submit.disabled=false;
    submit.textContent=saveLabel;
    photoEditor?.setBusy(false);
   }
  }
  if(!saved)return;
  modal.close();
  try{
   await refresh();
   toast(newOrder?(photos.length?'OS salva com as fotos.':'OS salva.'):'Registro salvo.');
   if(options.onSaved)options.onSaved(saved);
  }catch{
   toast(newOrder?`${num(saved)} salva. Atualize a lista para ver a ordem.`:'Registro salvo. Atualize a lista para ver a alteração.');
  }
 };
}
function showOS(id){return printServiceOrder(data.orders.find(x=>x.id===id));}
function usersPage(){return `<div class="card"><div class="row"><h2>Logins e permissões</h2><div class="actions">${isTI()?'<button id="edit-permissions">Ajustar permissões</button><button class="primary" id="new-user">+ Criar acesso</button>':''}</div></div><p class="muted">Cada pessoa usa seu próprio login. O acesso financeiro depende de permissão explícita.</p><div id="users-list"></div></div>`;}
async function editPermissions(){
 const users=(await api('users')).filter(u=>u.role!=='ti');
 if(!users.length){toast('Crie primeiro um acesso da equipe.');return;}
 const modules=Object.keys(labels).filter(m=>!['dashboard','users','trash','system'].includes(m)).concat('documents','access_control');
 dialog('Permissões de acesso',`<form id="permission-form"><label for="permission-user">Funcionário</label><select id="permission-user">${users.map(u=>`<option value="${u.id}">${esc(u.name)} · ${esc(u.username)}</option>`).join('')}</select><h3>Módulos liberados</h3><div class="permissions"><strong>Módulo</strong><strong>Ler</strong><strong>Gravar</strong>${modules.map(m=>`<span>${labels[m]||(m==='access_control'?'Revogar ou excluir acessos':'Documentos')}</span><input type="checkbox" aria-label="Ler ${m}" data-perm="${m}" value="read"><input type="checkbox" aria-label="Gravar ${m}" data-perm="${m}" value="write">`).join('')}</div><p class="muted">Alterar permissões encerra as sessões desse usuário. Ele deverá entrar novamente.</p><div class="actions"><button class="primary">Salvar permissões</button></div></form>`);
 const load=()=>{const u=users.find(u=>u.id===Number($('#permission-user').value));document.querySelectorAll('[data-perm]').forEach(x=>x.checked=(u.permissions[x.dataset.perm]||[]).includes(x.value));};$('#permission-user').onchange=load;load();
 $('#permission-form').onsubmit=guard(async e=>{e.preventDefault();const permissions={};document.querySelectorAll('[data-perm]:checked').forEach(x=>(permissions[x.dataset.perm]||=[]).push(x.value));for(const p of Object.values(permissions))if(p.includes('write')&&!p.includes('read'))p.push('read');if(permissions.orders||permissions.equipment)permissions.clients||=['read'];if(permissions.reports){permissions.orders||=['read'];permissions.clients||=['read'];}fixBusinessPermissions(permissions);await api('users/'+$('#permission-user').value,{method:'PUT',body:{permissions}});$('#modal').close();toast('Permissões atualizadas.');});
}
async function loadUsers(){
 const users=await api('users'),list=$('#users-list');
 if(!list)return;
 const writable=can('users',true);
 list.innerHTML=table(['Nome','Usuário','Perfil','Situação','Ações'],users.map(account=>{
  const allow=writable&&account.role!=='ti'&&account.id!==user.id;
  return [esc(account.name),esc(account.username),{ti:'ADM/TI',admin:'Administrador',staff:'Equipe'}[account.role],
   account.active?'Ativo':'Inativo',allow?`<div class="row-actions">
   <button data-access="active" data-id="${account.id}">${account.active?'Bloquear acesso':'Liberar acesso'}</button>
   <button data-access="password" data-id="${account.id}">Redefinir senha</button>
   <button data-access="revoke" data-id="${account.id}">Encerrar sessões</button>
   <button data-access="delete" data-id="${account.id}" class="danger-text">Excluir conta</button>
   </div>`:''];
 }));
 list.querySelectorAll('[data-access]').forEach(button=>button.onclick=()=>{
  const account=users.find(entry=>entry.id===Number(button.dataset.id));
  const action=button.dataset.access;
  if(action==='password'){
   dialog('Redefinir senha','<form id="reset-form"><label for="reset-password">Nova senha</label><input id="reset-password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required><div class="actions"><button class="primary">Salvar senha</button></div></form>');
   $('#reset-form').onsubmit=guard(async event=>{
    event.preventDefault();
    event.submitter.disabled=true;
    try{
     await api('users/'+account.id,{method:'PUT',body:{password:$('#reset-password').value}});
     $('#modal').close();toast('Senha redefinida. As sessões anteriores foram encerradas.');
    }finally{event.submitter.disabled=false;}
   });
   return;
  }
  const labels={active:account.active?'Bloquear acesso':'Liberar acesso',revoke:'Encerrar sessões',delete:'Excluir conta'};
  const detail={active:account.active?'Encerra as sessões e impede um novo login.':'Permite que a pessoa volte a entrar.',
   revoke:'Encerra as sessões abertas. A pessoa ainda pode entrar novamente.',delete:'Remove esse login da lista e bloqueia novas entradas. O histórico de autoria será preservado.'};
  confirmSystemAction(labels[action],`${esc(account.name)}. ${detail[action]}`,async()=>{
   const url='users/'+account.id;
   if(action==='active')await api(url,{method:'PUT',body:{active:account.active?0:1}});
   if(action==='revoke')await api(url+'/revoke',{method:'POST'});
   if(action==='delete')await api(url,{method:'DELETE'});
  },loadUsers);
 });
}
function newUser(){
 const modules=Object.keys(labels).filter(m=>!['dashboard','users','trash','system'].includes(m)).concat('documents','access_control');
 dialog('Criar acesso individual',`<form id="user-form"><div class="form-grid"><div><label for="u-name">Nome</label><input id="u-name" name="name" required></div><div><label for="u-username">Usuário</label><input id="u-username" name="username" autocomplete="off" required></div><div><label for="u-password">Senha (mínimo 8 caracteres)</label><input id="u-password" type="password" name="password" autocomplete="new-password" minlength="8" required></div><div><label for="u-role">Perfil</label><select id="u-role" name="role"><option value="staff">Equipe — acesso por módulo</option><option value="admin">Administrador — acesso total</option></select></div><div><label for="u-employee">Vincular funcionário</label><select id="u-employee" name="employee_id"><option value="">Sem vínculo</option>${(data.employees||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div></div><h3>Permissões para a equipe</h3><div class="permissions"><strong>Módulo</strong><strong>Ler</strong><strong>Gravar</strong>${modules.map(m=>`<span>${labels[m]||(m==='access_control'?'Revogar ou excluir acessos':'Documentos')}</span><input type="checkbox" aria-label="Ler ${labels[m]||m}" data-perm="${m}" value="read"><input type="checkbox" aria-label="Gravar ${labels[m]||m}" data-perm="${m}" value="write">`).join('')}</div><p class="muted">Inventário e OS precisam de leitura em Clientes. Relatórios precisam de leitura em OS. Documentos fiscais também exigem Financeiro.</p><p class="error" id="user-error"></p><div class="actions"><button class="primary">Criar acesso</button></div></form>`);
 $('#user-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const body=Object.fromEntries(new FormData(e.target));body.permissions={};document.querySelectorAll('[data-perm]:checked').forEach(x=>{(body.permissions[x.dataset.perm]||=[]).push(x.value);});for(const p of Object.values(body.permissions))if(p.includes('write')&&!p.includes('read'))p.push('read');if(body.permissions.orders||body.permissions.equipment)body.permissions.clients||=['read'];if(body.permissions.reports){body.permissions.orders||=['read'];body.permissions.clients||=['read'];}fixBusinessPermissions(body.permissions);await api('users',{method:'POST',body});$('#modal').close();await loadUsers();toast('Acesso criado.');}catch(err){$('#user-error').textContent=err.message;}finally{e.submitter.disabled=false;}};
}
function bindOrderPhotoButtons(scope=document){
 scope.querySelectorAll('[data-os-photos]').forEach(button=>button.onclick=guard(()=>editOrderPhotos(Number(button.dataset.osPhotos))));
}
function bindOrderStatus(scope=document){
 scope.querySelectorAll('[data-order-tab]').forEach(button=>button.onclick=()=>{
  orderTabs.set(Number(button.dataset.companyId),button.dataset.orderTab);
  render();
 });
 scope.querySelectorAll('[data-order-status]').forEach(select=>select.onchange=async()=>{
  const order=(data.orders||[]).find(row=>row.id===Number(select.dataset.orderStatus));
  if(!order||select.disabled||select.value===order.status)return;
  const newStatus=select.value;
  select.disabled=true;
  try{
   const updated=await api('orders/'+order.id+'/status',{method:'PUT',body:{status:newStatus},headers:{
    'Idempotency-Key':crypto.randomUUID(),'If-Match':String(order.version)
   }});
   const cached=(data.orders||[]).find(row=>row.id===updated.id);
   if(cached&&cached.version<=updated.version)Object.assign(cached,updated);
   const current=view==='orders'?Number(companyFilters.orders):view==='client'&&clientTab==='orders'?clientId:null;
   if(current===updated.client_id){
    if(orderTabs.get(current))orderTabs.set(current,newStatus);
    render();
   }
   toast('Situação da '+num(updated)+' atualizada.'+(updated.document_status&&updated.document_status!==updated.status?' O PDF assinado foi preservado.':''));
  }catch(error){
   select.value=order.status;
   if(error.status===409)await refresh().catch(()=>{});
   toast(error.status===404?'Atualize o HUB no Debian para mudar a situação pela lista.':error.message);
  }finally{select.disabled=false;}
 });
}
function bind(){
 bindOrderPhotoButtons();
 bindOrderStatus();
 document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=guard(async()=>{view=b.dataset.nav;clientId=null;report=null;render();}));
 document.querySelectorAll('[data-new]').forEach(b=>b.onclick=()=>form(b.dataset.new));
 document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>form(b.dataset.edit,data[b.dataset.edit].find(r=>r.id===Number(b.dataset.id))));
 document.querySelectorAll('[data-client]').forEach(b=>b.onclick=guard(()=>openClient(b.dataset.client)));
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=guard(async()=>{clientTab=b.dataset.tab;if(clientTab==='documents')await loadDocs();render();}));
 document.querySelectorAll('[data-os]').forEach(b=>b.onclick=guard(()=>showOS(Number(b.dataset.os))));
 document.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>form('movements',{stock_id:b.dataset.move}));
 document.querySelectorAll('[data-download]').forEach(b=>b.onclick=guard(async()=>{const doc=data.documents.find(d=>d.id===Number(b.dataset.download));const blob=await api('documents/'+doc.id,{binary:true});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=doc.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}));
 $('#refresh').onclick=guard(async()=>{const b=$('#refresh');b.disabled=true;try{if(view==='client')await loadDocs();if(view==='reports'&&report)report=await api('reports?'+new URLSearchParams(reportDraft));await refresh();toast('Dados atualizados.');}finally{b.disabled=false;}});
 $('#my-account').onclick=myAccount;
 $('#logout').onclick=guard(async()=>{await api('logout',{method:'POST'});token='';user=null;data={};report=null;view='dashboard';sessionStorage.removeItem('pioneiro_token');localStorage.removeItem('pioneiro_token');login();});
 $('#install').onclick=guard(async()=>{await installPrompt.prompt();installPrompt=null;$('#install').hidden=true;});
 const selector=$('#company-filter');
 if(selector)selector.onchange=()=>{companyFilters[view]=selector.value;render();};
 if($('#company-central'))$('#company-central').onclick=guard(()=>openClient(companyFilters[view],view));
 bindTheme();
 if(view==='system')bindSystemPage();
 if($('#search'))$('#search').oninput=e=>{const q=e.target.value.toLocaleLowerCase('pt-BR');$('#listing').innerHTML=list(view,listingRows(view).filter(r=>(Object.values(r).join(' ')+(view==='orders'?' '+num(r):'')).toLocaleLowerCase('pt-BR').includes(q)));bindListing();};
 if($('#upload-form')){let uploadKey=crypto.randomUUID();$('#upload-file').onchange=()=>uploadKey=crypto.randomUUID();$('#category').onchange=()=>uploadKey=crypto.randomUUID();$('#upload-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const file=$('#upload-file').files[0];if(!file||file.size>15*1024*1024)throw Error('Selecione um arquivo de até 15 MB.');await api('documents/upload',{method:'POST',body:file,headers:{'Content-Type':file.type,'X-File-Name':encodeURIComponent(file.name),'X-Client-Id':String(clientId),'X-Category':$('#category').value,'Idempotency-Key':uploadKey}});await loadDocs();render();toast('Documento guardado.');}catch(err){toast(err.message);e.submitter.disabled=false;}};}

 if($('#report-form'))bindReportKind();
 if($('#report-form'))$('#report-form').onsubmit=async e=>{e.preventDefault();reportDraft=Object.fromEntries(new FormData(e.target));if(reportDraft.start>reportDraft.end){toast('A data inicial precisa ser anterior à data final.');return;}const btn=$('#report-form button[type="submit"]');btn.disabled=true;try{const result=await api('reports?'+new URLSearchParams(reportDraft));report={...result,kind:result.kind||reportDraft.kind};render();$('.report-document')?.scrollIntoView({behavior:'smooth',block:'start'});}catch(err){toast(err.message);}finally{btn.disabled=false;}};
 document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{const d=new Date(today()+'T12:00:00');let end=today();if(b.dataset.period==='week')d.setDate(d.getDate()-((d.getDay()+6)%7));if(b.dataset.period==='month')d.setDate(1);if(b.dataset.period==='previous-month'){d.setDate(0);end=d.toLocaleDateString('en-CA');d.setDate(1);}$('#start').value=d.toLocaleDateString('en-CA');$('#end').value=end;$('#report-form').requestSubmit();});
 if($('#export-csv'))$('#export-csv').onclick=exportReport;
 if($('#print'))$('#print').onclick=guard(previewReport);
 bindContractCharges();
 if($('#client-monthly-report'))$('#client-monthly-report').onclick=()=>{
  reportDraft={...financeMonth(true),kind:'monthly_service',client_id:String(clientId),technician:'',status:''};
  view='reports';report=null;clientId=null;render();
 };
 bindBusinessActions();
 bindFinancePage();
 if(view==='users'){guard(loadUsers)();if($('#new-user'))$('#new-user').onclick=newUser;if($('#edit-permissions'))$('#edit-permissions').onclick=guard(editPermissions);}
}
function bindListing(){bindBusinessActions();bindOrderStatus($('#listing'));bindOrderPhotoButtons($('#listing'));document.querySelectorAll('#listing [data-client]').forEach(b=>b.onclick=guard(()=>openClient(b.dataset.client)));document.querySelectorAll('#listing [data-edit]').forEach(b=>b.onclick=()=>form(b.dataset.edit,data[b.dataset.edit].find(r=>r.id===Number(b.dataset.id))));document.querySelectorAll('#listing [data-os]').forEach(b=>b.onclick=guard(()=>showOS(Number(b.dataset.os))));document.querySelectorAll('#listing [data-move]').forEach(b=>b.onclick=()=>form('movements',{stock_id:b.dataset.move}));}
document.addEventListener('invalid',event=>{
 const form=event.target.form;
 if(form?.id==='record-form'){
  const error=form.querySelector('#form-error');
  if(error)error.textContent='Confira os campos destacados antes de salvar.';
 }
},true);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;if($('#install'))$('#install').hidden=false;});
window.addEventListener('offline',()=>toast('Sem conexão. Reconecte para consultar e salvar dados atualizados.'));
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
(async()=>{if(token){try{user=await api('me');if(localStorage.getItem('pioneiro_token'))api('session/persist',{method:'POST'}).catch(()=>{});await refresh();}catch(err){login();toast(err.message);}}else login();})();
