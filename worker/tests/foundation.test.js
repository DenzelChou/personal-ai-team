import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { classify } from '../src/router.js';

// Test-only fixture. Deliberately fake; never use as a real access token.
const TOKEN = 'TEST_ONLY_TOKEN_NOT_FOR_PRODUCTION_12345';
const ORIGIN = 'https://denzelchou.github.io';
const BASE = 'https://example.invalid';
const env = {ALLOWED_ORIGIN:ORIGIN, API_ACCESS_TOKEN:TOKEN};
const req = (path, init) => new Request(BASE+path, init);
const post = (body, extra = {}, bindings = env) => worker.fetch(req('/api/classify',{
  method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+TOKEN, ...extra},
  body:typeof body==='string'?body:JSON.stringify(body)
}),bindings);

test('greeting / unmatched task routes to CEO', () => {
  assert.deepEqual(classify('你好').ordered,['ceo']);
});
test('budget law study is not confused with household finance', () => {
  const r = classify('幫我整理預算法第40條考試重點');
  assert.equal(r.lead,'study');
  assert.ok(!r.support.includes('finance'));
});
test('loan analysis stays with finance; research supports comparison',()=>{
  const r=classify('比較信貸轉貸利率及月付貸款');
  assert.equal(r.lead,'finance');
  assert.ok(r.support.includes('research'));
});
test('family travel includes weather, research and single budget hit',()=>{
  const r=classify('規劃親子旅遊，查詢天氣及景點票價並估算預算');
  assert.equal(r.lead,'life');
  assert.deepEqual(r.ordered,['research','weather','finance','life']);
  assert.equal(r.reviewBy,'ceo');
  assert.equal(new Set(r.ordered).size,r.ordered.length);
  assert.deepEqual(r.workItems.map(x=>x.department),r.ordered);
  assert.ok(r.workItems.every(x=>x.deliverable));
});
test('administrative, exercise and weather intents',()=>{
  assert.equal(classify('幫我寫核銷公文').lead,'admin');
  assert.equal(classify('規劃三鐵跑步訓練').lead,'health');
  assert.equal(classify('台北天氣降雨機率').lead,'weather');
});
test('English and width normalization',()=>{
  assert.equal(classify('ＥＸＣＥＬ 報表').lead,'admin');
  assert.equal(classify('ETF 投資').lead,'finance');
});
test('health check is public, noncached and confirms no paid API',async()=>{
  const r=await worker.fetch(req('/health'),{});
  assert.equal(r.status,200);
  const body=await r.json();
  assert.equal(body.paidApiEnabled,false);
  assert.equal(body.mode,'rules');
  assert.equal(r.headers.get('Cache-Control'),'no-store');
});
test('unknown path and wrong method have explicit errors',async()=>{
  const missing=await worker.fetch(req('/missing'),env);
  assert.equal(missing.status,404);
  const wrong=await worker.fetch(req('/api/classify'),env);
  assert.equal(wrong.status,405);
  assert.equal(wrong.headers.get('Allow'),'POST, OPTIONS');
});
test('classify fails closed without a secret or with malformed configuration',async()=>{
  for (const token of [undefined,'short','spaces are invalid and too many spaces']) {
    const r=await post({task:'天氣'}, {},{...env,API_ACCESS_TOKEN:token});
    assert.equal(r.status,503);
    assert.equal((await r.json()).error.code,'ACCESS_NOT_CONFIGURED');
  }
});
test('missing and incorrect credentials are rejected',async()=>{
  for(const value of ['', 'Bearer AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA']) {
    const r=await post({task:'天氣'},{Authorization:value});
    assert.equal(r.status,401);
    assert.equal((await r.json()).error.code,'UNAUTHORIZED');
  }
});
test('valid credentials, approved origin, stable result contract',async()=>{
  const r=await post({task:'比較信貸利率'},{Origin:ORIGIN});
  assert.equal(r.status,200);
  const data=await r.json();
  assert.equal(data.ok,true);
  assert.equal(data.paidApiEnabled,false);
  assert.equal(data.result.lead,'finance');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),ORIGIN);
  assert.equal(r.headers.get('Vary'),'Origin');
  assert.ok(!JSON.stringify(data).includes(TOKEN));
});
test('unapproved origin rejected even with correct credentials',async()=>{
  const r=await post({task:'天氣'},{Origin:'https://other.example'});
  assert.equal(r.status,403);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
});
test('approved preflight permits only required method and headers',async()=>{
  const r=await worker.fetch(req('/api/classify',{method:'OPTIONS',headers:{
    Origin:ORIGIN,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'
  }}),env);
  assert.equal(r.status,204);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'),ORIGIN);
  assert.equal(r.headers.get('Access-Control-Allow-Methods'),'POST, OPTIONS');
  assert.equal(await r.text(),'');
});
test('bad preflight rejected for wrong method, header or origin',async()=>{
  const preflight = (origin,method,headers) => worker.fetch(req('/api/classify',{method:'OPTIONS',headers:{
    Origin:origin,'Access-Control-Request-Method':method,'Access-Control-Request-Headers':headers
  }}),env);
  assert.equal((await preflight(ORIGIN,'DELETE','authorization')).status,400);
  assert.equal((await preflight(ORIGIN,'POST','x-other')).status,400);
  assert.equal((await preflight('https://other.example','POST','authorization')).status,403);
});
test('reject malformed JSON and invalid task shape',async()=>{
  for (const input of ['{','null','[]','{"task":2}','{"task":" "}','{"task":"天氣","provider":"openai"}','{"wrong":"a"}']) {
    assert.equal((await post(input)).status,400);
  }
});
test('reject unsupported media type',async()=>{
  assert.equal((await post({task:'天氣'},{'Content-Type':'text/plain'})).status,415);
});
test('unicode task limit enforced independently of byte size',async()=>{
  assert.equal((await post({task:'字'.repeat(2000)})).status,200);
  assert.equal((await post({task:'字'.repeat(2001)})).status,400);
});
test('reject oversized declared and actual body without trusting length',async()=>{
  assert.equal((await post({task:'天氣'},{'Content-Length':'16385'})).status,413);
  assert.equal((await post({task:'a'.repeat(17000)})).status,413);
  assert.equal((await post({task:'a'.repeat(17000)},{'Content-Length':'5'})).status,413);
});
test('invalid UTF-8 is rejected',async()=>{
  const r=await worker.fetch(req('/api/classify',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+TOKEN},
    body:new Uint8Array([0xff,0xfe])
  }),env);
  assert.equal(r.status,400);
});
test('no outbound fetch even when configured with fake provider keys',async()=>{
  const oldFetch=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{calls++;throw new Error('unexpected outbound fetch');};
  try {
    const r=await post({task:'請比較商品價格及貸款利率'}, {},{...env,OPENAI_API_KEY:'test',GEMINI_API_KEY:'test'});
    assert.equal(r.status,200);
    assert.equal(calls,0);
    assert.equal((await r.json()).paidApiEnabled,false);
  } finally { globalThis.fetch=oldFetch; }
});
