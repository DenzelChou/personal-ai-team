import test from 'node:test';
import assert from 'node:assert/strict';
import app,{createPhase04,mockTransport} from '../src/phase04.js';
import {buildProviderRequest,callProvider,parseProviderResponse,MODELS} from '../src/providers.js';
import {Ledger,BudgetLedger,reservationCents,estimateCents,taipeiPeriod,connectLedger,MONTH_LIMIT_CENTS} from '../src/budget.js';

// Serializable, rollback-capable local storage DOUBLE, not Cloudflare runtime.
class MemoryStorage {
  constructor(){this.data=new Map();this.tail=Promise.resolve();}
  transaction(fn){
    const job=this.tail.then(async()=>{
      const next=structuredClone(this.data);
      const result=await fn({get:async k=>structuredClone(next.get(k)),put:async(k,v)=>{next.set(k,structuredClone(v));}});
      this.data=next;return result;
    });
    this.tail=job.catch(()=>{});return job;
  }
}
const ID=()=>crypto.randomUUID();
const date=new Date('2026-12-28T00:00:00Z');
const token='TEST_ONLY_TOKEN_NOT_FOR_PRODUCTION_12345';
const origin='https://denzelchou.github.io';
const env={AI_MODE:'mock',ALLOWED_ORIGIN:origin,API_ACCESS_TOKEN:token};
const payload={task:'比較公開商品規格',provider:'openai',consent:true,dataClass:'public',purpose:'professional'};
const request=(path,body,more={})=>new Request('https://example.invalid'+path,{
  method:body===undefined?'GET':'POST',
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,Origin:origin,...more},
  ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})
});
const setup=()=>{
  const storage=new MemoryStorage(),ledger=new Ledger(storage,()=>date);
  const worker=createPhase04({ledgerFactory:(_binding,mode)=>{assert.equal(mode,'mock');return ledger;}});
  return {worker,ledger,storage};
};

