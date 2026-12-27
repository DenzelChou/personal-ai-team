import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{candidateMode} from '../src/phase05c.js';
import {page,style} from '../src/phase05c-ui.js';
import {script} from '../src/phase05c-client.js';
import {readFileSync} from 'node:fs';
const loop='http://127.0.0.1:8790',stage='https://staging.example.test';
const secret='a'.repeat(43),local={CANDIDATE_KIND:'local',APP_ORIGIN:loop,AI_MODE:'mock',ACCESS_AUDIENCE:'pat05c-local-fixture',OWNER_EMAIL:'owner@example.invalid',LEDGER_HMAC_KEY:secret};
const staging={CANDIDATE_KIND:'staging',APP_ORIGIN:stage,AI_MODE:'live',ACCESS_AUDIENCE:'a-real-audience-test',OWNER_EMAIL:'owner@example.test',LEDGER_HMAC_KEY:secret,OPENAI_API_KEY:'fake',GEMINI_API_KEY:'fake'};
const ctx=(env=local)=>({access:{aud:env.ACCESS_AUDIENCE,getIdentity:async()=>({email:env.OWNER_EMAIL})}});
const call=(path,env=local,c=ctx(env),opts={})=>worker.fetch(new Request(env.APP_ORIGIN+path,opts),env,c);
test('05C candidate modes: only exact loopback permits mock',()=>{
  assert.equal(candidateMode(local),'mock');for(const m of ['live','disabled','unknown'])assert.equal(candidateMode({...local,AI_MODE:m}),'disabled');
  assert.equal(candidateMode({...local,APP_ORIGIN:stage}),null);assert.equal(candidateMode({...local,CANDIDATE_KIND:'staging'}),null);
});
test('05C staging ignores any AI mode including mock/live and rejects all placeholders',()=>{
  for(const m of ['mock','live','disabled'])assert.equal(candidateMode({...staging,AI_MODE:m}),'disabled');
  for(const e of [{APP_ORIGIN:'https://staging.invalid'},{ACCESS_AUDIENCE:'REPLACE_WITH_ACCESS_AUDIENCE'},{ACCESS_AUDIENCE:'pat05c-local-fixture'},{OWNER_EMAIL:'owner@example.invalid'},{APP_ORIGIN:'http://staging.example.test'}])assert.equal(candidateMode({...staging,...e}),null);
});
test('05C actual unconfigured template denies all paths',async()=>{
  const e={...staging,APP_ORIGIN:'https://staging.invalid',ACCESS_AUDIENCE:'REPLACE_WITH_ACCESS_AUDIENCE',OWNER_EMAIL:'owner@example.invalid'};
  for(const p of ['/','/app.js','/style.css','/health','/api/session','/api/budget'])assert.equal((await call(p,e)).status,503);
});
test('05C static assets and health all require trusted Access, never fake headers',async()=>{
  for(const p of ['/','/app.js','/style.css','/health']){
    const r=await call(p,local,{}, {headers:{'Cf-Access-Authenticated-User-Email':local.OWNER_EMAIL,'Cf-Access-Jwt-Assertion':'FAKE'}});assert.equal(r.status,403);
    assert.equal((await call(p,local,ctx({...local,OWNER_EMAIL:'wrong@example.invalid'}))).status,403);
  }
});
test('05C deny origin alias and missing secret',async()=>{
  const r=await worker.fetch(new Request('https://alias.example.test/'),local,ctx());assert.equal(r.status,403);
  assert.equal((await call('/',{...local,LEDGER_HMAC_KEY:''})).status,503);
});
test('05C HTML JS CSS served directly with strict CSP no-store and no CORS',async()=>{
  for(const [p,t] of [['/','text/html'],['/app.js','text/javascript'],['/style.css','text/css']]){
    const r=await call(p);assert.equal(r.status,200);assert.match(r.headers.get('Content-Type'),new RegExp(t));
    assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
    assert.match(r.headers.get('Content-Security-Policy'),/script-src 'self'; style-src 'self'; connect-src 'self'/);
    assert.doesNotMatch(r.headers.get('Content-Security-Policy'),/unsafe-inline|unsafe-eval/);assert.equal(r.headers.get('X-Robots-Tag'),'noindex, nofollow');
  }
  assert.equal((await call('/app.js',local,ctx(),{method:'POST'})).status,405);
});
test('05C staging health disabled and classify rejected before parsing task or accessing ledger',async()=>{
  for(const m of ['live','mock','disabled']){
    const e={...staging,AI_MODE:m};const h=await (await call('/health',e)).json();assert.equal(h.mode,'disabled');assert.equal(h.paidApiEnabled,false);
    // If read, the body will throw. No provider or binding is available.
    const req=new Request(stage+'/api/ai/classify',{method:'POST',body:'garbage'});Object.defineProperty(req,'body',{get(){throw Error('must not parse')}});
    const r=await worker.fetch(req,e,ctx(e));assert.equal(r.status,409);assert.equal((await r.json()).error.code,'AI_DISABLED');
  }
});
test('05C cross-origin health and unknown API paths denied',async()=>{
  assert.equal((await call('/health',local,ctx(),{headers:{Origin:'https://other.invalid'}})).status,403);assert.equal((await call('/api/reconcile')).status,404);
});
test('05C no inline scripts/style or external asset dependencies; all eight departments and complete task features',()=>{
  assert.match(page,/<script src="\/app.js" defer><\/script>/);assert.match(page,/<link rel="stylesheet" href="\/style.css">/);
  assert.doesNotMatch(page,/<style|style=|\son\w+=|https?:\/\/[^"\s]+\.(?:js|css)/i);assert.ok(style.length>1000);
  for(const id of ['taskInput','analyze','dispatch','copy','result','departments','settings','priorAmount','connect','disconnect','mockAnalyze'])assert.match(page,new RegExp('id="'+id+'"'));
  assert.doesNotThrow(()=>new Function(script));for(const k of ['ceo','admin','study','finance','life','health','research','weather'])assert.ok(script.includes("'"+k+"'"));
  assert.ok(script.includes('personal-ai-team-links-v1'));assert.doesNotMatch(script,/innerHTML|Authorization:|sessionStorage\.setItem|document\.cookie/);
});
test('05C both configs isolated, exact date, routes/preview off, staging remains inert',()=>{
  for(const name of ['local','staging']){
    const s=readFileSync(new URL('../wrangler.step05c-'+name+'.toml',import.meta.url),'utf8');
    assert.match(s,/compatibility_date = "2026-12-17"/);assert.match(s,/workers_dev = false/);assert.match(s,/preview_urls = false/);assert.match(s,/AI_MODE = "disabled"/);
    assert.doesNotMatch(s,/^\s*(?:routes|route|OPENAI_API_KEY|GEMINI_API_KEY|LEDGER_HMAC_KEY)\s*=/m);
    if(name==='staging'){assert.doesNotMatch(s,/\[access\.dev/);assert.match(s,/https:\/\/staging\.invalid/)}
  }
});
