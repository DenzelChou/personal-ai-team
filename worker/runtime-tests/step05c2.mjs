// Offline Wrangler bundle + actual local workerd/SQLite + Chromium virtual CTAP2 authenticator.
// Never contact a real provider, Cloudflare account, or actual personal passkey.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,cpSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {authenticator,secret} from '../passkey/tests/fixtures.js';
const root=fileURLToPath(new URL('../../',import.meta.url)),work=path.join(root,'worker');
const runtimeRequire=createRequire(path.join(process.env.PAT_RUNTIME_DIR||path.join(root,'.runtime-04b'),'package.json'));
const browserRequire=createRequire(path.join(process.env.PAT_BROWSER_DIR||path.join(root,'.runtime-04c'),'package.json'));
const {Miniflare,convertV4MiniflareOptions}=runtimeRequire('miniflare'),{chromium}=browserRequire('playwright');
const pkg=browserRequire('@sparticuz/chromium'),binary=pkg.default||pkg;
const state=mkdtempSync(path.join(tmpdir(),'pat05c2-')),project=path.join(state,'worker'),origin='http://localhost:8791',stage='https://staging.example.test',date='2026-12-17';
mkdirSync(project);mkdirSync(path.join(state,'home'));mkdirSync(path.join(state,'config'));
for(const f of ['src','passkey','wrangler.step05c2-local.toml','wrangler.step05c2-staging.toml'])cpSync(path.join(work,f),path.join(project,f),{recursive:true,filter:s=>!s.endsWith('/.git')});
const wrangler=process.env.PAT_WRANGLER||path.join(root,'.runtime-05a/node_modules/.bin/wrangler');
for(const k of ['local','staging']){
  const r=spawnSync(wrangler,['build','--config','wrangler.step05c2-'+k+'.toml'],{cwd:project,env:{PATH:process.env.PATH,HOME:path.join(state,'home'),XDG_CONFIG_HOME:path.join(state,'config'),CI:'true',WRANGLER_SEND_METRICS:'false'},encoding:'utf8',timeout:60000});
  if(r.status!==0)throw Error('Offline build failed: '+r.stdout+'\n'+r.stderr);
  assert.match(r.stdout,/--dry-run: exiting now/);console.log('PASS offline build',k,(r.stdout.match(/Total Upload: [^\n]+/)||[])[0]);
}
const bundle=path.join(project,'dist/phase05c2.js');assert.ok(existsSync(bundle));
const keys={LEDGER_HMAC_KEY:secret(),PASSKEY_ENROLLMENT_KEY:secret(),PASSKEY_RECOVERY_KEY:secret()};
let mf,browser,context,page,cdp,authID,external=0,browserExternal=0,passed=0,errors=[],api=[],oldCookie;
const cases=[];const check=(name,fn)=>cases.push([name,fn]);
async function restart({mode='mock',staging=false,placeholder=false,withKey=true,noRecovery=false}={}){
 if(mf)await mf.dispose();
 const binding={CANDIDATE_KIND:staging?'staging':'local',APP_ORIGIN:placeholder?'https://staging.invalid':staging?stage:origin,AI_MODE:mode,...keys,OPENAI_API_KEY:'FAKE',GEMINI_API_KEY:'FAKE'};
 if(!withKey)delete binding.LEDGER_HMAC_KEY;if(noRecovery)delete binding.PASSKEY_RECOVERY_KEY;
 const opts=convertV4MiniflareOptions({host:'127.0.0.1',port:8791,modules:true,modulesRoot:path.dirname(bundle),scriptPath:bundle,compatibilityDate:date,compatibilityFlags:['nodejs_compat'],bindings:binding,
   durableObjects:{PASSKEY_GATE:{className:'PasskeyGate05C2',useSQLite:true},SECURE_LEDGER:{className:'BudgetLedger05B',useSQLite:true}},cf:false,
   outboundService:async()=>{external++;return new Response('blocked',{status:503})}});
 opts.resourcePersistencePath=path.join(state,staging?'remote-sim':'local-do');opts.logRequests=false;opts.enableDevRegistry=false;mf=new Miniflare(opts);await mf.ready;
}
const req=(p,opts={},base=origin)=>mf.dispatchFetch(base+p,opts);
const authPost=(p,body,cookie='',base=origin,extra={})=>req(p,{method:'POST',headers:{Origin:base,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','X-PAT-Auth':'1',...(cookie?{Cookie:cookie}:{}),...extra},body:JSON.stringify(body)},base);
const getCookie=(r,name)=>r.headers.getSetCookie().find(c=>c.startsWith(name+'='))?.split(';')[0];
const waitText=(id,s)=>page.waitForFunction(([id,s])=>document.getElementById(id).textContent.includes(s),[id,s]);
const click=id=>page.locator('#'+id).click(),fill=(id,v)=>page.locator('#'+id).fill(v),read=id=>page.locator('#'+id).textContent();
const appCalls=()=>api.filter(x=>x.path==='/api/ai/classify');
async function beginBrowser(button){await click(button);await waitText('status','已取得挑戰');assert.equal(await page.locator('#verify').isVisible(),true)}
async function verifyBrowser(){await click('verify')}
async function loginBrowser(){await beginBrowser('signIn');await Promise.all([page.waitForURL(origin+'/'),verifyBrowser()]);await page.locator('#departments .dept').first().waitFor()}
async function connect(){await click('connect');await waitText('workerStatus','已建立安全工作階段')}
async function enrollment(keyId,button,proof){await page.locator('details').filter({has:page.locator('#'+keyId)}).locator('summary').click();await fill(keyId,proof);await beginBrowser(button);await verifyBrowser();}
check('placeholder and missing server secret fail closed; unauthenticated root goes to public login only',async()=>{
 await restart({withKey:false});assert.equal((await req('/login')).status,503);
 await restart();const r=await req('/',{redirect:'manual'});assert.equal(r.status,303);assert.equal(r.headers.get('Location'),'/login');
 for(const p of ['/app.js','/style.css','/health','/api/session','/api/budget'])assert.equal((await req(p,{headers:{'Cf-Access-Authenticated-User-Email':'fake','Cf-Access-Jwt-Assertion':'fake'}})).status,403);
 assert.equal((await req('/login')).status,200);assert.equal((await req('/login',{},'https://alias.invalid')).status,403);
});
check('actual workerd login/enrollment endpoints require POST same origin and custom intent, wrong key denied',async()=>{
 assert.equal((await req('/auth/begin')).status,405);
 assert.equal((await authPost('/auth/begin',{kind:'enroll',proof:keys.PASSKEY_ENROLLMENT_KEY},'',origin,{Origin:'https://evil.invalid'})).status,403);
 assert.equal((await authPost('/auth/begin',{kind:'enroll',proof:keys.PASSKEY_ENROLLMENT_KEY},'',origin,{'X-PAT-Auth':'0'})).status,403);
 assert.equal((await authPost('/auth/begin',{kind:'enroll',proof:secret()})).status,403);
 assert.equal((await authPost('/auth/begin',{kind:'login'})).status,403);
});
check('Chromium 390x844 login shell no horizontal overflow, WebAuthn virtual CTAP2 with UV',async()=>{
 browser=await chromium.launch({executablePath:process.env.PAT_CHROMIUM||await binary.executablePath(),headless:true,args:['--no-sandbox','--no-zygote','--disable-background-networking','--disable-dev-shm-usage']});
 context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(browserExternal++,r.abort()));
 page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')||p.startsWith('/auth/'))api.push({path:p,id:r.headers()['x-pat-request-id']})});
 cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');
 ({authenticatorId:authID}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}}));
 await page.goto(origin+'/');await page.waitForURL(origin+'/login');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('#departments').count(),0);assert.equal(await page.evaluate(()=>isSecureContext),true);
});
check('actual browser enrolls owner using secret + resident ES256 credential; no login cookie until assertion',async()=>{
 await enrollment('enrollKey','enroll',keys.PASSKEY_ENROLLMENT_KEY);await waitText('status','通行密鑰已建立');
 const cred=(await cdp.send('WebAuthn.getCredentials',{authenticatorId:authID})).credentials;assert.equal(cred.length,1);assert.equal(cred[0].isResidentCredential,true);
 assert.ok(!(await context.cookies()).some(x=>x.name==='__Host-pat05c2'));
 assert.equal((await authPost('/auth/begin',{kind:'enroll',proof:keys.PASSKEY_ENROLLMENT_KEY})).status,403);
});
check('actual browser invalid signature burns challenge; valid retry requires new ceremony and no replay',async()=>{
 await beginBrowser('signIn');const f=(await context.cookies()).find(c=>c.name==='__Host-pat05c2-flow');assert.ok(f);assert.equal(f.httpOnly,true);assert.equal(f.secure,true);assert.equal(f.sameSite,'Strict');
 let captured;const route=async r=>{captured=r.request().postDataJSON();const bad=structuredClone(captured);const bytes=Buffer.from(bad.response.response.signature,'base64url');bytes[bytes.length-1]^=1;bad.response.response.signature=bytes.toString('base64url');await r.continue({postData:JSON.stringify(bad)})};
 await page.route('**/auth/finish',route);await verifyBrowser();await waitText('status','驗證未完成');await page.unroute('**/auth/finish',route);
 assert.ok(captured);assert.equal((await authPost('/auth/finish',captured,f.name+'='+f.value)).status,403);
 assert.ok(!(await context.cookies()).some(x=>x.name==='__Host-pat05c2'));
});
check('real browser Passkey login, secure HttpOnly cookie, protected complete eight-department page',async()=>{
 await loginBrowser();assert.equal(await page.locator('#departments .dept').count(),8);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const c=(await context.cookies()).find(c=>c.name==='__Host-pat05c2');assert.ok(c);assert.equal(c.httpOnly,true);assert.equal(c.secure,true);assert.equal(c.sameSite,'Strict');oldCookie=c.name+'='+c.value;
 assert.ok(!(await page.evaluate(()=>document.cookie)).includes('__Host-pat05c2'));assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
 await fill('taskInput','規劃親子旅遊，查詢天氣和景點價格');await click('analyze');assert.match(await read('lead'),/04｜生活助理/);assert.match(await page.locator('#dispatch').inputValue(),/派工單/);
});
check('authenticated console acquires CSRF without extending expiry; mock OpenAI and replay one charge',async()=>{
 await connect();await waitText('callAmount','0 / 100');
 await fill('taskInput','比較公開商品規格');await page.locator('#purpose').selectOption('professional');await page.locator('#consent').check();await click('mockAnalyze');await waitText('analysisStatus','模擬完成');
 const id=appCalls().at(-1).id;assert.equal(await read('callAmount'),'1 / 100');await page.locator('#consent').check();await click('mockAnalyze');await waitText('analysisStatus','未重扣');assert.equal(appCalls().at(-1).id,id);assert.equal(await read('callAmount'),'1 / 100');
});
check('forged CSRF and cross-origin classify denied; Gemini mock shares ledger',async()=>{
 const payload={task:'比較公開商品規格',provider:'openai',consent:true,dataClass:'public',purpose:'professional'};
 const r=await req('/api/ai/classify',{method:'POST',headers:{Cookie:oldCookie,Origin:origin,'X-PAT-CSRF':secret(),'X-PAT-Request-Id':randomUUID(),'Content-Type':'application/json'},body:JSON.stringify(payload)});assert.equal(r.status,403);
 await page.locator('#provider').selectOption('gemini');await page.locator('#consent').check();await click('mockAnalyze');await waitText('analysisStatus','模擬完成');assert.equal(await read('callAmount'),'2 / 100');assert.equal(await read('spentAmount'),'NT$0.03');
});
check('workerd restart retains owner, session and SQLite ledger, no access policy needed',async()=>{
 await restart();await page.reload();await page.locator('#departments .dept').first().waitFor();await connect();await waitText('callAmount','2 / 100');assert.equal(await read('spentAmount'),'NT$0.03');
});
check('logout revokes session and redirects to login; reload cannot bypass',async()=>{
 const c=(await context.cookies()).find(c=>c.name==='__Host-pat05c2'),cookie=c.name+'='+c.value;
 await Promise.all([page.waitForURL(origin+'/login'),click('disconnect')]);assert.ok(!(await context.cookies()).some(x=>x.name==='__Host-pat05c2'));
 assert.equal((await req('/app.js',{headers:{Cookie:cookie}})).status,403);await page.goto(origin+'/');await page.waitForURL(origin+'/login');
});
check('recovery key requires deliberate fresh enrollment; actual SQLite invalidates previous session and preserves ledger',async()=>{
 await loginBrowser();const c=(await context.cookies()).find(c=>c.name==='__Host-pat05c2');oldCookie=c.name+'='+c.value;
 await page.goto(origin+'/login');await cdp.send('WebAuthn.clearCredentials',{authenticatorId:authID});
 await enrollment('recoverKey','recover',keys.PASSKEY_RECOVERY_KEY);await waitText('status','復原完成');
 assert.equal((await req('/api/budget',{headers:{Cookie:oldCookie}})).status,403);
 assert.equal((await authPost('/auth/begin',{kind:'recover',proof:keys.PASSKEY_RECOVERY_KEY})).status,403);
 assert.ok(!(await context.cookies()).some(x=>x.name==='__Host-pat05c2'));
 await loginBrowser();await connect();await waitText('callAmount','2 / 100');assert.equal(await read('spentAmount'),'NT$0.03');
 assert.deepEqual(errors,[]);
});
check('non-loopback simulated stage real crypto enrollment/login; always disabled with mock/live or fake provider credentials',async()=>{
 await context.close();context=null;
 // Fresh separate SQLite state, generated fixture authenticator. No real network.
 await restart({staging:true,mode:'mock'});const a=await authenticator();
 const b=await authPost('/auth/begin',{kind:'enroll',proof:keys.PASSKEY_ENROLLMENT_KEY},'',stage);assert.equal(b.status,200);const opts=(await b.json()).publicKey;
 const f=await authPost('/auth/finish',{response:await a.register(opts,{origin:stage})},getCookie(b,'__Host-pat05c2-flow'),stage);assert.equal(f.status,200);
 const s=await authPost('/auth/begin',{kind:'login'},'',stage);assert.equal(s.status,200);
 const l=await authPost('/auth/finish',{response:await a.login((await s.json()).publicKey,{origin:stage})},getCookie(s,'__Host-pat05c2-flow'),stage);assert.equal(l.status,200);const cookie=getCookie(l,'__Host-pat05c2');
 for(const mode of ['mock','live']){
   await restart({staging:true,mode});const h=await req('/health',{headers:{Cookie:cookie}},stage);assert.equal((await h.json()).mode,'disabled');
   const csrfRes=await req('/api/session',{headers:{Cookie:cookie,'X-PAT-Session':'1'}},stage);assert.equal(csrfRes.status,200);const csrf=(await csrfRes.json()).csrf;
   const b=await req('/api/budget',{headers:{Cookie:cookie}},stage);assert.equal((await b.json()).budget,null);
   const r=await req('/api/ai/classify',{method:'POST',headers:{Origin:stage,Cookie:cookie,'X-PAT-CSRF':csrf,'Content-Type':'application/json'},body:'not JSON'},stage);assert.equal(r.status,409);
 }
 await restart({staging:true,placeholder:true});assert.equal((await req('/login',{},'https://staging.invalid')).status,503);
});
check('zero outbound or browser non-loopback calls; no real AI/API use',async()=>{assert.equal(external,0);assert.equal(browserExternal,0)});
try{for(const [name,fn] of cases){await fn();passed++;console.log('PASS',name)}console.log(JSON.stringify({passed,total:cases.length,compatibilityDate:date,external,browserExternal,requests:api.length}))}
catch(e){console.error('FAIL after',passed,'checks',e);process.exitCode=1}
finally{if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});if(mf)await mf.dispose()}
