import test from 'node:test';
import assert from 'node:assert/strict';
import {SessionStore,SESSION_MS,ownerContext,sameSource,requestIdOK,fingerprint,cookieValue,COOKIE,sessionCookie} from '../src/security05b.js';
import {SecureLedger05B,PILOT_DAY,PILOT_MONTH} from '../src/budget05b.js';
import {boundedMockCall,readBoundedJSON} from '../src/phase05b.js';
import {mockTransport} from '../src/phase04.js';
import {MODELS} from '../src/providers.js';

class MemoryStorage {
  constructor(){this.data=new Map();this.tail=Promise.resolve();}
  transaction(fn){
    const job=this.tail.then(async()=>{const next=structuredClone(this.data);const result=await fn({get:async k=>structuredClone(next.get(k)),put:async(k,v)=>{next.set(k,structuredClone(v));}});this.data=next;return result;});
    this.tail=job.catch(()=>{});return job;
  }
}
const hash=x=>x.repeat(64),owner=hash('a'),other=hash('b'),fp=hash('c'),token=hash('d'),csrf=hash('e');
const id=()=>crypto.randomUUID(), key='TEST_ONLY_RANDOM_SECRET_FINGERPRINT_KEY_ABCDE1234567';
const origin='http://127.0.0.1:8790',env={APP_ORIGIN:origin,ACCESS_AUDIENCE:'fixture',OWNER_EMAIL:'owner@example.invalid',LEDGER_HMAC_KEY:key};
const ctx=(email='owner@example.invalid',aud='fixture')=>({access:{aud,getIdentity:async()=>({email})}});
const req=(headers={},url=origin+'/api/ai/classify')=>new Request(url,{headers});
const claim=(idValue=id(),provider='openai',ownerValue=owner,fingerprintValue=fp)=>({id:idValue,owner:ownerValue,provider,fingerprint:fingerprintValue});
const usage={input:500,output:120},route={lead:'research',support:[],reason:'DO NOT STORE PROVIDER PROSE'};
function ledgerSetup(start='2026-12-28T00:00:00Z'){
  let now=new Date(start);const storage=new MemoryStorage(),ledger=new SecureLedger05B(storage,()=>now);
  return {ledger,storage,clock:x=>{now=new Date(x);}};
}

