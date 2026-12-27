import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import phase04 from '../src/phase04.js';
import {modelCost,cashEstimate,verifyExistingPolicy,reviewReadiness,requiredEvidence,plan} from '../review/step05a.mjs';

test('STEP05A official reviewed models and conservative tariffs match existing ledger',()=>{
  const r=verifyExistingPolicy();assert.equal(r.limitsMatch,true);
  assert.ok(r.rows.every(x=>x.modelMatches&&x.conservativeTariffs));
  assert.deepEqual(r.rows.map(x=>x.fullContextReservationCents),[1434,1914]);
});
test('STEP05A OpenAI 2000 input/512 output standard and conservative calculation',()=>{
  const r=modelCost('openai',2000,512,600);
  assert.equal(r.standardPerCallCents,2);assert.equal(r.standardMonthlyCents,1200);
  assert.equal(r.conservativePerCallCents,4);assert.equal(r.conservativeMonthlyCents,2400);
});
test('STEP05A Gemini 2000 input/512 output including thinking calculation',()=>{
  const r=modelCost('gemini',2000,512,600);
  assert.equal(r.standardPerCallCents,8);assert.equal(r.standardMonthlyCents,4800);
  assert.equal(r.conservativeMonthlyCents,4800);
});
test('STEP05A mixed 80/20 example stays within planned internal cap',()=>{
  const sum=modelCost('openai',2000,512,480).conservativeMonthlyCents+modelCost('gemini',2000,512,120).conservativeMonthlyCents;
  assert.equal(sum,2880);assert.ok(sum<plan.internalCapCents);
});
test('STEP05A proposed 100-call OpenAI pilot estimate',()=>{
  assert.equal(modelCost('openai',2000,512,100).conservativeMonthlyCents,400);
});
test('STEP05A short context price cannot silently be used for long OpenAI prompts',()=>{
  assert.throws(()=>modelCost('openai',272001,512,100),/LONG_CONTEXT/);
  for(const x of [-1,1.5,NaN])assert.throws(()=>modelCost('gemini',x,512,100),/INVALID/);
  assert.throws(()=>modelCost('unknown',100,100,10),/UNKNOWN/);
  assert.throws(()=>modelCost('openai',100,100,601),/INVALID/);
});
test('STEP05A provider caps USD 4 + USD 1 with FX and fee buffer fit cash scenario',()=>{
  const r=cashEstimate(plan.openaiUsdCents+plan.geminiFutureUsdCents);
  assert.equal(r.estimatedTwdCents,22000);assert.equal(r.withinMonthlyCashBudget,true);
});
test('STEP05A two initial USD 5 top-ups would exceed cash budget',()=>{
  assert.equal(cashEstimate(500).estimatedTwdCents,22000);
  const r=cashEstimate(1000);assert.equal(r.estimatedTwdCents,44000);assert.equal(r.withinMonthlyCashBudget,false);
});
test('STEP05A Workers Paid minimum plus OpenAI first prepay exceeds same-month cash budget',()=>{
  assert.equal(cashEstimate(plan.cloudflarePaidMonthlyUsdCents+plan.minOpenaiPrepayUsdCents).withinMonthlyCashBudget,false);
  assert.equal(cashEstimate(500,60).withinMonthlyCashBudget,false);
});
test('STEP05A default and truthy unverified evidence cannot authorize release',()=>{
  const r=reviewReadiness();assert.equal(r.status,'BLOCKED');assert.equal(r.missing.length,requiredEvidence.length);
  const x=reviewReadiness({runtimeAtConfiguredDate:'yes'});assert.ok(x.missing.includes('runtimeAtConfiguredDate'));
  assert.equal(r.deployAuthorized,false);assert.equal(r.liveAuthorized,false);
});
test('STEP05A even synthetic complete checklist only requires manual review',()=>{
  const r=reviewReadiness(Object.fromEntries(requiredEvidence.map(k=>[k,true])));
  assert.equal(r.status,'MANUAL_REVIEW_REQUIRED');assert.equal(r.deployAuthorized,false);assert.equal(r.liveAuthorized,false);
});
test('STEP05A current deploy candidate is disabled; frontend remains loopback-only',()=>{
  const cfg=readFileSync(new URL('../wrangler.step04.toml',import.meta.url),'utf-8');
  const js=readFileSync(new URL('../../personal-ai-team-step04c.js',import.meta.url),'utf-8');
  assert.match(cfg,/^AI_MODE\s*=\s*"disabled"\s*$/m);
  assert.match(cfg,/^new_sqlite_classes\s*=\s*\["BudgetLedger"\]/m);
  assert.match(js,/FRONTEND_ORIGIN='http:\/\/127\.0\.0\.1:8788'/);
  assert.match(js,/WORKER_ORIGIN='http:\/\/127\.0\.0\.1:8787'/);
  assert.doesNotMatch(js,/api\.openai\.com|generativelanguage\.googleapis\.com|workers\.dev/);
});
test('STEP05A actual existing Worker entry rejects attempted live with fake keys, zero outbound',async()=>{
  let calls=0;const old=globalThis.fetch;
  globalThis.fetch=async()=>{calls++;throw Error('network forbidden');};
  try{
    const token='STEP05A_FAKE_TEST_ONLY_TOKEN_NEVER_PRODUCTION_1';
    const req=new Request('https://local.invalid/api/ai/classify',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:'https://denzelchou.github.io'},body:JSON.stringify({task:'比較公開規格',provider:'openai',consent:true,dataClass:'public',purpose:'professional'})});
    const r=await phase04.fetch(req,{AI_MODE:'live',API_ACCESS_TOKEN:token,ALLOWED_ORIGIN:'https://denzelchou.github.io',OPENAI_API_KEY:'FAKE',GEMINI_API_KEY:'FAKE'});
    const b=await r.json();assert.equal(b.reason,'AI_DISABLED');assert.equal(b.paidApiEnabled,false);assert.equal(calls,0);
  }finally{globalThis.fetch=old;}
});
