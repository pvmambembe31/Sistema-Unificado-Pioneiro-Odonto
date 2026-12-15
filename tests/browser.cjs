// E2E local: HUB_PLAYWRIGHT e HUB_CHROME podem indicar instalações existentes.
const {chromium}=require(process.env.HUB_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'pioneiro-e2e-'));
 const password=crypto.randomBytes(20).toString('hex'),env={...process.env,HUB_DATA:temp,HUB_TEST_PASSWORD:password};
 const init="import os,sys;sys.path.insert(0,'server');import app;app.init();c=app.sqlite3.connect(app.DATA/'hub.sqlite3');c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',('test','Teste local',app.password_hash(os.environ['HUB_TEST_PASSWORD']),'ti','{}'));c.commit();c.close()";
 const setup=cp.spawnSync('python',['-B','-c',init],{cwd:root,env,windowsHide:true,encoding:'utf8'});if(setup.status!==0)throw Error(setup.stderr);
 const server=cp.spawn('python',['-B','server/app.py','serve','--port','18088'],{cwd:root,env,windowsHide:true,stdio:'ignore'});
 let browser;
 try{
  for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:18088/')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,...(process.env.HUB_CHROME?{executablePath:process.env.HUB_CHROME}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:18088/');
  await page.screenshot({path:path.resolve(root,'../work/pioneiro-login-v2.png')});
  page.setDefaultTimeout(15000);
  await page.locator('#username').fill('test');await page.locator('#password').fill(password);await page.getByRole('button',{name:'Entrar no HUB',exact:true}).click();
  await page.getByRole('heading',{name:/Olá, Teste/}).waitFor();
  assert.ok(await page.evaluate(()=>localStorage.getItem('pioneiro_token')));
  const savedState=await page.context().storageState(),secondContext=await browser.newContext({storageState:savedState}),secondPage=await secondContext.newPage();await secondPage.goto('http://127.0.0.1:18088/');await secondPage.getByRole('heading',{name:/Olá, Teste/}).waitFor();await secondContext.close();
  await page.screenshot({path:path.resolve(root,'../work/pioneiro-painel-v2.png')});
  await page.locator('nav [data-nav="clients"]').click();await page.locator('[data-new="clients"]').click();
  await page.locator('#field-name').fill('SECONCI — teste');await page.locator('#field-document').fill('123456789');await page.getByRole('button',{name:'Salvar registro',exact:true}).click();
  await page.locator('[data-client]').click();await page.getByRole('heading',{name:'SECONCI — teste',exact:true}).waitFor();
  await page.locator('[data-tab="equipment"]').click();await page.locator('[data-new="equipment"]').click();
  for(const [key,value] of Object.entries({unit:'Rio',room:'Sala 1',name:'Cadeira',brand:'Dabi',serial:'ABC123'}))await page.locator('#field-'+key).fill(value);
  await page.getByRole('button',{name:'Salvar registro',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-tab="orders"]').click();await page.locator('[data-new="orders"]').click();await page.locator('#field-equipment_id').selectOption({label:'Cadeira · Dabi · ABC123'});const input='O equipamnto foi revisado. Os teste foram feitos. Dabi ABC123.';
  await page.route('**/api/proofread',async route=>{
   const {text}=route.request().postDataJSON();
   const match=(from,to,issueType)=>({offset:text.indexOf(from),length:from.length,
    replacements:[{value:to}],rule:{issueType}});
   const matches=[match('equipamnto','equipamento','misspelling'),match('Os teste','Os testes','grammar'),
    match('Dabi','Dado','misspelling'),match('ABC123','ABC124','misspelling')].filter(m=>m.offset>=0);
   await route.fulfill({json:{matches}});
  });
  await page.locator('#field-issue').fill(input+' ');
  const saveOrder=page.getByRole('button',{name:'Salvar OS',exact:true});
  const suggestion=page.getByRole('button',{name:'Corrigir para “Os testes”',exact:true});
  await suggestion.waitFor();
  assert.equal(await page.locator('#field-issue').inputValue(),input.replace('equipamnto','equipamento')+' ');
  assert.equal(await page.locator('.proofread-panel button').count(),1);
  await suggestion.click();
  await saveOrder.click();await page.locator('#modal').waitFor({state:'hidden'}).catch(async err=>{
   console.error(await page.locator('#record-form').evaluate(form=>({
    error:form.querySelector('.error')?.textContent,
    issue:form.querySelector('#field-issue')?.value,
    invalid:[...form.elements].filter(el=>el.validity&&!el.validity.valid).map(el=>[el.name,el.validationMessage]),
    button:form.querySelector('[type=submit]').disabled
   })));throw err;
  });
  await page.locator('[data-os]').click();await page.frameLocator('#document-preview-frame').getByText('ABC123',{exact:true}).waitFor();await page.locator('#document-close').click();
  await page.locator('#theme-toggle').click();
  await page.screenshot({path:path.resolve(root,'../work/pioneiro-modo-escuro-v35.png')});
  const chosenTheme=await page.evaluate(()=>document.documentElement.dataset.theme);
  await page.reload();
  await page.locator('#theme-toggle').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),chosenTheme);
  await page.locator('nav [data-nav="orders"]').click();
  assert.equal(await page.locator('#listing [data-os]').count(),0);
  await page.locator('#company-filter').selectOption({label:'SECONCI — teste'});
  assert.equal(await page.locator('#listing [data-os]').count(),1);
  const savedOrder=await page.evaluate(async()=>(await api('orders'))[0]);
  assert.equal(savedOrder.issue,'O equipamento foi revisado. Os testes foram feitos. Dabi ABC123.');
  await page.locator('#company-central').click();
  await page.locator('[data-order-tab="Aberta"]').click();
  const statusSelect=page.locator('[data-order-status]');
  await statusSelect.selectOption('Aguardando peça');
  await page.getByText(/Situação da OS-.* atualizada/).waitFor();
  assert.equal(await page.locator('[data-order-tab="Aguardando peça"]').getAttribute('aria-pressed'),'true');
  assert.equal(await statusSelect.inputValue(),'Aguardando peça');
  await page.locator('[data-order-tab="Aberta"]').click();
  assert.equal(await statusSelect.count(),0);
  await page.unroute('**/api/proofread');
  await page.locator('nav [data-nav="stock"]').click();await page.locator('[data-new="stock"]').click();await page.locator('#field-name').fill('Mangueira');await page.locator('#field-sku').fill('M1');await page.getByRole('button',{name:'Salvar registro',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-move]').click();await page.locator('#field-quantity').fill('5');await page.locator('#field-reason').fill('Compra');await page.getByRole('button',{name:'Salvar registro',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await page.locator('td .badge').filter({hasText:'5'}).waitFor();
  await page.locator('nav [data-nav="reports"]').click();await page.locator('[data-period="month"]').click();await page.locator('.report-document').waitFor();
  const downloadWait=page.waitForEvent('download');await page.locator('#export-csv').click();const download=await downloadWait;assert.match(download.suggestedFilename(),/Pioneiro-orders/);
  await page.locator('#kind').selectOption('equipment');await page.locator('#report-form button[type="submit"]').click();await page.locator('.report-document h2').filter({hasText:'Inventário dos clientes'}).waitFor();assert.match(await page.locator('.report-document').innerText(),/ABC123/);
  await page.locator('nav [data-nav="clients"]').click();
  await page.locator('[data-client]').click();
  await page.locator('[data-tab="finance"]').click();
  await page.locator('#finance-new').click();
  assert.equal(await page.locator('#field-client_id').inputValue(),String(savedOrder.client_id));
  await page.locator('#field-category').selectOption('equipment_sale');
  for(const [field,value] of Object.entries({description:'Venda de compressor',equipment:'Compressor A',amount_cents:'1800',cost_cents:'1200'}))await page.locator('#field-'+field).fill(value);
  await page.getByRole('button',{name:'Salvar registro',exact:true}).click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-finance-tab="results"]').click();
  await page.getByRole('heading',{name:'Compras e margem por equipamento'}).waitFor();
  assert.match(await page.getByRole('row').filter({has:page.getByRole('cell',{name:'Compressor A',exact:true})}).innerText(),/600,00.*33,3%/);
  await page.locator('[data-finance-tab="cash"]').click();
  await page.getByRole('button',{name:'Editar',exact:true}).click();
  await page.locator('#field-status').selectOption('Pago');
  await page.locator('#field-settled_date').fill(await page.locator('#field-date').inputValue());
  await page.getByRole('button',{name:'Salvar registro',exact:true}).click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.getByRole('cell',{name:'Recebido',exact:true}).waitFor();
  await page.locator('nav [data-nav="finance"]').click();
  await page.locator('[data-finance-tab="overview"]').click();
  await page.locator('[data-finance-company]').click();
  assert.equal(await page.locator('#finance-scope').inputValue(),String(savedOrder.client_id));
  await page.setViewportSize({width:390,height:844});
  const financeOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth&&
   [...document.querySelectorAll('.finance-panel, .finance-panel *')].filter(el=>el.getBoundingClientRect().right>innerWidth&&!el.closest('table')).map(el=>el.id||el.className||el.tagName));
  assert.equal(financeOverflow,false,JSON.stringify(financeOverflow));
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('nav [data-nav="clients"]').click();
  await page.locator('[data-client]').click();
  await page.locator('[data-tab="contracts"]').click();
  await page.locator('[data-new="contracts"]').click();
  for(const [key,value] of Object.entries({name:'Contrato de manutenção',date:'2026-01-01',end_date:'2026-12-31',amount_cents:'15000',installment_cents:'1250'}))await page.locator('#business-'+key).fill(value);
  await page.locator('[data-row="0"][data-field="category"]').selectOption('Atendimento presencial');
  await page.locator('[data-row="0"][data-field="name"]').fill('Técnico residente');
  await page.locator('#business-add-item').click();
  await page.locator('[data-row="1"][data-field="category"]').selectOption('Equipamento');
  await page.locator('[data-row="1"][data-field="coverage"]').selectOption('À parte');
  await page.locator('[data-row="1"][data-field="name"]').fill('Compressor de exemplo');
  await page.locator('[data-row="1"][data-field="price_cents"]').fill('2500');
  await page.getByRole('button',{name:'Salvar contrato',exact:true}).click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.getByRole('heading',{name:'Contrato de manutenção'}).waitFor();
  assert.match(await page.locator('.contract-summary').innerText(),/15\.000,00[\s\S]*Técnico residente[\s\S]*2\.500,00/);
  await page.getByRole('button',{name:'Lançar cobrança',exact:true}).click();
  assert.equal(await page.locator('#field-category').inputValue(),'contract_service');
  assert.equal(await page.locator('#field-amount_cents').inputValue(),'1250');
  await page.locator('#close-modal').click();
  await page.locator('[data-tab="orders"]').click();
  await page.locator('#client-monthly-report').click();
  assert.equal(await page.locator('#kind').inputValue(),'monthly_service');
  assert.equal(await page.locator('#report-client').inputValue(),String(savedOrder.client_id));
  assert.equal(await page.locator('#report-status').isVisible(),false);
  await page.locator('nav [data-nav="users"]').click();await page.locator('#new-user').click();await page.locator('#u-name').fill('Técnico teste');await page.locator('#u-username').fill('tech');await page.locator('#u-password').fill(password);await page.locator('[data-perm="orders"][value="write"]').check();await page.getByRole('button',{name:'Criar acesso',exact:true}).click();await page.locator('#modal').waitFor({state:'hidden'});await page.getByRole('cell',{name:'Técnico teste',exact:true}).waitFor();
  await page.locator('nav [data-nav="system"]').click();
  await page.locator('#order-counter-company').selectOption(String(savedOrder.client_id));
  await page.locator('#reset-order-counter').click();
  await page.locator('#system-confirm-text').fill('REINICIAR');
  await page.locator('#system-confirm button[type=submit]').click();
  await page.getByText(/Próxima ordem: OS-E.*-S02-000001/).waitFor();
  await page.locator('#create-backup').click();
  const deleteBackup=page.locator('[data-delete-backup]').first();
  await deleteBackup.waitFor();
  await deleteBackup.click();
  await page.locator('#system-cancel').click();
  assert.equal(await deleteBackup.count(),1);
  await deleteBackup.click();
  await page.locator('#system-confirm button[type=submit]').click();
  await page.getByText('Backup excluído do Debian.',{exact:true}).waitFor();
  await deleteBackup.waitFor({state:'detached'});
  await page.locator('#logout').click();await page.locator('#username').fill('tech');await page.locator('#password').fill(password);await page.getByRole('button',{name:'Entrar no HUB',exact:true}).click();await page.locator('nav [data-nav="orders"]').waitFor();assert.equal(await page.locator('nav [data-nav="finance"]').count(),0);assert.equal(await page.locator('nav [data-nav="users"]').count(),0);
  await page.setViewportSize({width:390,height:844});await page.locator('nav [data-nav="orders"]').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#refresh').click();await page.getByText('Dados atualizados.',{exact:true}).waitFor();assert.deepEqual(errors,[]);
  console.log('E2E OK: login, cliente, equipamento/sala, OS, estoque, relatórios, financeiro por empresa, acesso restrito, celular e atualização.');
 }finally{if(browser)await browser.close();server.kill();await new Promise(r=>server.once('exit',r));fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
