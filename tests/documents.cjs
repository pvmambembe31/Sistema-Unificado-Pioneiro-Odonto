const {chromium}=require(process.env.HUB_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'pioneiro-docs-')),out=path.resolve(process.env.HUB_PDF_OUTPUT||path.join(os.tmpdir(),'pioneiro-pdf-qa-v3'));fs.mkdirSync(out,{recursive:true});
 const password=crypto.randomBytes(16).toString('hex'),env={...process.env,HUB_DATA:temp,HUB_TEST_PASSWORD:password};
 const init="import os,sys;sys.path.insert(0,'server');import app;app.init();c=app.sqlite3.connect(app.DATA/'hub.sqlite3');c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',('test','Paulo Victor',app.password_hash(os.environ['HUB_TEST_PASSWORD']),'ti','{}'));c.commit();c.close()";
 const setup=cp.spawnSync('python',['-B','-c',init],{cwd:root,env,windowsHide:true,encoding:'utf8'});if(setup.status)throw Error(setup.stderr);
 const server=cp.spawn('python',['-B','server/app.py','serve','--port','18089'],{cwd:root,env,windowsHide:true,stdio:'ignore'});let browser;
 try{
  for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:18089/')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,executablePath:process.env.HUB_CHROME,downloadsPath:out});const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];page.setDefaultTimeout(18000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:18089/');await page.locator('#username').fill('test');await page.locator('#password').fill(password);await page.getByRole('button',{name:'Entrar no HUB',exact:true}).click();await page.getByRole('heading',{name:/Olá, Paulo/}).waitFor();
  const api=(kind,body)=>page.evaluate(async({kind,body})=>window.api?window.api(kind,{method:'POST',body,headers:{'Idempotency-Key':crypto.randomUUID()}}):api(kind,{method:'POST',body,headers:{'Idempotency-Key':crypto.randomUUID()}}),{kind,body});
  const client=await api('clients',{name:'SECONCI — conferência',document:'12.345.678/0001-00',contact:'Responsável de teste',address:'Rua de referência, 100 · Rio de Janeiro',phone:'(21) 3000-0000'});
  const equip=await api('equipment',{client_id:client.id,unit:'Unidade Rio',room:'Sala 01',name:'Cadeira odontológica',brand:'Dabi Atlante',model:'Modelo de teste',serial:'OS-SERIE-001'});
  const order=await api('orders',{client_id:client.id,equipment_id:equip.id,date:'2026-12-11',technician:'Paulo Victor',issue:'Equipamento apresentou ruído durante o atendimento.',condition:'Recebido com acessórios e alimentação preservados.',services:'Verificação dos componentes, ajuste das conexões e teste funcional.\nEquipamento liberado para uso após conferência.',notes:'Recomendada nova verificação preventiva conforme rotina do cliente.',type:'Corretiva',status:'Concluída'});
  await page.evaluate(()=>refresh());
  async function pdf(name,expectedPages=1){await page.locator('#document-preview-frame').waitFor();await page.waitForFunction(()=>PioneiroDocuments.latestHTML);const html=await page.evaluate(()=>PioneiroDocuments.latestHTML),printPage=await browser.newPage();await printPage.setContent(html,{waitUntil:'networkidle'});const renderedText=await printPage.locator('body').innerText();const file=path.join(out,name+'.pdf');await printPage.pdf({path:file,preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});const info=cp.execFileSync('pdfinfo',[file],{encoding:'utf8',windowsHide:true});const count=Number(info.match(/Pages:\s+(\d+)/)[1]);assert.match(info,/Page size:.*\(A4\)/);if(expectedPages!==null)assert.equal(count,expectedPages,name+' deve caber em uma folha A4');await printPage.screenshot({path:path.join(out,name+'.png'),fullPage:true});await printPage.close();await page.locator('#document-close').click();console.log(name+': '+count+' página(s) A4');return {file,count,text:renderedText};}
  await page.evaluate(id=>showOS(id),order.id);await pdf('01-ordem-de-servico');
  await api('preventive',{client_id:client.id,date:'2026-12-12',unit:'Unidade móvel 02',room:'Consultório 04',technician:'Técnico de teste',status:'Concluída',
   items:[{name:'Autoclave de teste',requests:'Troca futura de válvula',parts_replaced:'Anel de vedação',services:'Limpeza e teste de pressão.'}]});
  await page.locator('nav [data-nav="reports"]').click();
  await page.locator('#kind').selectOption('monthly_service');
  await page.locator('#report-client').selectOption(String(client.id));
  await page.locator('#start').fill('2026-12-01');
  await page.locator('#end').fill('2026-12-31');
  await page.locator('#report-form button[type=submit]').click();
  await page.getByRole('heading',{name:/Manutenções preventivas.*Unidade móvel 02/}).waitFor();
  await page.locator('#print').click();
  const monthly=await pdf('10-relatorio-mensal-servicos');
  for(const fact of ['Unidade móvel 02','Consultório 04','Anel de vedação','Limpeza e teste de pressão','Unidade Rio','Sala 01','Verificação dos componentes']){
   assert.ok(monthly.text.includes(fact),fact+' no relatório mensal');
  }
  assert.doesNotMatch(monthly.text,/Troca futura de válvula|Receitas registradas/);
  await page.evaluate(id=>showOS(id),order.id);
  // Toque real emulado no Chrome e exportação pelo próprio botão disponível no celular.
  await page.setViewportSize({width:390,height:844});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await page.evaluate(id=>showOS(id),order.id);
  for(const [slot,name] of [[0,'Paulo Victor'],[1,'Responsável no atendimento']]){
   await page.locator(`[data-sign-slot="${slot}"]`).click();
   const pad=page.locator('.signature-dialog');
   await pad.locator('[name=signer]').fill(name);
   const canvas=pad.locator('canvas');
   assert.equal(await pad.locator('.signature-ok').isVisible(),false);
   const idle=await canvas.boundingBox();
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(idle.x+idle.width/2),y:Math.round(idle.y+idle.height/2)}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await pad.locator('.signature-ok').waitFor();
   assert.equal(await pad.locator('[type=submit]').isVisible(),false);
   const lockedPositions=()=>page.evaluate(()=>({
    page:scrollY,pad:document.querySelector('.signature-dialog').scrollTop,
    viewport:visualViewport.offsetTop,canvas:document.querySelector('#signature-canvas').getBoundingClientRect().top,
    locked:document.body.classList.contains('signature-scroll-locked')
   }));
   const before=await lockedPositions();
   assert.equal(before.locked,true);
   const area=await canvas.boundingBox();
   const x=Math.round(area.x+area.width*.2),y=Math.round(area.y+area.height*.52);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(const [dx,dy] of [[18,-25],[33,14],[54,-13],[79,9],[105,-6]]){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx,y:y+dy}]});
   }
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   // Um gesto iniciado fora da caixa também deve respeitar o bloqueio.
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:10,y:area.y+80}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:10,y:area.y-70}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   assert.deepEqual(await lockedPositions(),before);
   await pad.getByRole('button',{name:'OK',exact:true}).click();
   assert.equal((await lockedPositions()).locked,false);
   assert.equal(await pad.getByRole('button',{name:'Limpar',exact:true}).isVisible(),true);
   assert.equal(await pad.getByRole('button',{name:'Cancelar',exact:true}).isVisible(),true);
   await pad.getByRole('button',{name:'Salvar assinatura'}).click();
   await pad.waitFor({state:'detached'});
  }
  await page.locator('#document-close').click();
  await page.reload();
  await page.getByRole('heading',{name:/Olá, Paulo/}).waitFor();
  const closed=await page.evaluate(async id=>api('orders/'+id+'/status',{
   method:'PUT',body:{status:'Cancelada'},headers:{'Idempotency-Key':crypto.randomUUID(),'If-Match':'1'}
  }),order.id);
  assert.equal(closed.document_status,'Concluída');
  await page.evaluate(id=>showOS(id),order.id);
  await page.frameLocator('#document-preview-frame').getByText('Responsável no atendimento',{exact:true}).waitFor();
  assert.equal(await page.frameLocator('#document-preview-frame').locator('img[alt="Assinatura manuscrita"]').count(),2);
  await page.frameLocator('#document-preview-frame').getByText('Concluída',{exact:true}).waitFor();

  await page.locator('#document-print').click();
  const download=page.locator('#document-download');
  await download.waitFor();
  const [savedPDF]=await Promise.all([page.waitForEvent('download'),download.click()]);
  const signedFile=path.join(out,'00-os-assinada-celular.pdf');
  await savedPDF.saveAs(signedFile);
  const signedInfo=cp.execFileSync('pdfinfo',[signedFile],{encoding:'utf8',windowsHide:true});
  assert.match(signedInfo,/Pages:\s+1/);
  assert.match(signedInfo,/Page size:.*\(A4\)/);
  await page.locator('#document-close').click();
  await page.setViewportSize({width:1440,height:1050});
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  console.log('OS assinada por toque, reaberta e baixada em PDF A4: OK.');

  await page.locator('nav [data-nav="orders"]').click();
  await page.locator('#company-filter').selectOption(String(client.id));
  await page.locator(`[data-os-photos="${order.id}"]`).click();
  const samplePhoto=fs.readFileSync(path.join(root,'hub','logo-oficial.jpg'));
  await page.locator('#order-photo-form input[name=gallery]').setInputFiles(
   ['foto-1.jpg','foto-2.jpg'].map(name=>({name,mimeType:'image/jpeg',buffer:samplePhoto})));
  await page.locator('[data-caption="0"]').fill('Conector esquerdo sem dano aparente');
  await page.locator('[data-caption="1"]').fill('Vista geral do equipamento');
  await page.getByRole('button',{name:'Ampliar foto 1'}).click();
  await page.locator('.order-photo-lightbox img').waitFor();
  await page.getByRole('button',{name:'Fechar foto'}).click();
  await page.getByRole('button',{name:'Salvar fotos'}).click();
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.getByText('Fotos salvas na OS.',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('heading',{name:/Olá, Paulo/}).waitFor();
  await page.evaluate(id=>showOS(id),order.id);
  const proof=page.frameLocator('#document-preview-frame');
  await proof.getByText('Registro fotográfico da OS',{exact:true}).waitFor();
  await proof.getByText('Foto 1 — Conector esquerdo sem dano aparente',{exact:true}).waitFor();
  await proof.getByText(/Foto 2.*Vista geral do equipamento/).waitFor();
  assert.equal(await proof.locator('.doc-page').count(),1);
  assert.equal(await proof.locator('.doc-photo-row .doc-photo').count(),2);
  assert.equal(await proof.locator('img[alt="Assinatura manuscrita"]').count(),0);
  await page.locator('#document-print').click();
  const [photoDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#document-download').click()]);
  const photoPDF=path.join(out,'08-os-com-fotos.pdf');
  await photoDownload.saveAs(photoPDF);
  const photoInfo=cp.execFileSync('pdfinfo',[photoPDF],{encoding:'utf8',windowsHide:true});
  assert.match(photoInfo,/Pages:\s+1\b/);
  await page.locator('#document-close').click();
  console.log('Duas fotos com legenda reabertas e exportadas na mesma folha A4 da OS: OK.');
  // A OS com fotos nasce em uma única gravação. Uma resposta perdida permite repetir a mesma operação.
  await page.setViewportSize({width:390,height:844});
  await page.locator('nav [data-nav="orders"]').click();
  await page.locator('[data-new="orders"]').click();
  const newOrderForm=page.locator('#record-form');
  await newOrderForm.locator('#field-client_id').selectOption(String(client.id));
  await newOrderForm.locator('#field-equipment_id').selectOption(String(equip.id));
  await newOrderForm.locator('#field-issue').fill('OS criada com registro fotográfico');
  await newOrderForm.locator('input[name=camera]').setInputFiles(path.join(root,'hub','logo-oficial.jpg'));
  await newOrderForm.locator('[data-caption="0"]').fill('Foto anexada antes de salvar');
  const posts=[];
  const retryRoute=async route=>{
   if(route.request().method()!=='POST'){await route.continue();return;}
   posts.push(route.request().headers()['idempotency-key']);
   if(posts.length===1){const result=await route.fetch();assert.equal(result.status(),201);await route.abort('failed');}
   else await route.continue();
  };
  await page.route('**/api/orders',retryRoute);
  await newOrderForm.getByRole('button',{name:'Salvar OS',exact:true}).click();
  await newOrderForm.getByText('Não foi possível confirmar a gravação.',{exact:false}).waitFor();
  assert.equal(await newOrderForm.locator('[data-caption="0"]').inputValue(),'Foto anexada antes de salvar');
  await newOrderForm.getByRole('button',{name:'Salvar OS',exact:true}).click();
  await page.getByText('OS salva com as fotos.',{exact:true}).waitFor();
  await page.unroute('**/api/orders',retryRoute);
  assert.equal(posts.length,2);assert.equal(posts[0],posts[1]);
  const newOrders=await page.evaluate(async()=>(await api('orders')).filter(order=>order.issue==='OS criada com registro fotográfico'));
  assert.equal(newOrders.length,1);
  await page.evaluate(id=>showOS(id),newOrders[0].id);
  await page.frameLocator('#document-preview-frame').getByText('Foto 1 — Foto anexada antes de salvar',{exact:true}).waitFor();
  await page.locator('#document-close').click();
  await page.setViewportSize({width:1440,height:1050});
  console.log('OS criada com foto e repetida após falha de conexão, sem duplicar: OK.');
  const many=id=>page.evaluate(async id=>{
   const bundle=await api('orders/'+id+'/photos');
   const photos=Array.from({length:8},(_,i)=>({
    image:bundle.photos[0].image,caption:'Detalhe do equipamento '+(i+1)
   }));
   await api('orders/'+id+'/photos',{method:'PUT',body:{photos},headers:{
    'Idempotency-Key':crypto.randomUUID(),'If-Match':String(bundle.order.version)}});
   await showOS(id);
  },id);
  await many(newOrders[0].id);
  const multiple=page.frameLocator('#document-preview-frame');
  await multiple.locator('.doc-continuation').first().waitFor();
  assert.equal(await multiple.locator('.doc-title').count(),1);
  assert.equal(await multiple.locator('.doc-meta').count(),1);
  assert.equal(await multiple.locator('.doc-signatures').count(),1);
  assert.equal(await multiple.locator('.doc-photo').count(),8);
  assert.match(await multiple.locator('.doc-continuation-header h2').first().innerText(),/Continuação.*OS-/);
  const manyPDF=await pdf('09-os-oito-fotos',null);
  assert.ok(manyPDF.count<5);
  assert.match(manyPDF.text,/Foto 8.*Detalhe do equipamento 8/);
  // Retirada: cadastrar cliente sem perder o documento em edição.
  await page.locator('nav [data-nav="withdrawals"]').click();await page.locator('[data-new="withdrawals"]').click();await page.locator('#business-new-client').click();await page.locator('#field-name').fill('Cliente criado na retirada');await page.getByRole('button',{name:'Salvar registro',exact:true}).click();await page.locator('#business-form').waitFor();assert.notEqual(await page.locator('#business-client_id').inputValue(),'');await page.locator('[data-row="0"][data-field="name"]').fill('Autoclave');await page.locator('[data-row="0"][data-field="brand"]').fill('Stermax');await page.locator('[data-row="0"][data-field="serial"]').fill('RET-001');await page.locator('[data-row="0"][data-field="issue"]').fill('Avaliação do sistema de aquecimento.');await page.locator('[data-row="0"][data-field="accessories"]').fill('Cabo de alimentação e duas bandejas');await page.locator('[data-item-photo="0"]').setInputFiles(path.join(root,'hub','logo-oficial.jpg'));await page.locator('.item-photo img').waitFor();await page.getByRole('button',{name:'Salvar e gerar PDF',exact:true}).click();await page.frameLocator('#document-preview-frame').locator('.doc-table img').waitFor();await pdf('02-retirada');
  // Pedido, preventiva e inventário de vendas, com dados reais de formulário.
  for(const [kind,details] of [['purchase_orders',{name:'Filtro para compressor',quantity:3}],['preventive',{name:'Cadeira odontológica',issue:'Sem vazamento aparente',requests:'Substituir filtro na próxima visita',services:'Limpeza técnica, inspeção e lubrificação'}],['sales_inventory',{name:'Compressor odontológico',brand:'Airzap',code:'COMP-001',quantity:2,cost_cents:120000,market_cents:180000,resale_cents:165000,warranty:12,status:'Disponível',supplier:'Fornecedor de referência'}]]){
   if(kind!=='sales_inventory')details.photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=';
   const rec=await api(kind,{client_id:client.id,date:'2026-12-11',technician:'Paulo Victor',responsible:'Flávio',unit:'Unidade Rio',room:'Sala 01',department:'Estoque de vendas',status:kind==='preventive'?'Concluída':'Registrado',items:[details],notes:'Documento de conferência visual.'});await page.evaluate(()=>refresh());await page.evaluate(({kind,id})=>showBusinessDocument(kind,data[kind].find(r=>r.id===id)),{kind,id:rec.id});if(details.photo)await page.frameLocator('#document-preview-frame').locator('.doc-table img').waitFor();await pdf('03-'+kind);
  }
  // Vinte equipamentos: uma página, sem cortar linhas ou serial.
  for(let i=2;i<=20;i++)await api('equipment',{client_id:client.id,unit:'Unidade Rio',room:'Sala '+String(i).padStart(2,'0'),name:'Equipamento '+String(i).padStart(2,'0'),brand:'Marca',model:'Modelo',serial:'INV-SERIE-'+String(i).padStart(3,'0')});
  await page.locator('nav [data-nav="equipment"]').click();await page.evaluate(()=>refresh());await page.getByRole('button',{name:'Gerar inventário em A4',exact:true}).click();await page.locator('#business-client_id').selectOption(String(client.id));await page.locator('#inventory-print-form button.primary').click();const inventory=await pdf('04-inventario-20-itens');const text=inventory.text;assert.match(text,/INV-SERIE-020/);assert.match(text,/OS-SERIE-001/);
  // Texto longo: continuação ordenada, preservando início e fim.
  const longText=Array.from({length:95},(_,i)=>'LINHA-'+String(i+1).padStart(3,'0')+' — Verificação técnica dos componentes e registro detalhado do atendimento.').join('\n');assert.ok(longText.length<10000);const long=await api('orders',{client_id:client.id,equipment_id:equip.id,date:'2026-12-11',technician:'Paulo Victor',issue:'Teste de paginação longa',services:longText,status:'Concluída'});await page.evaluate(()=>refresh());await page.evaluate(id=>showOS(id),long.id);const longPDF=await pdf('05-os-texto-longo',null);assert.ok(longPDF.count>1);const longExtract=longPDF.text;assert.match(longExtract,/LINHA-001/);assert.match(longExtract,/LINHA-095/);
  // Uma célula longa continua em outra página sem perder os campos.
  const cellText='INICIO-CELULA '+('Registro detalhado de manutenção técnica. '.repeat(48))+' FIM-CELULA';
  const longRow=await api('preventive',{client_id:client.id,date:'2026-12-11',technician:'Paulo Victor',items:[{name:'Autoclave',issue:cellText,requests:cellText,services:cellText}]});await page.evaluate(()=>refresh());await page.evaluate(id=>showBusinessDocument('preventive',data.preventive.find(r=>r.id===id)),longRow.id);const rowPDF=await pdf('06-preventiva-linha-longa',null);assert.ok(rowPDF.count>1);assert.equal((rowPDF.text.match(/FIM-CELULA/g)||[]).length,3);
  // Formulário no celular: os itens rolam dentro da tabela, sem alargar a tela.
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>openBusinessForm('withdrawals'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(out,'07-retirada-celular.png'),fullPage:true});await page.locator('#close-modal').click();await page.setViewportSize({width:1440,height:1050});
  // Excluir e restaurar um cadastro pelo mesmo fluxo do usuário.
  const disposable=await api('clients',{name:'Cadastro para testar exclusão'});await page.locator('nav [data-nav="clients"]').click();await page.evaluate(()=>refresh());await page.locator(`[data-delete-kind="clients"][data-delete-id="${disposable.id}"]`).click();await page.locator('#confirm-delete').click();await page.locator('#modal').waitFor({state:'hidden'});await page.locator(`[data-client="${disposable.id}"]`).waitFor({state:"detached"});await page.locator('nav [data-nav="trash"]').click();await page.getByRole('cell',{name:'Cadastro para testar exclusão',exact:true}).waitFor();await page.locator('[data-restore]').click();await page.getByText('Cadastro restaurado.',{exact:true}).waitFor();
  const trashOne=await api('clients',{name:'Apagar definitivamente'});
  const trashTwo=await api('clients',{name:'Esvaziar lixeira - teste'});
  for(const item of [trashOne,trashTwo]){
   await page.evaluate(item=>api('clients/'+item.id,{method:'DELETE',body:{cascade:true},headers:{
    'Idempotency-Key':crypto.randomUUID(),'If-Match':String(item.version)}}),item);
  }
  await page.evaluate(()=>refresh());
  const trashRow=page.getByRole('row').filter({hasText:'Apagar definitivamente'});
  await trashRow.getByRole('button',{name:'Excluir definitivamente'}).click();
  await page.locator('#cancel-purge-trash').click();
  assert.equal(await trashRow.count(),1);
  await trashRow.getByRole('button',{name:'Excluir definitivamente'}).click();
  await page.locator('#purge-trash-form').getByRole('button',{name:'Excluir definitivamente'}).click();
  await trashRow.waitFor({state:'detached'});
  await page.locator('#empty-trash').click();
  await page.locator('#purge-trash-form').getByRole('button',{name:'Esvaziar lixeira'}).click();
  await page.getByText('Lixeira esvaziada.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-restore]').count(),0);
  assert.deepEqual(errors,[]);console.log('Documentos, PDF A4, cliente na retirada, exclusão e restauração: OK.');
 }finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
