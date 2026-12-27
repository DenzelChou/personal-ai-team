// Real local workerd + SQLite + Chromium. All identity and provider data are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,randomUUID} from 'node:crypto';
const root=fileURLToPath(new URL('../../',import.meta.url)),source=path.join(root,'worker/src');
const runtimeRequire=createRequire(path.join(process.env.PAT_RUNTIME_DIR||path.join(root,'.runtime-04b'),'package.json'));
const browserRequire=createRequire(path.join(process.env.PAT_BROWSER_DIR||path.join(root,'.runtime-04c'),'package.json'));
const {Miniflare,convertV4MiniflareOptions}=runtimeRequire('miniflare'),{chromium}=browserRequire('playwright');
const bin=browserRequire('@sparticuz/chromium'),binary=bin.default||bin;
const state=mkdtempSync(path.join(tmpdir(),'pat-step05c-')),origin='http://127.0.0.1:8790';
const fixtureAud='pat05c-local-fixture',owner='owner@example.invalid',date='2026-12-17',secret=randomBytes(32).toString('base64url');
let mf,browser,context,page,external=0,browserExternal=0,passed=0,apiRequests=[],errors=[];
const cases=[];const check=(name,fn)=>cases.push([name,fn]);
function start({access={aud:fixtureAud,identity:{email:owner}},mode='mock',withKey=true,stage=false,placeholder=false}={}){
  const bindings=stage?{CANDIDATE_KIND:'staging',APP_ORIGIN:placeholder?'https://staging.invalid':'https://staging.example.test',AI_MODE:mode,ACCESS_AUDIENCE:placeholder?'REPLACE_WITH_ACCESS_AUDIENCE':'stage-aud-fixture',OWNER_EMAIL:placeholder?owner:'owner@example.test'}:
    {CANDIDATE_KIND:'local',APP_ORIGIN:origin,AI_MODE:mode,ACCESS_AUDIENCE:fixtureAud,OWNER_EMAIL:owner};
  if(withKey)bindings.LEDGER_HMAC_KEY=secret;
  Object.assign(bindings,{OPENAI_API_KEY:'FAKE',GEMINI_API_KEY:'FAKE'});
  const opts=convertV4MiniflareOptions({host:'127.0.0.1',port:8790,modules:true,modulesRoot:source,scriptPath:path.join(source,'phase05c.js'),
    compatibilityDate:date,bindings,...(access?{access}:{}),durableObjects:{SECURE_SESSIONS:{className:'SessionGate05B',useSQLite:true},SECURE_LEDGER:{className:'BudgetLedger05B',useSQLite:true}},
    cf:false,outboundService:async()=>{external++;return new Response('blocked',{status:503})}});
  const manifest=opts.workers[0].config.manifest;for(const p of readdirSync(source).filter(x=>x.endsWith('.js')))manifest.modules[p]={type:'esm',contents:readFileSync(path.join(source,p),'utf8')};
  opts.logRequests=false;opts.enableDevRegistry=false;opts.resourcePersistencePath=state;
  return new Miniflare(opts);
}
async function restart(opts){if(mf)await mf.dispose();mf=start(opts);await mf.ready}
const req=(p,opts={},base=origin)=>mf.dispatchFetch(base+p,opts);
const click=id=>page.locator('#'+id).click(),fill=(id,value)=>page.locator('#'+id).fill(value),value=id=>page.locator('#'+id).inputValue(),read=id=>page.locator('#'+id).textContent();
const waitText=(id,s)=>page.waitForFunction(([id,s])=>document.getElementById(id).textContent.includes(s),[id,s]);
async function connect(){await click('connect');await waitText('workerStatus','已建立安全工作階段')}
async function submit(){await page.locator('#consent').check();await click('mockAnalyze')}
async function newPage(){
  if(context)await context.close();
  context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});
  await context.addInitScript(()=>{window.open=(...args)=>{window.__opened=args;return null}});
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(browserExternal++,r.abort()));
  page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')||p==='/health')apiRequests.push({path:p,method:r.method(),id:r.headers()['x-pat-request-id']})});
  await page.goto(origin);
}
const calls=()=>apiRequests.filter(r=>r.path==='/api/ai/classify');
check('runtime rejects absent Access, spoofed headers and wrong owner/audience on ALL direct assets',async()=>{
  for(const access of [null,{aud:'wrong',identity:{email:owner}},{aud:fixtureAud,identity:{email:'other@example.invalid'}}]){
    await restart({access});
    for(const p of ['/','/app.js','/style.css','/health','/api/session','/api/budget'])assert.equal((await req(p,{headers:{'Cf-Access-Authenticated-User-Email':owner,'Cf-Access-Jwt-Assertion':'FAKE','X-PAT-Session':'1'}})).status,403)
  }
});
check('runtime disabled config protects assets, strict CSP and no preview alias or missing secret',async()=>{
  await restart({withKey:false});assert.equal((await req('/')).status,503);
  await restart({mode:'disabled'});
  for(const p of ['/','/app.js','/style.css']){
    const r=await req(p);assert.equal(r.status,200);assert.match(r.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);assert.equal(r.headers.get('Cache-Control'),'no-store')
  }
  assert.equal((await req('/',{},'https://other.example.test')).status,403);
  assert.equal((await req('/api/ai/classify',{method:'POST',body:'garbage'})).status,409);
});
check('Chromium at 390x844: complete console, eight departments, no horizontal overflow',async()=>{
  browser=await chromium.launch({executablePath:process.env.PAT_CHROMIUM||await binary.executablePath(),headless:true,args:['--no-sandbox','--no-zygote','--disable-background-networking','--disable-dev-shm-usage']});
  await newPage();assert.equal(await page.locator('#departments .dept').count(),8);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('#mockControls').isHidden(),true);assert.equal(await page.locator('#ownerToken').count(),0);
});
check('local rules: multi-department route, order, generated dispatch, clipboard without API call',async()=>{
  const before=apiRequests.length;await fill('taskInput','規劃親子旅遊，查詢天氣和景點價格並估算預算');await click('analyze');
  assert.match(await read('lead'),/主責：04｜生活助理/);assert.match(await read('lead'),/06｜研究助理/);assert.match(await read('lead'),/07｜氣象助理/);
  const ls=await page.locator('#order li').allTextContents();assert.match(ls[ls.length-1],/04｜生活助理/);
  const dispatch=await value('dispatch');assert.match(dispatch,/任務編號：PAT-/);assert.match(dispatch,/交付格式/);assert.match(dispatch,/最後交 CEO 審核/);
  await click('copy');await waitText('status','已複製');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),dispatch);assert.equal(apiRequests.length,before);
});
check('link settings reject external/credential URLs; save known official links only, manual open no auto-send',async()=>{
  await click('settingsBtn');assert.equal(await page.locator('#fields input').count(),8);
  await fill('url-ceo','https://evil.invalid/c/123');await click('save');await waitText('settingsStatus','有效網址');assert.equal(await page.locator('#settings').isVisible(),true);
  await fill('url-ceo','https://user:pass@chatgpt.com/c/test');await click('save');assert.match(await read('settingsStatus'),/有效網址/);
  await fill('url-ceo','https://chatgpt.com/c/test-ceo');await click('save');assert.equal(await page.locator('#settings').isHidden(),true);
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('personal-ai-team-links-v1')));assert.deepEqual(stored,{ceo:'https://chatgpt.com/c/test-ceo'});
  await page.locator('#departments .dept button').first().click();assert.deepEqual(await page.evaluate(()=>window.__opened),['https://chatgpt.com/c/test-ceo','_blank','noopener,noreferrer']);
});
check('disabled session authenticates without mock controls or task upload',async()=>{
  await connect();assert.match(await read('workerStatus'),/AI 已停用/);assert.equal(await page.locator('#mockControls').isHidden(),true);
  assert.equal(calls().length,0);await click('disconnect');await waitText('workerStatus','已撤銷');assert.equal(await page.locator('#result').isHidden(),true);
  await restart({mode:'mock'});await page.reload();await page.waitForFunction(()=>document.querySelectorAll('#departments .dept').length===8);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('personal-ai-team-links-v1')).ceo),'https://chatgpt.com/c/test-ceo');
});
check('mock session: secure HttpOnly Strict cookie, CSRF not in storage, budget 0/100',async()=>{
  await connect();assert.match(await read('workerStatus'),/僅本機模擬/);await waitText('callAmount','0 / 100');
  const c=(await context.cookies()).find(c=>c.name==='__Host-pat05b');assert.ok(c);assert.equal(c.secure,true);assert.equal(c.httpOnly,true);assert.equal(c.sameSite,'Strict');
  assert.ok(!(await page.evaluate(()=>document.cookie)).includes('__Host-pat05b'));assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['personal-ai-team-links-v1']);assert.equal(await page.evaluate(()=>sessionStorage.length),0);
});
check('explicit consent and privacy/purpose guard send zero classification requests',async()=>{
  const before=calls().length;await fill('taskInput','比較公開商品規格');await page.locator('#purpose').selectOption('professional');await click('mockAnalyze');await waitText('analysisStatus','未送出');
  await fill('taskInput','虛構薪資跟貸款');await submit();await waitText('analysisStatus','未送出');
  await fill('taskInput','比較公開商品規格');await page.locator('#provider').selectOption('gemini');await page.locator('#purpose').selectOption('personal');await submit();await waitText('analysisStatus','未送出');assert.equal(calls().length,before);
});
check('OpenAI mock and explicit same-ID retry use only one simulated charge',async()=>{
  await page.locator('#provider').selectOption('openai');await page.locator('#purpose').selectOption('professional');await submit();await waitText('analysisStatus','模擬完成');
  await waitText('callAmount','1 / 100');assert.equal(await read('spentAmount'),'NT$0.01');const id=calls().at(-1).id;assert.match(id,/^[0-9a-f-]{36}$/);
  await submit();await waitText('analysisStatus','未重扣');assert.equal(calls().at(-1).id,id);assert.equal(await read('callAmount'),'1 / 100');assert.equal(await read('spentAmount'),'NT$0.01');
});
check('Gemini distinct logical operation shares same budget',async()=>{
  const prev=calls().at(-1).id;await page.locator('#provider').selectOption('gemini');await page.locator('#purpose').selectOption('professional');await submit();await waitText('analysisStatus','模擬完成');
  assert.notEqual(calls().at(-1).id,prev);assert.equal(await read('callAmount'),'2 / 100');assert.equal(await read('spentAmount'),'NT$0.03');
});
check('lost response after SQLite settlement: no auto-retry; reconnect and explicit same ID replay',async()=>{
  await fill('taskInput','比較公開產品價格');await page.locator('#provider').selectOption('openai');
  let intercepted=0;const route=async r=>{const actual=await r.fetch();assert.equal(actual.status(),200);intercepted++;await r.abort('failed')};
  await page.route('**/api/ai/classify',route);const count=calls().length;await submit();await waitText('analysisStatus','可能已記帳');assert.equal(intercepted,1);assert.equal(calls().length,count+1);const id=calls().at(-1).id;
  await page.unroute('**/api/ai/classify',route);await connect();await waitText('callAmount','3 / 100');await submit();await waitText('analysisStatus','未重扣');assert.equal(calls().at(-1).id,id);assert.equal(await read('callAmount'),'3 / 100');
});
check('editing while in-flight aborts stale rendering; no retry and ledger requires refresh',async()=>{
  await fill('taskInput','比較公開政策');let release,arrived;const hit=new Promise(r=>arrived=r),gate=new Promise(r=>release=r);
  const route=async r=>{const actual=await r.fetch();arrived();await gate;try{await r.fulfill({response:actual})}catch{}};
  await page.route('**/api/ai/classify',route);await submit();await hit;await fill('taskInput','新的公開任務');release();
  await page.unroute('**/api/ai/classify',route);assert.equal(await page.locator('#result').isHidden(),true);assert.equal(await page.locator('#mockAnalyze').isDisabled(),true);
  await click('refreshBudget');await waitText('callAmount','4 / 100');assert.equal(await page.locator('#mockAnalyze').isEnabled(),true);
});
check('blocked prior-month budget UI shows hold and zero remaining; no new request',async()=>{
  const body={ok:true,paidApiEnabled:false,mode:'mock',budget:{month:'2027-01',currency:'TWD',targetCents:30000,capCents:25000,spentCents:0,reservedCents:0,priorPendingCents:3348,remainingCents:0,calls:0,blocked:true,blockReason:'PRIOR_MONTH_PENDING'}};
  const handler=r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  await page.route('**/api/budget',handler);await click('refreshBudget');await waitText('budgetMessage','前月未結算');
  assert.equal(await read('priorAmount'),'NT$33.48');assert.equal(await read('remainingAmount'),'NT$0.00');assert.equal(await page.locator('#mockAnalyze').isDisabled(),true);
  await page.unroute('**/api/budget',handler);await click('refreshBudget');await waitText('callAmount','4 / 100');
});
check('forged budget response refuses data, clears session UI; no provider dispatch',async()=>{
  const bad=r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,paidApiEnabled:true,mode:'mock',budget:{}})});
  await page.route('**/api/budget',bad);await click('refreshBudget');await waitText('workerStatus','帳本更新失敗');assert.equal(await page.locator('#mockControls').isHidden(),true);
  await page.unroute('**/api/budget',bad);await connect();
});
check('logout clears cookie and task result, reload preserves ONLY chat link settings',async()=>{
  await click('disconnect');await waitText('workerStatus','已撤銷');assert.equal(await value('taskInput'),'');assert.equal(await page.locator('#result').isHidden(),true);
  assert.ok(!(await context.cookies()).some(c=>c.name==='__Host-pat05b'));
  await page.reload();assert.equal(await page.locator('#mockControls').isHidden(),true);assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['personal-ai-team-links-v1']);
  assert.equal(await page.evaluate(()=>sessionStorage.length),0);assert.deepEqual(errors,[]);
});
check('workerd simulated non-loopback staging always disabled even with fake provider keys and mis-set live/mock',async()=>{
  if(context){await context.close();context=null}
  const stage='https://staging.example.test',access={aud:'stage-aud-fixture',identity:{email:'owner@example.test'}};
  for(const mode of ['mock','live']){
    await restart({stage:true,mode,access});
    const h=await req('/health',{},stage);assert.equal(h.status,200);assert.equal((await h.json()).mode,'disabled');
    for(const p of ['/','/style.css','/app.js'])assert.equal((await req(p,{},stage)).status,200);
    const s=await req('/api/session',{headers:{'X-PAT-Session':'1'}},stage);assert.equal(s.status,200);const sd=await s.json(),cookie=s.headers.get('Set-Cookie').split(';')[0];
    const b=await req('/api/budget',{headers:{Cookie:cookie}},stage);assert.equal(b.status,200);assert.equal((await b.json()).budget,null);
    const a=await req('/api/ai/classify',{method:'POST',headers:{Cookie:cookie,Origin:stage,'X-PAT-CSRF':sd.csrf,'X-PAT-Request-Id':randomUUID(),'Content-Type':'application/json'},body:'garbage'},stage);assert.equal(a.status,409);assert.equal((await a.json()).error.code,'AI_DISABLED');
  }
  await restart({stage:true,placeholder:true,access});assert.equal((await req('/',{},'https://staging.invalid')).status,503);
});
check('zero outbound provider requests and no browser non-loopback network requests',async()=>{assert.equal(external,0);assert.equal(browserExternal,0)});
try{for(const [name,fn] of cases){await fn();passed++;console.log('PASS',name)}console.log(JSON.stringify({passed,total:cases.length,compatibilityDate:date,external,browserExternal,apiRequests:apiRequests.length}))}
catch(e){console.error('FAIL after',passed,'checks',e);process.exitCode=1}
finally{if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});if(mf)await mf.dispose()}