test('05B owner context trusts platform Access audience and identity only',async()=>{
  assert.equal((await ownerContext(req({'Cf-Access-Authenticated-User-Email':env.OWNER_EMAIL}),env,{})).code,'ACCESS_REQUIRED');
  assert.equal((await ownerContext(req(),env,ctx('stranger@example.invalid'))).code,'OWNER_REQUIRED');
  assert.equal((await ownerContext(req(),env,ctx(env.OWNER_EMAIL,'other'))).code,'ACCESS_REQUIRED');
  const ok=await ownerContext(req(),env,ctx());assert.equal(ok.ok,true);assert.match(ok.owner,/^[0-9a-f]{64}$/);
  assert.notEqual(ok.owner,env.OWNER_EMAIL);
});
test('05B wrong host, configuration, provider access failure fail closed',async()=>{
  assert.equal((await ownerContext(req({},'https://wrong.invalid'),env,ctx())).ok,false);
  assert.equal((await ownerContext(req(),{...env,LEDGER_HMAC_KEY:''},ctx())).status,503);
  assert.equal((await ownerContext(req(),env,{access:{aud:'fixture',getIdentity:async()=>{throw Error('failure');}}})).ok,false);
});
test('05B same-origin writes, absent origin, null and cross-site rejection',()=>{
  assert.equal(sameSource(req({Origin:origin,'Sec-Fetch-Site':'same-origin'}),origin,true),true);
  for(const h of [{},{Origin:'null'},{Origin:'https://wrong.invalid'},{Origin:origin,'Sec-Fetch-Site':'cross-site'},{Origin:origin,'Sec-Fetch-Site':'same-site'}])
    assert.equal(sameSource(req(h),origin,true),false);
  assert.equal(sameSource(req({'Sec-Fetch-Site':'cross-site'}),origin,false),false);
});
test('05B request IDs canonical UUIDv4 and HMAC changes with owner or payload',async()=>{
  assert.equal(requestIdOK(id()),true);assert.equal(requestIdOK('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),false);
  assert.equal(await fingerprint(key,[owner,'a']),await fingerprint(key,[owner,'a']));
  assert.notEqual(await fingerprint(key,[owner,'a']),await fingerprint(key,[other,'a']));
  assert.notEqual(await fingerprint(key,[owner,'a']),await fingerprint(key,[owner,'b']));
});
test('05B cookie HttpOnly Secure SameSite Strict and duplicate cookie rejected',()=>{
  assert.match(sessionCookie(token),/Path=\/; Max-Age=900; HttpOnly; Secure; SameSite=Strict/);
  assert.equal(cookieValue(req({Cookie:COOKIE+'='+token})),token);
  assert.equal(cookieValue(req({Cookie:COOKIE+'='+token+'; '+COOKIE+'='+csrf})),null);
});
test('05B session bound to owner and CSRF, expiry without extension',async()=>{
  let now=1000;const s=new SessionStore(new MemoryStorage(),()=>now);
  assert.equal((await s.create(owner,token,csrf,null)).ok,true);
  assert.equal((await s.check(owner,token,csrf,true)).ok,true);
  assert.equal((await s.check(other,token,csrf,true)).ok,false);
  assert.equal((await s.check(owner,token,other,true)).ok,false);
  now+=SESSION_MS;assert.equal((await s.check(owner,token,csrf,true)).ok,false);
});
test('05B session rotation and revoke invalidate prior session only',async()=>{
  const s=new SessionStore(new MemoryStorage(),()=>1000),newToken=hash('1');
  await s.create(owner,token,csrf,null);await s.create(owner,newToken,csrf,token);
  assert.equal((await s.check(owner,token,csrf,true)).ok,false);
  assert.equal((await s.check(owner,newToken,csrf,true)).ok,true);
  assert.equal((await s.revoke(owner,newToken,other)).ok,false);
  assert.equal((await s.revoke(owner,newToken,csrf)).ok,true);
  assert.equal((await s.check(owner,newToken,csrf,true)).ok,false);
});
test('05B session cap and old expired sessions pruned',async()=>{
  let now=0;const s=new SessionStore(new MemoryStorage(),()=>now);
  for(let i=0;i<16;i++)assert.equal((await s.create(owner,i.toString(16).padStart(64,'0'),csrf,null)).ok,true);
  assert.equal((await s.create(owner,token,csrf,null)).reason,'SESSION_LIMIT');
  now+=SESSION_MS;assert.equal((await s.create(owner,token,csrf,null)).ok,true);
});
test('05B concurrent replay claims exactly once, no raw task stored',async()=>{
  const {ledger,storage}=ledgerSetup(),d=claim();
  const results=await Promise.all(Array.from({length:20},()=>ledger.claim(d)));
  assert.equal(results.filter(x=>x.ok).length,1);assert.ok(results.filter(x=>!x.ok).every(x=>x.reason==='REQUEST_PENDING'));
  assert.equal((await ledger.status()).calls,1);
  await ledger.settle(d.id,usage,route);
  const replay=await ledger.claim(d);assert.equal(replay.reason,'REQUEST_REPLAY');
  assert.equal(replay.chargeCents,1);assert.deepEqual(replay.route,{lead:'research',support:[]});
  assert.equal((await ledger.status()).spentCents,1);
  assert.ok(!JSON.stringify([...storage.data]).includes(route.reason));
});
test('05B same request ID with changed owner/provider/fingerprint conflicts',async()=>{
  const {ledger}=ledgerSetup(),d=claim();await ledger.claim(d);
  for(const x of [{...d,owner:other},{...d,provider:'gemini'},{...d,fingerprint:other}])assert.equal((await ledger.claim(x)).reason,'REQUEST_CONFLICT');
  assert.equal((await ledger.status()).calls,1);
});
test('05B pilot 5/day and combined providers shared ledger, same request still replayable',async()=>{
  const {ledger}=ledgerSetup();
  for(let i=0;i<PILOT_DAY;i++){const d=claim(id(),i%2?'gemini':'openai');assert.equal((await ledger.claim(d)).ok,true);await ledger.settle(d.id,usage,route);}
  assert.equal((await ledger.claim(claim())).reason,'REQUEST_LIMIT');assert.equal((await ledger.status()).calls,5);
});
test('05B monthly 100-call limit independent of daily limit',async()=>{
  const {ledger,clock}=ledgerSetup('2026-12-01T00:00:00Z');
  for(let d=1;d<=20;d++){clock('2026-12-'+String(d).padStart(2,'0')+'T00:00:00Z');for(let i=0;i<5;i++){const c=claim();assert.equal((await ledger.claim(c)).ok,true);await ledger.settle(c.id,usage,route);}}
  clock('2026-12-21T00:00:00Z');assert.equal((await ledger.claim(claim())).reason,'REQUEST_LIMIT');assert.equal((await ledger.status()).calls,PILOT_MONTH);
});
test('05B original 250 TWD maximum preserved across days and shared providers',async()=>{
  const {ledger,clock}=ledgerSetup('2026-12-01T00:00:00Z');
  let accepted=0;
  for(let day=1;day<=7;day++){clock('2026-12-'+String(day).padStart(2,'0')+'T00:00:00Z');for(let i=0;i<5;i++){const r=await ledger.claim(claim(id(),'gemini'));if(r.ok)accepted++;else assert.equal(r.reason,'BUDGET_LIMIT');}}
  assert.equal(accepted,13);assert.equal((await ledger.status()).reservedCents,24882);assert.equal((await ledger.status()).remainingCents,118);
});
test('05B unknown usage retains reservation and blocks automatic settlement',async()=>{
  const {ledger}=ledgerSetup(),d=claim();await ledger.claim(d);await ledger.unknown(d.id);
  assert.equal((await ledger.claim(d)).reason,'REQUEST_UNKNOWN');assert.equal((await ledger.settle(d.id,usage,route)).reason,'RECONCILIATION_REQUIRED');
  assert.equal((await ledger.status()).reservedCents,1434);
});
test('05B Taipei midnight cross-month pending blocks both providers, no auto refund',async()=>{
  const {ledger,clock}=ledgerSetup('2026-12-31T15:59:59Z'),d=claim();await ledger.claim(d);
  clock('2026-12-31T16:00:00Z');
  const s=await ledger.status();assert.equal(s.month,'2027-01');assert.equal(s.priorPendingCents,1434);assert.equal(s.remainingCents,0);
  for(const provider of ['openai','gemini'])assert.equal((await ledger.claim(claim(id(),provider))).reason,'PRIOR_MONTH_PENDING');
  assert.equal((await ledger.settle(d.id,usage,route)).reason,'PRIOR_MONTH_PENDING');assert.equal((await ledger.status()).priorPendingCents,1434);
});
test('05B mock reconciliation requires internal evidence and charges verified billing month',async()=>{
  const {ledger,clock}=ledgerSetup('2026-12-31T15:59:59Z'),d=claim();await ledger.claim(d);
  clock('2026-12-31T16:00:00Z');const evidence='SIMULATED_RECONCILIATION_ONLY';
  assert.equal((await ledger.settle(d.id,usage,route,{reconcile:true,billingMonth:'2027-01',evidence:'bad'})).reason,'RECONCILIATION_EVIDENCE_REQUIRED');
  const r=await ledger.settle(d.id,usage,route,{reconcile:true,billingMonth:'2027-01',evidence});
  assert.equal(r.ok,true);assert.equal(r.budget.priorPendingCents,0);assert.equal(r.budget.spentCents,1);
  assert.equal((await ledger.claim(claim())).ok,true);
  assert.equal((await ledger.settle(d.id,usage,route,{reconcile:true,billingMonth:'2027-01',evidence})).duplicate,true);
});
test('05B multiple prior months accumulate and one reconciliation does not clear others',async()=>{
  const {ledger,clock,storage}=ledgerSetup('2026-12-31T15:59:59Z'),a=claim(),b=claim(id(),'gemini');await ledger.claim(a);await ledger.claim(b);
  clock('2027-02-01T00:00:00Z');assert.equal((await ledger.status()).priorPendingCents,3348);
  await ledger.settle(a.id,usage,route,{reconcile:true,billingMonth:'2026-12',evidence:'SIMULATED_RECONCILIATION_ONLY'});
  assert.equal((await ledger.status()).priorPendingCents,1914);assert.equal((await ledger.status()).spentCents,0);
  assert.equal(storage.data.get('month:2026-12').spent,1);
});
test('05B anomalous usage sets durable cross-month global block',async()=>{
  const {ledger,clock}=ledgerSetup(),d=claim();await ledger.claim(d);
  const r=await ledger.settle(d.id,{input:1_050_001,output:128_000},route);
  assert.equal(r.anomaly,true);assert.equal(r.route,null);clock('2027-01-04T00:00:00Z');
  assert.equal((await ledger.claim(claim())).reason,'BUDGET_BLOCKED');
});
test('05B bounded mock adapters both parse actual fixture usage',async()=>{
  for(const p of ['openai','gemini']){const r=await boundedMockCall(p,'比較公開商品規格',mockTransport(p,'比較公開商品規格'));assert.deepEqual(r.usage,usage);assert.equal(r.result.lead,'research');}
});
test('05B bounded JSON rejects media type, false content length and oversized actual bytes',async()=>{
  await assert.rejects(readBoundedJSON(new Response('{}'),32),/INVALID_MEDIA_TYPE/);
  await assert.rejects(readBoundedJSON(new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'999'}}),32),/BODY_TOO_LARGE/);
  await assert.rejects(readBoundedJSON(new Response('x'.repeat(99),{headers:{'Content-Type':'application/json','Content-Length':'2'}}),32),/BODY_TOO_LARGE/);
  await assert.rejects(readBoundedJSON(new Response('{',{headers:{'Content-Type':'application/json'}}),32));
});
test('05B provider body cap, error and invalid schema never produce trusted result',async()=>{
  await assert.rejects(boundedMockCall('openai','公開測試',async()=>new Response('x'.repeat(65537),{headers:{'Content-Type':'application/json'}})),/BODY_TOO_LARGE/);
  await assert.rejects(boundedMockCall('gemini','公開測試',async()=>new Response('denied',{status:500})),/PROVIDER_FAILURE/);
  await assert.rejects(boundedMockCall('openai','公開測試',async()=>Response.json({model:'different'})),/MODEL_MISMATCH/);
});
test('05B timeout covers transport AND streaming body, injected transport required',async()=>{
  await assert.rejects(boundedMockCall('openai','公開測試',undefined),/MOCK_TRANSPORT_REQUIRED/);
  await assert.rejects(boundedMockCall('openai','公開測試',()=>new Promise(()=>{}),20),/TIMEOUT/);
  await assert.rejects(boundedMockCall('openai','公開測試',async()=>new Response(new ReadableStream({start(){}}),{headers:{'Content-Type':'application/json'}}),20),/TIMEOUT/);
});
