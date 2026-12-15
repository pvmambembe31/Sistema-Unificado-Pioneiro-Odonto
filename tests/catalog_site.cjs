// E2E with the catalog checkout. Pass the local public site directory as the first argument.
const {chromium}=require(process.env.HUB_PLAYWRIGHT||'playwright');
const {spawn,spawnSync}=require('node:child_process');
const {createServer}=require('node:http');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');

(async()=>{
 const site=path.resolve(process.argv[2]),root=path.resolve(__dirname,'..');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pioneiro-vitrine-'));
 const password=crypto.randomBytes(20).toString('hex');
 const origin='http://127.0.0.1:18091',base='http://127.0.0.1:18090';
 const env={...process.env,HUB_DATA:temp,HUB_TEST_PASSWORD:password,HUB_ORIGINS:origin};
 const init="import os,sys;sys.path.insert(0,'server');import app;app.init();c=app.sqlite3.connect(app.DATA/'hub.sqlite3');c.execute('INSERT INTO users(username,name,password,role,permissions) VALUES(?,?,?,?,?)',('test','Teste',app.password_hash(os.environ['HUB_TEST_PASSWORD']),'ti','{}'));c.commit();c.close()";
 const setup=spawnSync('python',['-B','-c',init],{cwd:root,env,windowsHide:true,encoding:'utf8'});
 if(setup.status!==0)throw Error(setup.stderr);
 const hub=spawn('python',['-B','server/app.py','serve','--port','18090'],{cwd:root,env,windowsHide:true,stdio:'ignore'});
 const files=createServer((request,response)=>{
  const file=path.resolve(site,'.'+new URL(request.url,origin).pathname);
  if(!file.startsWith(site+path.sep)||!fs.existsSync(file)){response.writeHead(404).end();return;}
  const content=fs.readFileSync(file);
  const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8'};
  response.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
  response.end(file.endsWith(path.join('js','site.js'))?content.toString().replace('https://debian.tail4baef6.ts.net:8443',base):content);
 });
 let browser;
 try{
  await new Promise(resolve=>files.listen(18091,'127.0.0.1',resolve));
  for(let i=0;i<50;i++){try{if((await fetch(base+'/api/vitrine')).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
  let token;
  async function api(resource,body){
   const response=await fetch(base+'/api/'+resource,{method:body?'POST':'GET',headers:{
    'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID(),...(token?{Authorization:'Bearer '+token}:{})
   },body:body?JSON.stringify(body):undefined});
   assert.ok(response.ok,resource+' '+response.status);
   return response.json();
  }
  token=(await api('login',{username:'test',password})).token;
  const category=await api('catalog/categories',{name:'Registros'});
  await api('catalog/products',{code:'REG-001',name:'Registro de bancada',category_id:category.id,
   inventory_code:'INTERNO-001',condition:'Usado',condition_detail:'Testado, com marcas leves',
   availability:'Disponível',price_cents:8500,specs:[['Rosca','1/4 pol.']],action:'publish'});
  browser=await chromium.launch({headless:true,...(process.env.HUB_CHROME?{executablePath:process.env.HUB_CHROME}:{})});
  const page=await browser.newPage();
  await page.goto(origin+'/catalogo.html');
  await page.locator('#REG-001').waitFor();
  await page.locator('select[name=categoria]').selectOption('Registros');
  assert.equal(await page.locator('.cartao-produto').count(),1);
  await page.locator('#REG-001').click();
  await page.getByText('Testado, com marcas leves',{exact:true}).waitFor();
  const contact=page.getByRole('link',{name:'Pedir orçamento pelo WhatsApp'});
  assert.match(decodeURIComponent(await contact.getAttribute('href')),/REG-001/);
  await contact.evaluate(link=>link.addEventListener('click',event=>event.preventDefault()));
  await contact.click();
  let metrics;
  for(let i=0;i<20;i++){
   metrics=(await api('catalog/metrics?start=2020-01-01&end=2099-12-31')).rows.find(row=>row.code==='REG-001');
   if(metrics.views===1&&metrics.whatsapp===1)break;
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.equal(metrics.views,1);
  assert.equal(metrics.whatsapp,1);
  assert.doesNotMatch(await page.locator('body').innerText(),/INTERNO-001/);
  console.log('Vitrine em outra origem: catálogo público, filtro, ficha, WhatsApp e métricas conferidos.');
 }finally{
  if(browser)await browser.close();
  files.close();
  hub.kill();
  if(hub.exitCode===null)await new Promise(resolve=>hub.once('exit',resolve));
  fs.rmSync(temp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
