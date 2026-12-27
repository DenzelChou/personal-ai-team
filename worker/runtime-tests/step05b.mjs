// Real local workerd, simulated Cloudflare Access ctx, SQLite DO, and browser.
// Test clock/reconciliation endpoints exist ONLY in the isolated fixture module/DO binding injected here.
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
const chromiumPackage=browserRequire('@sparticuz/chromium'),binary=chromiumPackage.default||chromiumPackage;
const state=mkdtempSync(path.join(tmpdir(),'pat-step05b-')),origin='http://127.0.0.1:8790';
const date='2026-12-17',fixtureAud='pat05b-local-fixture',fixtureOwner='owner@example.invalid';
const secret=randomBytes(32).toString('base64url');
const payload={task:'比較公開商品規格',provider:'openai',consent:true,dataClass:'public',purpose:'professional'};
const usage={input:500,output:120},route={lead:'research',support:[]};
const fixtureModule=`
export {default,BudgetLedger05B,SessionGate05B} from './phase05b.js';
import {SecureLedger05B,BudgetLedger05B} from './budget05b.js';
export class ClockLedgerFixture extends BudgetLedger05B {
  constructor(state){super(state);this.now='2026-12-31T15:59:59Z';this.ledger=new SecureLedger05B(state.storage,()=>new Date(this.now));}
  async fetch(request){
    const p=new URL(request.url).pathname;
    if(request.method==='POST'&&p==='/__clock'){const d=await request.json();this.now=d.now;return Response.json({ok:true});}
    if(request.method==='POST'&&p==='/__reconcile'){const d=await request.json();return Response.json(await this.ledger.settle(d.id,d.usage,d.route,{reconcile:true,billingMonth:d.billingMonth,evidence:d.evidence}));}
    return super.fetch(request);
  }
}
`;
let mf,browser,context,external=0,browserExternal=0,passed=0,a,b,sharedId,clockId,clockId2;
const cases=[];const check=(name,fn)=>cases.push([name,fn]);
function start({access={aud:fixtureAud,identity:{email:fixtureOwner}},mode='mock',withKey=true}={}){
  const bindings={APP_ORIGIN:origin,AI_MODE:mode,ACCESS_AUDIENCE:fixtureAud,OWNER_EMAIL:fixtureOwner,OPENAI_API_KEY:'FAKE',GEMINI_API_KEY:'FAKE'};
  if(withKey)bindings.LEDGER_HMAC_KEY=secret;
  const opts=convertV4MiniflareOptions({host:'127.0.0.1',port:8790,modules:true,modulesRoot:source,scriptPath:path.join(source,'phase05b.js'),
    compatibilityDate:date,bindings,...(access?{access}:{}),
    durableObjects:{SECURE_SESSIONS:{className:'SessionGate05B',useSQLite:true},SECURE_LEDGER:{className:'BudgetLedger05B',useSQLite:true},CLOCK_FIXTURE:{className:'ClockLedgerFixture',useSQLite:true}},
    cf:false,outboundService:async()=>{external++;return new Response('blocked',{status:503});}});
  const manifest=opts.workers[0].config.manifest;
  for(const p of readdirSync(source).filter(x=>x.endsWith('.js')))manifest.modules[p]={type:'esm',contents:readFileSync(path.join(source,p),'utf8')};
  manifest.modules['phase05b-runtime-fixture.js']={type:'esm',contents:fixtureModule};manifest.mainModule='phase05b-runtime-fixture.js';
  opts.logRequests=false;opts.enableDevRegistry=false;opts.resourcePersistencePath=state;
  return new Miniflare(opts);
}
async function restart(opts){if(mf)await mf.dispose();mf=start(opts);await mf.ready;}
async function req(path,{method='GET',body,headers={},session,id}={}){
  return mf.dispatchFetch(origin+path,{method,headers:{...(session?{Cookie:session.cookie}:{}),
    ...(method==='POST'?{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json',...(session?{'X-PAT-CSRF':session.csrf}:{}),...(id?{'X-PAT-Request-Id':id}:{})}:{}),...headers},
    ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
}
async function response(path,opts,status=200){const r=await req(path,opts);assert.equal(r.status,status);return {r,body:await r.json()};}
async function session(){
  const {r,body}=await response('/api/session',{headers:{'X-PAT-Session':'1'}});
  assert.equal(body.ok,true);const c=r.headers.get('Set-Cookie');assert.match(c,/HttpOnly; Secure; SameSite=Strict/);
  assert.match(body.csrf,/^[0-9a-f]{64}$/);
  return {cookie:c.split(';')[0],csrf:body.csrf};
}
const post=(session,id,body=payload,headers={})=>response('/api/ai/classify',{method:'POST',session,id,body,headers});
const budget=async session=>(await response('/api/budget',{session})).body.budget;
async function clockCall(endpoint,body={}){
  const ns=await mf.getDurableObjectNamespace('CLOCK_FIXTURE'),stub=ns.get(ns.idFromName('pat05b-clock-fixture'));
  const r=await stub.fetch('https://clock.internal/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(r.status,200);return r.json();
}
const hashes={owner:'a'.repeat(64),fingerprint:'b'.repeat(64)};
check('actual runtime denies missing Access even with spoofed email/JWT headers',async()=>{
  await restart({access:null});for(const path of ['/','/health','/api/session','/api/budget']){
    const r=await req(path,{headers:{'Cf-Access-Authenticated-User-Email':fixtureOwner,'Cf-Access-Jwt-Assertion':'fake','X-PAT-Session':'1'}});
    assert.equal(r.status,403);}
});
check('actual simulated Access wrong audience and wrong owner fail closed',async()=>{
  await restart({access:{aud:'other',identity:{email:fixtureOwner}}});assert.equal((await req('/health')).status,403);
  await restart({access:{aud:fixtureAud,identity:{email:'someone@example.invalid'}}});assert.equal((await req('/health')).status,403);
  await restart();
});
check('owner authenticated; direct HTML and JS protected, headers, no CORS preflight',async()=>{
  const r=await req('/');assert.equal(r.status,200);assert.match(await r.text(),/05B 本機安全測試/);
  assert.match(r.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.equal((await req('/app.js')).status,200);const pre=await req('/api/ai/classify',{method:'OPTIONS'});
  assert.equal(pre.status,405);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),null);
});
check('session header, session cookie and origin required before API',async()=>{
  await response('/api/session',{},403);await response('/api/session',{headers:{'X-PAT-Session':'1',Origin:'https://wrong.invalid'}},403);
  await response('/api/budget',{},403);await response('/api/ai/classify',{method:'POST',body:payload,id:randomUUID()},403);
  a=await session();b=await session();assert.notEqual(a.cookie,b.cookie);assert.notEqual(a.csrf,b.csrf);
  assert.equal((await budget(a)).calls,0);
});
check('wrong CSRF, missing origin, cross-site, invalid request ID and malformed input denied without charge',async()=>{
  const id=randomUUID();
  for(const h of [{'X-PAT-CSRF':b.csrf},{Origin:''},{Origin:'https://evil.invalid'},{'Sec-Fetch-Site':'cross-site'}]){
    await response('/api/ai/classify',{method:'POST',session:a,id,body:payload,headers:h},403);}
  await response('/api/ai/classify',{method:'POST',session:a,id:'invalid',body:payload},400);
  await response('/api/ai/classify',{method:'POST',session:a,id,body:'{'},400);
  await response('/api/ai/classify',{method:'POST',session:a,id,body:{...payload,task:'a'.repeat(17000)}},413);
  assert.equal((await budget(a)).calls,0);
});
check('two separate session cookies same ID concurrent: one SQLite claim, one simulated charge',async()=>{
  sharedId=randomUUID();
  const results=await Promise.all(Array.from({length:16},(_,i)=>post(i%2?a:b,sharedId)));
  assert.equal(results.filter(x=>x.body.mode==='mock'&&x.body.replayed===false).length,1);
  assert.ok(results.every(x=>x.body.mode==='mock'||x.body.reason==='REQUEST_PENDING'));
  const s=await budget(a);assert.equal(s.calls,1);assert.equal(s.spentCents,1);assert.equal(s.reservedCents,0);
  console.log('  16 simultaneous requests, charged calls:',s.calls);
});
check('completed cross-session replay returns sanitized result, changed input rejects 409',async()=>{
  const {body}=await post(b,sharedId);assert.equal(body.replayed,true);assert.equal(body.estimatedCostCents,1);
  assert.equal(body.result.lead,'research');
  await response('/api/ai/classify',{method:'POST',session:a,id:sharedId,body:{...payload,task:'不同公開任務'}},409);
  assert.equal((await budget(a)).calls,1);
});
check('Gemini mock uses shared ledger; private and unconsented requests never claim',async()=>{
  const g=await post(a,randomUUID(),{...payload,provider:'gemini'});assert.equal(g.body.mode,'mock');assert.equal(g.body.estimatedCostCents,2);
  for(const data of [{...payload,consent:false},{...payload,task:'虛構薪資及貸款'},{...payload,provider:'gemini',purpose:'personal'}]){
    const r=await post(b,randomUUID(),data);assert.equal(r.body.reason,'CONSENT_OR_PRIVACY_RESTRICTION');}
  const s=await budget(b);assert.equal(s.spentCents,3);assert.equal(s.calls,2);
});
check('internal claim/settle/reconcile/clock routes unreachable through public Worker',async()=>{
  for(const p of ['/claim','/settle','/__reconcile','/__clock','/api/reconcile'])assert.equal((await req(p,{method:'POST',session:a,body:{}})).status,404);
});
check('logout requires CSRF; real SQLite session revoke, other session remains valid',async()=>{
  await response('/api/logout',{method:'POST',session:a,body:{},headers:{'X-PAT-CSRF':b.csrf}},403);
  const {r}=await response('/api/logout',{method:'POST',session:a,body:{}});assert.match(r.headers.get('Set-Cookie'),/Max-Age=0/);
  await response('/api/budget',{session:a},403);assert.equal((await budget(b)).calls,2);
});
check('actual Chromium mobile viewport same-origin login/session, CSRF, mock and logout',async()=>{
  browser=await chromium.launch({executablePath:process.env.PAT_CHROMIUM||await binary.executablePath(),headless:true,args:['--no-sandbox','--no-zygote','--disable-background-networking','--disable-dev-shm-usage']});
  context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(browserExternal++,r.abort()));
  const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#connect').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已建立'));
  const cookies=await context.cookies();const cookie=cookies.find(c=>c.name==='__Host-pat05b');assert.ok(cookie);assert.equal(cookie.httpOnly,true);assert.equal(cookie.secure,true);assert.equal(cookie.sameSite,'Strict');
  assert.ok(!(await page.evaluate(()=>document.cookie)).includes('__Host-pat05b'));
  await page.locator('#task').fill('比較公開商品規格');await page.locator('#consent').check();await page.locator('#submit').click();
  await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('"mock"'));
  const rs=JSON.parse(await page.locator('#result').textContent());assert.equal(rs.mode,'mock');assert.equal(rs.budget.calls,3);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await page.locator('#logout').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已結束'));
  assert.ok(!(await context.cookies()).some(c=>c.name==='__Host-pat05b'));assert.deepEqual(errors,[]);
  await context.close();context=null;await browser.close();browser=null;
});
check('real SQLite clock fixture cross Taipei midnight: two pending holds block both models',async()=>{
  clockId=randomUUID();clockId2=randomUUID();
  await clockCall('__clock',{now:'2026-12-31T15:59:59Z'});
  for(const [id,provider] of [[clockId,'openai'],[clockId2,'gemini']])assert.equal((await clockCall('claim',{id,provider,...hashes})).ok,true);
  await clockCall('__clock',{now:'2026-12-31T16:00:00Z'});
  const s=await clockCall('status');assert.equal(s.month,'2027-01');assert.equal(s.priorPendingCents,3348);assert.equal(s.remainingCents,0);
  for(const provider of ['openai','gemini'])assert.equal((await clockCall('claim',{id:randomUUID(),provider,...hashes})).reason,'PRIOR_MONTH_PENDING');
  assert.equal((await clockCall('settle',{id:clockId,usage,route})).reason,'PRIOR_MONTH_PENDING');
  console.log('  cross-month SQLite retained cents:',s.priorPendingCents);
});
check('restart retains real SQLite replay record, sessions and prior-month block',async()=>{
  await restart();assert.equal((await budget(b)).calls,3);
  assert.equal((await post(b,sharedId)).body.replayed,true);assert.equal((await budget(b)).spentCents,4);
  await clockCall('__clock',{now:'2027-01-01T00:00:00Z'});
  assert.equal((await clockCall('status')).priorPendingCents,3348);
});
check('isolated SQLite mock reconciliation evidence: one hold remains until both accounted',async()=>{
  const evidence='SIMULATED_RECONCILIATION_ONLY';
  assert.equal((await clockCall('__reconcile',{id:clockId,usage,route,billingMonth:'2027-01',evidence:'invalid'})).reason,'RECONCILIATION_EVIDENCE_REQUIRED');
  const r=await clockCall('__reconcile',{id:clockId,usage,route,billingMonth:'2027-01',evidence});assert.equal(r.ok,true);assert.equal(r.budget.priorPendingCents,1914);assert.equal(r.budget.spentCents,1);
  assert.equal((await clockCall('claim',{id:randomUUID(),provider:'openai',...hashes})).reason,'PRIOR_MONTH_PENDING');
  const f=await clockCall('__reconcile',{id:clockId2,usage,route,billingMonth:'2026-12',evidence});assert.equal(f.ok,true);assert.equal(f.budget.priorPendingCents,0);
  assert.equal((await clockCall('claim',{id:randomUUID(),provider:'openai',...hashes})).ok,true);
});
check('pilot daily total five across two providers; replay does not consume slot',async()=>{
  for(let i=0;i<2;i++)assert.equal((await post(b,randomUUID())).body.mode,'mock');
  assert.equal((await budget(b)).calls,5);assert.equal((await post(b,randomUUID())).body.reason,'REQUEST_LIMIT');
  assert.equal((await post(b,sharedId)).body.replayed,true);assert.equal((await budget(b)).calls,5);
});
check('disabled and attempted live settings stay rules; missing secret fails closed',async()=>{
  for(const mode of ['disabled','live']){
    await restart({mode});
    const r=await post(b,randomUUID());assert.equal(r.body.reason,'AI_DISABLED');assert.equal(r.body.paidApiEnabled,false);
    assert.equal((await response('/api/budget',{session:b})).body.budget,null);
  }
  await restart({withKey:false});assert.equal((await req('/health')).status,503);
});
check('zero provider/outbound fetch attempts and zero browser non-loopback requests',async()=>{assert.equal(external,0);assert.equal(browserExternal,0);});
try{
  for(const [name,fn] of cases){await fn();passed++;console.log('PASS',name);}
  console.log(JSON.stringify({passed,total:cases.length,compatibilityDate:date,external,browserExternal}));
}catch(e){console.error('FAIL after',passed,'checks',e);process.exitCode=1;}
finally{if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});if(mf)await mf.dispose();}