test('OpenAI request fixed endpoint, model, strict schema and no tools/storage',()=>{
  const {url,init}=buildProviderRequest('openai','公開測試','FAKE');
  const p=JSON.parse(init.body);
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(p.model,MODELS.openai.model);assert.equal(p.store,false);
  assert.equal(p.max_output_tokens,1024);assert.equal(p.text.format.strict,true);
  assert.equal(p.tools,undefined);assert.equal(init.headers.Authorization,'Bearer FAKE');
});
test('Gemini request fixed endpoint, key in header and JSON schema',()=>{
  const {url,init}=buildProviderRequest('gemini','公開測試','FAKE');
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(init.headers['x-goog-api-key'],'FAKE');assert.ok(!url.includes('FAKE'));
  const p=JSON.parse(init.body);assert.equal(p.generationConfig.maxOutputTokens,1024);
  assert.equal(p.generationConfig.responseMimeType,'application/json');assert.equal(p.tools,undefined);
});
test('adapters require injected transport; no default outbound request',async()=>{
  await assert.rejects(callProvider('openai','公開測試','FAKE'),/TRANSPORT_REQUIRED/);
  assert.throws(()=>buildProviderRequest('__proto__','公開測試','FAKE'),/UNSUPPORTED_PROVIDER/);
});
test('both provider mock response contracts parse and include reasoning tokens',async()=>{
  for(const provider of ['openai','gemini']){
    const r=await callProvider(provider,'比較公開商品規格','FAKE',mockTransport(provider,'比較公開商品規格'));
    assert.deepEqual(r.usage,{input:500,output:120});assert.equal(r.result.lead,'research');
  }
});
test('OpenAI refusal retains usage but refuses model result',()=>{
  const r=parseProviderResponse('openai',{model:MODELS.openai.model,status:'completed',usage:{input_tokens:1,output_tokens:2,total_tokens:3},
    output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:'no'}]}]});
  assert.deepEqual(r,{usage:{input:1,output:2},result:null});
});
test('provider mismatch and unknown usage are not silently accepted',()=>{
  assert.throws(()=>parseProviderResponse('openai',{model:'other'}),/MODEL_MISMATCH/);
  assert.throws(()=>parseProviderResponse('gemini',{modelVersion:MODELS.gemini.model,usageMetadata:{promptTokenCount:3,candidatesTokenCount:2,totalTokenCount:4}}),/USAGE_UNAVAILABLE/);
});
test('invalid department and duplicate support JSON rejected while usage retained',()=>{
  for(const lead of ['other','research']){
    const r=parseProviderResponse('openai',{model:MODELS.openai.model,status:'completed',usage:{input_tokens:1,output_tokens:2,total_tokens:3},
      output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({lead,support:['research','research'],reason:'test'})}]}]});
    assert.equal(r.result,null);assert.equal(r.usage.output,2);
  }
});
test('cost formula integer ceiling; full-context reservations',()=>{
  assert.equal(estimateCents('openai',500,120),1);
  assert.equal(estimateCents('gemini',500,120),2);
  assert.equal(reservationCents('openai'),1434);
  assert.equal(reservationCents('gemini'),1914);
  assert.throws(()=>estimateCents('openai',-1,0),/INVALID_USAGE/);
});
test('Taipei month boundary',()=>{
  assert.deepEqual(taipeiPeriod(new Date('2026-12-31T15:59:59Z')),{month:'2026-12',day:'2026-12-31'});
  assert.deepEqual(taipeiPeriod(new Date('2026-12-31T16:00:00Z')),{month:'2027-01',day:'2027-01-01'});
});
test('both providers share one atomic ledger and cannot exceed cap under concurrent reservations',async()=>{
  const l=new Ledger(new MemoryStorage(),()=>date);
  const all=await Promise.all(Array.from({length:30},(_,i)=>l.reserve(i%2?'gemini':'openai',ID())));
  const approved=all.filter(x=>x.ok);assert.ok(approved.length>0&&approved.length<30);
  const summary=await l.status();
  assert.equal(summary.reservedCents,approved.reduce((a,x)=>a+x.amountCents,0));assert.ok(summary.reservedCents<=MONTH_LIMIT_CENTS);
  assert.ok(all.some(x=>x.reason==='BUDGET_LIMIT'));
});
test('settle releases difference, counts actual estimate only once',async()=>{
  const l=new Ledger(new MemoryStorage(),()=>date),id=ID();
  await l.reserve('openai',id);
  assert.equal((await l.status()).reservedCents,1434);
  const result=await l.settle(id,{input:500,output:120});
  assert.equal(result.chargeCents,1);
  assert.equal((await l.status()).reservedCents,0);
  assert.equal((await l.status()).spentCents,1);
  assert.equal((await l.settle(id,{input:500,output:120})).duplicate,true);
  assert.equal((await l.status()).spentCents,1);
});
test('unknown usage retains full reservation; duplicate and unknown ids rejected',async()=>{
  const l=new Ledger(new MemoryStorage(),()=>date),id=ID();
  await l.reserve('gemini',id);
  assert.equal((await l.reserve('gemini',id)).reason,'DUPLICATE_REQUEST');
  assert.equal((await l.settle(id,null)).reason,'UNKNOWN_USAGE');
  assert.equal((await l.status()).reservedCents,1914);
  assert.equal((await l.settle(ID(),{input:1,output:1})).reason,'UNKNOWN_RESERVATION');
});
test('usage anomaly trips global circuit even next month',async()=>{
  let now=date;const l=new Ledger(new MemoryStorage(),()=>now),id=ID();
  await l.reserve('openai',id);
  assert.equal((await l.settle(id,{input:1_050_001,output:1})).anomaly,true);
  assert.equal((await l.reserve('gemini',ID())).reason,'BUDGET_BLOCKED');
  now=new Date('2027-01-01T00:00:00Z');
  assert.equal((await l.reserve('openai',ID())).reason,'BUDGET_BLOCKED');
});
test('previous month settlement does not mutate new month',async()=>{
  let now=new Date('2026-12-31T15:59:59Z');const l=new Ledger(new MemoryStorage(),()=>now),id=ID();
  await l.reserve('openai',id);now=new Date('2026-12-31T16:00:00Z');
  assert.equal((await l.status()).reservedCents,0);
  assert.equal((await l.settle(id,{input:1,output:1})).budget.month,'2026-12');
  assert.equal((await l.status()).spentCents,0);
});
test('daily request cap works even when completed costs are low',async()=>{
  const l=new Ledger(new MemoryStorage(),()=>date);
  for(let i=0;i<30;i++){const id=ID();assert.equal((await l.reserve('openai',id)).ok,true);await l.settle(id,{input:1,output:1});}
  assert.equal((await l.reserve('openai',ID())).reason,'REQUEST_LIMIT');
});
test('DO binding separates mock/live and shares both providers',async()=>{
  const objects=new Map();
  const ns={idFromName:name=>name,get:name=>{if(!objects.has(name))objects.set(name,new BudgetLedger({storage:new MemoryStorage()}));return {fetch:(url,opts)=>objects.get(name).fetch(new Request(url,opts))};}};
  const mock=connectLedger(ns,'mock'),live=connectLedger(ns,'live');
  const a=await mock.reserve('openai',ID()),b=await mock.reserve('gemini',ID());
  assert.ok(a.ok&&b.ok);assert.equal((await mock.status()).reservedCents,1434+1914);
  assert.equal((await live.status()).reservedCents,0);assert.equal(objects.size,2);
});
test('default disabled and attempted live config never invoke network or ledger',async()=>{
  const old=globalThis.fetch;let count=0;globalThis.fetch=async()=>{count++;throw new Error('network forbidden');};
  try{
    for(const AI_MODE of [undefined,'disabled','live','enabled']){
      const r=await app.fetch(request('/api/ai/classify',payload),{...env,AI_MODE,OPENAI_API_KEY:'FAKE',GEMINI_API_KEY:'FAKE'});
      const data=await r.json();assert.equal(data.mode,'rules');assert.equal(data.reason,'AI_DISABLED');assert.equal(data.paidApiEnabled,false);
    }
    assert.equal(count,0);
  }finally{globalThis.fetch=old;}
});
test('mock endpoint requires owner token, exact origin and consent',async()=>{
  const {worker,ledger}=setup();
  assert.equal((await worker.fetch(request('/api/ai/classify',payload,{Authorization:''}),env)).status,401);
  assert.equal((await worker.fetch(request('/api/budget',undefined,{Authorization:''}),env)).status,401);
  assert.equal((await worker.fetch(request('/api/ai/classify',payload,{Origin:'https://other.example'}),env)).status,403);
  for(const x of [{...payload,consent:false},{...payload,dataClass:'sensitive'},{...payload,task:'我的貸款與薪資'},{...payload,provider:'gemini',purpose:'personal'}]){
    const data=await (await worker.fetch(request('/api/ai/classify',x),env)).json();
    assert.equal(data.reason,'CONSENT_OR_PRIVACY_RESTRICTION');
  }
  assert.equal((await ledger.status()).calls,0);
});
test('mock endpoint supports both models, labels simulation, preserves no network',async()=>{
  const {worker,ledger}=setup();const old=globalThis.fetch;let count=0;
  globalThis.fetch=async()=>{count++;throw new Error('network forbidden');};
  try{
    for(const provider of ['openai','gemini']){
      const r=await worker.fetch(request('/api/ai/classify',{...payload,provider}),env);
      const data=await r.json();assert.equal(r.status,200);assert.equal(data.mode,'mock');assert.equal(data.simulated,true);
      assert.equal(data.paidApiEnabled,false);assert.equal(data.provider,provider);assert.equal(data.result.reviewBy,'ceo');
    }
    const r=await worker.fetch(request('/api/budget'),env);
    assert.equal((await r.json()).budget.spentCents,3);assert.equal((await ledger.status()).reservedCents,0);assert.equal(count,0);
  }finally{globalThis.fetch=old;}
});
test('failed provider reserves full estimate, no cross-provider retry',async()=>{
  const ledger=new Ledger(new MemoryStorage(),()=>date);let calls=0;
  const worker=createPhase04({ledgerFactory:()=>ledger,transportFactory:()=>async()=>{calls++;throw new Error('timeout');}});
  const response=await worker.fetch(request('/api/ai/classify',payload),env);
  assert.equal((await response.json()).reason,'MOCK_PROVIDER_UNAVAILABLE');
  assert.equal(calls,1);assert.equal((await ledger.status()).reservedCents,1434);
});
test('unavailable ledger falls back before attempting provider',async()=>{
  let calls=0;const worker=createPhase04({ledgerFactory:()=>{throw new Error('no ledger');},transportFactory:()=>{calls++;throw new Error('unexpected');}});
  const r=await worker.fetch(request('/api/ai/classify',payload),env);
  assert.equal((await r.json()).reason,'LEDGER_UNAVAILABLE');assert.equal(calls,0);
});
test('budget exhausted falls back without provider invocation',async()=>{
  const ledger=new Ledger(new MemoryStorage(),()=>date);for(let i=0;i<13;i++)assert.equal((await ledger.reserve('gemini',ID())).ok,true);
  let calls=0;const worker=createPhase04({ledgerFactory:()=>ledger,transportFactory:()=>{calls++;throw new Error('unexpected');}});
  const r=await worker.fetch(request('/api/ai/classify',payload),env);
  assert.equal((await r.json()).reason,'BUDGET_LIMIT');assert.equal(calls,0);
});
test('request shape and byte limits; original offline endpoint still usable',async()=>{
  const {worker}=setup();
  assert.equal((await worker.fetch(request('/api/ai/classify',{...payload,model:'other'}),env)).status,400);
  assert.equal((await worker.fetch(request('/api/ai/classify',{...payload,task:'a'.repeat(17000)}),env)).status,413);
  const original=await worker.fetch(request('/api/classify',{task:'多益考試'}),env);
  assert.equal(original.status,200);assert.equal((await original.json()).result.lead,'study');
});
test('new API supports correct GET and POST CORS preflight',async()=>{
  for(const [path,method] of [['/api/budget','GET'],['/api/ai/classify','POST']]){
    const r=await app.fetch(new Request('https://example.invalid'+path,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization, content-type'}}),env);
    assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);
  }
});
