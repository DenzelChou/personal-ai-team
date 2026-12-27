// Actual local workerd/SQLite test. No Wrangler deploy, credentials or external API.
// From repository root: npm install --prefix .runtime-04b --save-exact miniflare@5.20261217.1
// node worker/runtime-tests/step04b.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {connectLedger} from '../src/budget.js';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const root=path.join(repo,'worker/src');
const require=createRequire(path.join(process.env.PAT_RUNTIME_DIR||path.join(repo,'.runtime-04b'),'package.json'));
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const state=mkdtempSync(path.join(tmpdir(),'pat-step04b-'));
const compatibilityDate=process.env.PAT_COMPAT_DATE||'2026-12-17';
const origin='https://denzelchou.github.io';
const token='TEST_ONLY_TOKEN_NOT_FOR_PRODUCTION_12345';
const payload={task:'比較公開商品規格',provider:'openai',consent:true,dataClass:'public',purpose:'professional'};
let out=0,passed=0,mf;
const suites=[];
function check(name,fn){suites.push([name,fn]);}
function start(mode='mock',{tokenEnabled=true,ledgerEnabled=true}={}){
  const bindings={AI_MODE:mode,ALLOWED_ORIGIN:origin,OPENAI_API_KEY:'FAKE_TEST_ONLY',GEMINI_API_KEY:'FAKE_TEST_ONLY'};
  if(tokenEnabled)bindings.API_ACCESS_TOKEN=token;
  const options=convertV4MiniflareOptions({modules:true,modulesRoot:root,scriptPath:path.join(root,'phase04.js'),
    compatibilityDate,bindings,durableObjects:ledgerEnabled?{BUDGET_LEDGER:{className:'BudgetLedger',useSQLite:true}}:{},
    cf:false,outboundService:async()=>{out++;return new Response('External transport prohibited',{status:503});}});
  for(const p of readdirSync(root).filter(x=>x.endsWith('.js')))
    options.workers[0].config.manifest.modules[p]={type:'esm',contents:readFileSync(path.join(root,p),'utf8')};
  options.resourcePersistencePath=state;options.logRequests=false;options.enableDevRegistry=false;
  return new Miniflare(options);
}
async function restart(mode='mock',opts){if(mf)await mf.dispose();mf=start(mode,opts);}
const req=(url,body,headers={},method=body===undefined?'GET':'POST')=>mf.dispatchFetch('https://pat-test.invalid'+url,{
  method,headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},
  ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})
});
async function json(url,body,headers,status=200){const r=await req(url,body,headers);assert.equal(r.status,status);return r.json();}
async function ledger(mode='mock'){return connectLedger(await mf.getDurableObjectNamespace('BUDGET_LEDGER'),mode);}
const status=async()=>(await json('/api/budget')).budget;
let saved,blocked;
check('health and original rules endpoint',async()=>{
  assert.equal((await json('/health')).paidApiEnabled,false);
  assert.equal((await json('/api/classify',{task:'多益考試'})).result.lead,'study');
});
check('missing, wrong owner tokens rejected',async()=>{
  for(const authorization of ['', 'Bearer invalid']) {
    await json('/api/ai/classify',payload,{Authorization:authorization},401);
    await json('/api/budget',undefined,{Authorization:authorization},401);
  }
});
check('wrong origin rejected, valid CORS response',async()=>{
  await json('/api/ai/classify',payload,{Origin:'https://wrong.invalid'},403);
  const r=await req('/api/budget');assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
  assert.equal(r.headers.get('Cache-Control'),'no-store'); assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
});
check('CORS preflight allowed only for expected method/headers',async()=>{
  for(const [url,method] of [['/api/budget','GET'],['/api/ai/classify','POST']]){
    const h={'Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization,content-type'};
    const r=await req(url,undefined,h,'OPTIONS');assert.equal(r.status,204);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
    assert.equal((await req(url,undefined,{...h,'Access-Control-Request-Headers':'x-unapproved'},'OPTIONS')).status,400);
  }
});
check('malformed data, body size, method and media type rejected',async()=>{
  await json('/api/ai/classify','{',{},400);
  await json('/api/ai/classify',{...payload,model:'arbitrary'}, {},400);
  await json('/api/ai/classify',{...payload,task:'a'.repeat(17000)}, {},413);
  await json('/api/ai/classify',payload,{'Content-Type':'text/plain'},415);
  assert.equal((await req('/api/ai/classify')).status,405);
});
check('private or unconsented input falls back without budget debit',async()=>{
  const before=await status();
  for(const body of [{...payload,consent:false},{...payload,dataClass:'sensitive'},{...payload,task:'我的薪資與貸款'},{...payload,provider:'gemini',purpose:'personal'}]){
    const r=await json('/api/ai/classify',body);assert.equal(r.reason,'CONSENT_OR_PRIVACY_RESTRICTION');assert.equal(r.mode,'rules');
  }
  assert.deepEqual(await status(),before);
});
check('internal ledger routes cannot be accessed via public worker',async()=>{
  for(const p of ['/reserve','/settle','/status'])assert.equal((await req(p,{})).status,404);
});
check('both provider mocks execute and share actual SQLite ledger',async()=>{
  for(const provider of ['openai','gemini']){
    const r=await json('/api/ai/classify',{...payload,provider});
    assert.equal(r.mode,'mock');assert.equal(r.provider,provider);assert.equal(r.simulated,true);
    assert.equal(r.paidApiEnabled,false);assert.equal(r.result.reviewBy,'ceo');
  }
  const b=await status();assert.equal(b.spentCents,3);assert.equal(b.reservedCents,0);assert.equal(b.calls,2);
});
check('30 concurrent reservations: cap stays atomic across providers',async()=>{
  const l=await ledger();
  const all=await Promise.all(Array.from({length:30},(_,i)=>l.reserve(i%2?'gemini':'openai',randomUUID())));
  const yes=all.filter(x=>x.ok),no=all.filter(x=>!x.ok);
  assert.ok(yes.length&&no.length);assert.ok(no.every(x=>x.reason==='BUDGET_LIMIT'));
  const b=await l.status();assert.equal(b.reservedCents,yes.reduce((n,r)=>n+r.amountCents,0));
  assert.ok(b.spentCents+b.reservedCents<=25000);assert.equal(b.calls,yes.length+2);
  console.log('  concurrency:',JSON.stringify({approved:yes.length,rejected:no.length,...b}));
  assert.equal((await l.reserve('gemini',yes[0].id)).reason,'DUPLICATE_REQUEST');
  assert.equal((await l.settle(yes[0].id,null)).reason,'UNKNOWN_USAGE');
  assert.deepEqual(await l.status(),b);
  const r=await l.settle(yes[0].id,{input:500,output:120});
  assert.equal(r.ok,true);assert.equal(r.budget.reservedCents,b.reservedCents-yes[0].amountCents);
  assert.equal((await l.settle(yes[0].id,{input:500,output:120})).duplicate,true);
  assert.deepEqual(await l.status(),r.budget);
});
check('mock and live ledger namespaces isolated',async()=>{
  const mock=await ledger(),live=await ledger('live');
  assert.ok((await mock.status()).calls>0); assert.equal((await live.status()).calls,0);
});
check('daily request cap on isolated actual SQLite object',async()=>{
  const l=await ledger('test-rate');
  for(let i=0;i<30;i++){const id=randomUUID();assert.equal((await l.reserve('openai',id)).ok,true);assert.equal((await l.settle(id,{input:1,output:1})).ok,true);}
  assert.equal((await l.reserve('openai',randomUUID())).reason,'REQUEST_LIMIT');
  assert.equal((await l.status()).calls,30);
});
check('abnormal usage blocks both providers on isolated actual SQLite object',async()=>{
  const l=await ledger('test-anomaly'),id=randomUUID();
  assert.equal((await l.reserve('openai',id)).ok,true);
  assert.equal((await l.settle(id,{input:1_050_001,output:1})).anomaly,true);
  assert.equal((await l.reserve('gemini',randomUUID())).reason,'BUDGET_BLOCKED');
  blocked=await l.status();assert.equal(blocked.blocked,true);
});
check('budget exhaustion causes local fallback',async()=>{
  const l=await ledger();
  while((await l.reserve('openai',randomUUID())).ok){}
  const r=await json('/api/ai/classify',payload);assert.equal(r.reason,'BUDGET_LIMIT');
  assert.equal(r.paidApiEnabled,false);saved=await status();
});
check('dispose and recreate runtime with same disk: ledger and circuit breaker persist',async()=>{
  await restart();
  assert.deepEqual(await status(),saved);
  assert.deepEqual(await (await ledger('test-anomaly')).status(),blocked);
  console.log('  persisted:',JSON.stringify(saved));
  const dbs=readdirSync(path.join(state,'do','-BudgetLedger')).filter(x=>x.endsWith('.sqlite')&&x!=='metadata.sqlite');
  assert.ok(dbs.length>=3);console.log('  SQLite object databases:',dbs.length);
});
check('production default disabled and attempted live mode never call provider',async()=>{
  for(const m of ['disabled','live']){
    await restart(m);
    const r=await json('/api/ai/classify',payload);assert.equal(r.mode,'rules');
    assert.equal(r.reason,'AI_DISABLED');assert.equal(r.paidApiEnabled,false);
    assert.equal((await json('/api/budget')).budget,null);
  }
});
check('missing API access token fails closed',async()=>{
  await restart('mock',{tokenEnabled:false});await json('/api/ai/classify',payload,{},503);
});
check('missing ledger fails closed and returns local rules',async()=>{
  await restart('mock',{ledgerEnabled:false});const r=await json('/api/ai/classify',payload);
  assert.equal(r.reason,'LEDGER_UNAVAILABLE');assert.equal(r.mode,'rules');await json('/api/budget',undefined,{},503);
});
check('no outgoing fetch attempted',async()=>assert.equal(out,0));

try {
  mf=start();
  for(const [name,fn] of suites){await fn();passed++;console.log('PASS',name);}
  console.log(JSON.stringify({passed,total:suites.length,outboundAttempts:out,compatibilityDate,state}));
} catch(error){console.error('FAIL after',passed,'checks',error);process.exitCode=1;}
finally{if(mf)await mf.dispose();}
