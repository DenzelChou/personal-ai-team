// Browser + real local workerd integration. No external API, deploy or real secrets.
// Install isolated dependencies per STEP04C.md; loopback ports 8787, 8788, 8789 must be free.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdtempSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,randomUUID} from 'node:crypto';
import {connectLedger} from '../src/budget.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
const source=path.join(root,'worker/src');
const runtimeRequire=createRequire(path.join(process.env.PAT_RUNTIME_DIR||path.join(root,'.runtime-04b'),'package.json'));
const testRequire=createRequire(path.join(process.env.PAT_BROWSER_DIR||path.join(root,'.runtime-04c'),'package.json'));
const {Miniflare,convertV4MiniflareOptions}=runtimeRequire('miniflare');
const {chromium}=testRequire('playwright');
const chromiumPackage=testRequire('@sparticuz/chromium');
const binary=chromiumPackage.default||chromiumPackage;
const state=mkdtempSync(path.join(tmpdir(),'pat-step04c-'));
const origin='http://127.0.0.1:8788',wrongOrigin='http://127.0.0.1:8789',workerOrigin='http://127.0.0.1:8787';
const pagePath='/personal-ai-team-2.0-step04c.html',scriptPath='/personal-ai-team-step04c.js';
const fixtureToken=randomBytes(32).toString('base64url'); // local ephemeral test token
const date=process.env.PAT_COMPAT_DATE||'2026-12-17';
let workerOutbound=0,browserExternal=0,apiRequests=[],pageErrors=[],passed=0,server,otherServer,mf,browser,context,page;
const cases=[];const check=(name,fn)=>cases.push([name,fn]);
const allowed=new Set([origin,wrongOrigin,workerOrigin]);
function launchWorker(mode='mock'){
  const o=convertV4MiniflareOptions({host:'127.0.0.1',port:8787,modules:true,modulesRoot:source,scriptPath:path.join(source,'phase04.js'),
    compatibilityDate:date,bindings:{AI_MODE:mode,ALLOWED_ORIGIN:origin,API_ACCESS_TOKEN:fixtureToken},durableObjects:{BUDGET_LEDGER:{className:'BudgetLedger',useSQLite:true}},cf:false,
    outboundService:async()=>{workerOutbound++;return new Response('External transport prohibited',{status:503});}});
  for(const p of readdirSync(source).filter(x=>x.endsWith('.js')))o.workers[0].config.manifest.modules[p]={type:'esm',contents:readFileSync(path.join(source,p),'utf8')};
  o.resourcePersistencePath=state;o.logRequests=false;o.enableDevRegistry=false;
  return new Miniflare(o);
}
async function serving(port){
  const s=createServer((req,res)=>{
    const route=req.url?.split('?')[0];
    if(req.method!=='GET'||![pagePath,scriptPath].includes(route)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':route===pagePath?'text/html; charset=utf-8':'text/javascript; charset=utf-8',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src http://127.0.0.1:8787; img-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"});
    res.end(readFileSync(path.join(root,route.slice(1))));
  });
  await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(port,'127.0.0.1',resolve);});return s;
}
const wait=async(id,regex)=>{await page.waitForFunction(([id,source])=>new RegExp(source).test(document.getElementById(id).textContent),[id,regex.source]);};
const click=id=>page.locator('#'+id).click();
const fill=(id,value)=>page.locator('#'+id).fill(value);
const select=(id,value)=>page.locator('#'+id).selectOption(value);
const text=id=>page.locator('#'+id).textContent();
const value=id=>page.locator('#'+id).inputValue();
const posts=()=>apiRequests.filter(r=>r==='POST /api/ai/classify').length;
const gets=()=>apiRequests.filter(r=>r==='GET /api/budget').length;
const ledger=async()=>connectLedger(await mf.getDurableObjectNamespace('BUDGET_LEDGER'),'mock');
async function connect(){
  await fill('ownerToken',fixtureToken);await click('connect');await wait('workerStatus',/已連線/);
  assert.equal(await value('ownerToken'),'');
}
async function taskFor(provider='openai',task='比較公開商品規格',purpose='professional'){
  await fill('taskInput',task);await select('provider',provider);await select('purpose',purpose);await page.locator('#consent').check();
}
async function mock(){await click('mockAnalyze');await page.waitForFunction(()=>!document.getElementById('result').hidden);}
async function secureStorage(){
  const result=await page.evaluate(()=>({local:Object.entries(localStorage),session:Object.entries(sessionStorage),html:document.documentElement.outerHTML,url:location.href}));
  assert.ok(!JSON.stringify(result).includes(fixtureToken));
  assert.ok(result.local.every(([k])=>k==='personal-ai-team-links-v1'));assert.equal(result.session.length,0);
}
check('iPhone-sized layout, eight departments, offline by default',async()=>{
  await page.goto(origin+pagePath);
  assert.equal(await page.locator('#departments .dept').count(),8);
  assert.equal(await page.locator('#mockControls').isHidden(),true);
  assert.equal(apiRequests.length,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
});
check('offline task and copyable dispatch, no API requests',async()=>{
  await fill('taskInput','規劃親子旅遊，查詢天氣及景點票價並估算預算');await click('analyze');
  await wait('resultMode',/^本機規則$/);assert.match(await text('lead'),/04｜生活助理/);
  assert.match(await value('dispatch'),/任務編號：PAT-/);assert.match(await value('dispatch'),/07｜氣象助理/);
  await click('copy');await wait('status',/派工單已複製/);
  assert.equal(apiRequests.length,0);
});
check('existing link key preserved; unsafe link rejected',async()=>{
  const link='https://chatgpt.com/c/fixture-only';
  await page.evaluate(v=>localStorage.setItem('personal-ai-team-links-v1',JSON.stringify({ceo:v})),link);
  await page.reload();await click('settingsBtn');assert.equal(await value('url-ceo'),link);
  await fill('url-ceo','https://chatgpt.com.evil.invalid/');page.once('dialog',d=>d.accept());await click('save');
  assert.equal(await page.locator('#settings').isVisible(),true);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('personal-ai-team-links-v1')).ceo),link);
  await click('cancel');
});
check('invalid token format and incorrect valid-format token both rejected',async()=>{
  const n=gets();await fill('ownerToken','too-short');await click('connect');await wait('workerStatus',/有效格式/);assert.equal(gets(),n);
  await fill('ownerToken','A'.repeat(43));await click('connect');await wait('workerStatus',/驗證失敗/);assert.equal(gets(),n+1);
  assert.equal(await value('ownerToken'),'');assert.equal(await page.locator('#mockControls').isHidden(),true);
});
check('valid auth loads real SQLite ledger; token not persisted',async()=>{
  await connect();assert.equal(await text('capAmount'),'NT$250.00');assert.equal(await text('spentAmount'),'NT$0.00');assert.equal(await text('callAmount'),'0');await secureStorage();
});
check('missing explicit consent, sensitive content and wrong Gemini purpose send nothing',async()=>{
  const n=posts();
  await taskFor();await page.locator('#consent').uncheck();await mock();await wait('resultMode',/安全回退/);
  await taskFor('openai','測試：虛構薪資與貸款');await mock();await wait('resultMode',/安全回退/);
  await taskFor('gemini','公開測試','personal');await mock();await wait('resultMode',/安全回退/);
  assert.equal(posts(),n);assert.equal((await (await ledger()).status()).calls,0);
});
check('consent resets on task or provider choice change',async()=>{
  await taskFor();await select('provider','gemini');assert.equal(await page.locator('#consent').isChecked(),false);
  await page.locator('#consent').check();await fill('taskInput','比較公開商品價格');assert.equal(await page.locator('#consent').isChecked(),false);
});
check('OpenAI mock through real CORS/Worker/SQLite, correct result and cents',async()=>{
  await taskFor('openai');await mock();await wait('resultMode',/^OpenAI 模擬$/);
  assert.match(await text('lead'),/06｜研究助理/);assert.equal(await text('spentAmount'),'NT$0.01');assert.equal(await text('callAmount'),'1');
  assert.match(await value('dispatch'),/分流來源：OpenAI 模擬/);
  assert.equal(await page.locator('#consent').isChecked(),false);
});
check('Gemini mock uses shared budget, no separate allowance',async()=>{
  await taskFor('gemini');await mock();await wait('resultMode',/^Gemini 模擬$/);
  assert.equal(await text('spentAmount'),'NT$0.03');assert.equal(await text('remainingAmount'),'NT$249.97');assert.equal(await text('callAmount'),'2');
  assert.equal((await (await ledger()).status()).spentCents,3);
});
check('rapid double-click sends exactly one request and consent is consumed',async()=>{
  await taskFor();const n=posts();
  await page.evaluate(()=>{const b=document.getElementById('mockAnalyze');b.click();b.click();});
  await wait('resultMode',/^OpenAI 模擬$/);
  assert.equal(posts(),n+1);assert.equal(await text('callAmount'),'3');
  await mock();await wait('resultMode',/安全回退/);assert.equal(posts(),n+1);
});
check('refresh budget retrieves current ledger with no classification call',async()=>{
  const n=posts(),g=gets();await click('refreshBudget');await page.waitForFunction(()=>!document.getElementById('refreshBudget').disabled);
  assert.equal(posts(),n);assert.equal(gets(),g+1);
});
check('text injection remains inert and no external browser requests',async()=>{
  const n=posts();await fill('taskInput','<img src=x onerror="window.patInjected=1"> 公開測試');await click('analyze');
  assert.match(await value('dispatch'),/<img src=x onerror/);
  assert.equal(await page.evaluate(()=>window.patInjected),undefined);
  assert.equal(posts(),n);assert.equal(browserExternal,0);
});
check('browser CSP blocks arbitrary external connection and injected inline script',async()=>{
  const n=browserExternal;
  assert.equal(await page.evaluate(async()=>{try{await fetch('https://pat-no-network.invalid/api');return false;}catch{return true;}}),true);
  assert.equal(browserExternal,n);
  await page.evaluate(()=>{const s=document.createElement('script');s.textContent='window.patInlineInjected=1';document.head.append(s);});
  assert.equal(await page.evaluate(()=>window.patInlineInjected),undefined);
});
check('malformed/untrusted paid flag response or invalid route fails closed',async()=>{
  const routePattern=workerOrigin+'/api/ai/classify';
  // Inject synthetic adversarial responses from browser test harness, not an actual provider.
  for(const payload of [
    {ok:true,mode:'mock',paidApiEnabled:true},
    {ok:true,mode:'mock',paidApiEnabled:false,simulated:true,provider:'openai',estimatedCostCents:1,result:{lead:'<img>',support:[],ordered:['<img>'],reviewBy:'ceo'}}
  ]){
    await page.route(routePattern,r=>r.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin},body:JSON.stringify(payload)}));
    await taskFor();await mock();await wait('resultMode',/安全回退/);await wait('workerStatus',/已中斷連線/);
    assert.equal(await page.locator('#mockControls').isHidden(),true);await secureStorage();
    await page.unroute(routePattern);await connect();
  }
});
check('wrong origin rejected and preview does not enable mock on other origins',async()=>{
  const r=await fetch(workerOrigin+'/api/budget',{headers:{Origin:wrongOrigin,Authorization:'Bearer '+fixtureToken}});
  assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);
  const other=await context.newPage();await other.goto(wrongOrigin+pagePath);
  assert.match(await other.locator('#workerStatus').textContent(),/模擬連線已鎖定/);assert.equal(await other.locator('#connectControls').isHidden(),true);
  // Browser CORS independently prevents reading the protected response from the wrong origin.
  assert.equal(await other.evaluate(async ({url,token})=>{try{await fetch(url,{headers:{Authorization:'Bearer '+token}});return false;}catch{return true;}},{url:workerOrigin+'/api/budget',token:fixtureToken}),true);
  await other.locator('#taskInput').fill('多益考試');await other.locator('#analyze').click();
  assert.match(await other.locator('#lead').textContent(),/02｜學習助理/);await other.close();
});
check('actual cap rejection renders offline fallback and preserved budget',async()=>{
  const l=await ledger();for(let i=0;i<30;i++){const r=await l.reserve('openai',randomUUID());if(!r.ok){assert.equal(r.reason,'BUDGET_LIMIT');break;}}
  const before=await l.status();assert.ok(before.remainingCents<1434);
  await taskFor();await mock();await wait('resultMode',/安全回退/);assert.match(await text('analysisStatus'),/額度不足/);
  const after=await l.status();assert.deepEqual(after,before);
  assert.equal(await text('remainingAmount'),'NT$'+(after.remainingCents/100).toFixed(2));
});
check('network failure makes local fallback, disconnects, no retry',async()=>{
  await page.route(workerOrigin+'/api/ai/classify',r=>r.abort('failed'));
  const n=posts();await taskFor();await mock();await wait('resultMode',/安全回退/);await wait('workerStatus',/已中斷連線/);
  assert.equal(posts(),n+1);assert.equal(await page.locator('#budgetPanel').isHidden(),true);
  await page.unroute(workerOrigin+'/api/ai/classify');await connect();
});
check('clear during in-flight request prevents stale result and requires budget refresh',async()=>{
  const routePattern=workerOrigin+'/api/ai/classify';
  let release;const hold=new Promise(resolve=>{release=resolve;});let entered;const started=new Promise(resolve=>{entered=resolve;});
  await page.route(routePattern,async r=>{entered();await hold;await r.abort().catch(()=>{});});
  await taskFor();await click('mockAnalyze');await started;await click('clear');release();
  assert.equal(await page.locator('#result').isHidden(),true);assert.equal(await value('taskInput'),'');await page.unroute(routePattern);
  await taskFor();const n=posts();await mock();await wait('resultMode',/安全回退/);assert.match(await text('analysisStatus'),/帳本尚未更新/);assert.equal(posts(),n);
  await click('refreshBudget');await page.waitForFunction(()=>!document.getElementById('refreshBudget').disabled);
});
check('reload clears token and connection; original saved links retained',async()=>{
  await page.reload();assert.equal(await page.locator('#mockControls').isHidden(),true);
  assert.equal(await page.locator('#budgetPanel').isHidden(),true);assert.equal(await value('ownerToken'),'');
  await secureStorage();assert.match(await page.evaluate(()=>localStorage.getItem('personal-ai-team-links-v1')),/fixture-only/);
});
check('actual workerd with attempted live configuration is refused by frontend',async()=>{
  await mf.dispose();mf=launchWorker('live');await mf.ready;
  const n=posts();await fill('ownerToken',fixtureToken);await click('connect');await wait('workerStatus',/無法確認模擬 Worker/);
  assert.equal(await page.locator('#mockControls').isHidden(),true);assert.equal(await page.locator('#budgetPanel').isHidden(),true);
  await fill('taskInput','比較公開商品規格');await click('analyze');await wait('resultMode',/^本機規則$/);assert.equal(posts(),n);
});
check('zero outgoing API attempts by Worker; no non-loopback browser request or JS error',async()=>{
  assert.equal(workerOutbound,0);assert.equal(browserExternal,0);assert.deepEqual(pageErrors,[]);
});

try{
  mf=launchWorker();await mf.ready;server=await serving(8788);otherServer=await serving(8789);
  browser=await chromium.launch({executablePath:process.env.PAT_CHROMIUM||await binary.executablePath(),headless:true,args:['--no-sandbox','--no-zygote','--disable-background-networking','--disable-dev-shm-usage']});
  context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await context.route('**/*',r=>{const url=new URL(r.request().url());if(!allowed.has(url.origin)){browserExternal++;return r.abort();}return r.continue();});
  context.on('request',r=>{const url=new URL(r.url());if(url.origin===workerOrigin)apiRequests.push(r.method()+' '+url.pathname);});
  page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>pageErrors.push(e.message));
  for(const [name,fn] of cases){await fn();passed++;console.log('PASS',name);}
  console.log(JSON.stringify({passed,total:cases.length,workerOutbound,browserExternal,browserVersion:browser.version(),compatibilityDate:date,apiRequests:apiRequests.length}));
}catch(e){console.error('FAIL after',passed,'checks',e);process.exitCode=1;}
finally{
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});
  if(server)await new Promise(r=>server.close(r));if(otherServer)await new Promise(r=>otherServer.close(r));if(mf)await mf.dispose();
}
