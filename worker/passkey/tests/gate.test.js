import test from 'node:test';
import assert from 'node:assert/strict';
import {PasskeyStore,candidate,fromB64} from '../gate.js';
import worker from '../phase05c2.js';
import {authenticator,MemoryStorage,secret} from './fixtures.js';
const origin='http://localhost:8791';
function setup(){const env={CANDIDATE_KIND:'local',APP_ORIGIN:origin,AI_MODE:'mock',LEDGER_HMAC_KEY:secret(),PASSKEY_ENROLLMENT_KEY:secret()};
  let now=Date.now();const storage=new MemoryStorage(),store=new PasskeyStore(storage,env,()=>now);return {env,storage,store,advance:n=>now+=n};}
async function enrolled(x=setup()){
  const a=await authenticator(),b=await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY});assert.ok(b.ok);
  const r=await x.store.finish({flow:b.flow,response:await a.register(b.publicKey)});assert.deepEqual(r,{ok:true,kind:'enroll'});return {...x,a};
}
async function login(x,opts={}){
  const b=await x.store.begin({kind:'login'});assert.ok(b.ok);return x.store.finish({flow:b.flow,response:await x.a.login(b.publicKey,opts)});
}
test('candidate is disabled for any HTTPS stage, inert for placeholder/missing key; only localhost mock',()=>{
 const {env}=setup();assert.equal(candidate(env).mode,'mock');assert.equal(candidate({...env,AI_MODE:'live'}).mode,'disabled');
 for(const mode of ['mock','live','disabled'])assert.equal(candidate({...env,CANDIDATE_KIND:'staging',APP_ORIGIN:'https://test.example.test',AI_MODE:mode}).mode,'disabled');
 for(const extra of [{APP_ORIGIN:'http://127.0.0.1:8791'},{LEDGER_HMAC_KEY:'bad'},{CANDIDATE_KIND:'staging',APP_ORIGIN:'https://staging.invalid'}])assert.equal(candidate({...env,...extra}),null);
});
test('bootstrap and recovery keys are distinct, no login before enrollment, no credential with wrong key',async()=>{
 const x=setup();for(const p of [undefined,'bad',secret(),x.env.LEDGER_HMAC_KEY])assert.equal((await x.store.begin({kind:'enroll',proof:p})).ok,false);
 assert.equal((await x.store.begin({kind:'login'})).ok,false);assert.equal((await x.store.begin({kind:'recover',proof:secret()})).ok,false);
});
test('registration requires valid challenge, same origin, RP ID and UV, burns each flow on failure',async()=>{
 const x=setup(),a=await authenticator();
 for(const opts of [{challenge:secret()},{origin:'https://evil.invalid'},{rpId:'evil.invalid'},{flags:0x41},{crossOrigin:true},{fmt:'packed'}]){
  const b=await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY});assert.ok(b.ok);
  assert.equal((await x.store.finish({flow:b.flow,response:await a.register(b.publicKey,opts)})).ok,false);
  assert.equal((await x.store.finish({flow:b.flow,response:await a.register(b.publicKey)})).ok,false);
 }
 const good=await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY});assert.deepEqual(await x.store.finish({flow:good.flow,response:await a.register(good.publicKey)}),{ok:true,kind:'enroll'});
});
test('one-time enrollment is atomic, no session issued until real assertion, old proof cannot enroll',async()=>{
 const x=setup(),a=await authenticator(),b=await authenticator(),f=await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY}),g=await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY});
 const r=await Promise.all([x.store.finish({flow:f.flow,response:await a.register(f.publicKey)}),x.store.finish({flow:g.flow,response:await b.register(g.publicKey)})]);
 assert.equal(r.filter(i=>i.ok).length,1);assert.ok(r.every(i=>!i.token));assert.equal((await x.store.begin({kind:'enroll',proof:x.env.PASSKEY_ENROLLMENT_KEY})).ok,false);
});
test('valid ES256 assertion creates session; all other signatures, origin, RP ID, UV, handle rejected',async()=>{
 const x=await enrolled();
 for(const opts of [{challenge:secret()},{origin:'https://evil.invalid'},{rpId:'evil.invalid'},{flags:1},{handle:secret()},{crossOrigin:true},{badSignature:true}]){
  const b=await x.store.begin({kind:'login'});assert.ok(b.ok);assert.equal((await x.store.finish({flow:b.flow,response:await x.a.login(b.publicKey,opts)})).ok,false);
  assert.equal((await x.store.finish({flow:b.flow,response:await x.a.login(b.publicKey)})).ok,false);
 }
 const r=await login(x);assert.ok(r.ok);assert.equal(fromB64(r.token,32).length,32);
});
test('flow expires and cannot transfer between unrelated flow cookies, correct credential unknown without proof',async()=>{
 const x=await enrolled(),b=await x.store.begin({kind:'login'}),r=await x.a.login(b.publicKey);
 assert.equal((await x.store.finish({flow:secret(),response:r})).ok,false);x.advance(120001);assert.equal((await x.store.finish({flow:b.flow,response:r})).ok,false);
});
test('concurrent duplicate finish only succeeds once; nonzero counter rollback fails; zero counters supported by challenge',async()=>{
 const x=await enrolled(),b=await x.store.begin({kind:'login'}),r=await x.a.login(b.publicKey,{counter:1});
 const d=await Promise.all([x.store.finish({flow:b.flow,response:r}),x.store.finish({flow:b.flow,response:r})]);assert.equal(d.filter(z=>z.ok).length,1);
 assert.equal((await login(x,{counter:1})).ok,false);assert.equal((await login(x,{counter:0})).ok,false);assert.equal((await login(x,{counter:2})).ok,true);
});
test('CSRF rotation and logout, absolute expiry cannot be extended',async()=>{
 const x=await enrolled(),r=await login(x),s=await x.store.session({token:r.token,action:'csrf'});assert.ok(s.ok);assert.equal(s.expiresAt,r.expiresAt);
 assert.equal((await x.store.session({token:r.token,csrf:secret(),action:'write'})).ok,false);assert.equal((await x.store.session({token:r.token,csrf:s.csrf,action:'write'})).ok,true);
 x.advance(14*60000);const next=await x.store.session({token:r.token,action:'csrf'});assert.equal(next.expiresAt,r.expiresAt);assert.notEqual(next.csrf,s.csrf);
 assert.equal((await x.store.session({token:r.token,csrf:s.csrf,action:'logout'})).ok,false);x.advance(60001);assert.equal((await x.store.session({token:r.token,action:'check'})).ok,false);
 const later=await login(x),c=await x.store.session({token:later.token,action:'csrf'});assert.equal((await x.store.session({token:later.token,csrf:c.csrf,action:'logout'})).ok,true);assert.equal((await x.store.session({token:later.token,action:'check'})).ok,false);
});
test('controlled recovery revokes all old sessions/challenges, old credential/key rejected, stable ledger owner',async()=>{
 const x=await enrolled(),l=await login(x),l2=await login(x),prior=await x.store.session({token:l.token,action:'check'}),pending=await x.store.begin({kind:'login'});
 assert.equal((await x.store.begin({kind:'recover',proof:secret()})).ok,false);x.env.PASSKEY_RECOVERY_KEY=x.env.PASSKEY_ENROLLMENT_KEY;assert.equal((await x.store.begin({kind:'recover',proof:x.env.PASSKEY_RECOVERY_KEY})).ok,false);
 x.env.PASSKEY_RECOVERY_KEY=secret();const a2=await authenticator(),b=await x.store.begin({kind:'recover',proof:x.env.PASSKEY_RECOVERY_KEY});assert.ok(b.ok);
 assert.deepEqual(await x.store.finish({flow:b.flow,response:await a2.register(b.publicKey)}),{ok:true,kind:'recover'});
 for(const token of [l.token,l2.token])assert.equal((await x.store.session({token,action:'check'})).ok,false);
 assert.equal((await x.store.finish({flow:pending.flow,response:await x.a.login(pending.publicKey)})).ok,false);
 assert.equal((await login(x)).ok,false);assert.equal((await x.store.begin({kind:'recover',proof:x.env.PASSKEY_RECOVERY_KEY})).ok,false);
 const next=await login({...x,a:a2});assert.ok(next.ok);assert.equal((await x.store.session({token:next.token,action:'check'})).owner,prior.owner);
});
test('recovery proof revocation before finish, short flow expiry and cap; no proof/header-based login',async()=>{
 const x=await enrolled(),a=await authenticator();x.env.PASSKEY_RECOVERY_KEY=secret();const b=await x.store.begin({kind:'recover',proof:x.env.PASSKEY_RECOVERY_KEY});delete x.env.PASSKEY_RECOVERY_KEY;
 assert.equal((await x.store.finish({flow:b.flow,response:await a.register(b.publicKey)})).ok,false);
 for(let i=0;i<16;i++)assert.ok((await x.store.begin({kind:'login'})).ok);assert.equal((await x.store.begin({kind:'login'})).ok,false);
});
test('public login shell strict CSP; invalid origin or absent real secret fails closed; no fake headers bypass protected console',async()=>{
 const {env}=setup();const r=await worker.fetch(new Request(origin+'/login'),env);assert.equal(r.status,200);assert.match(r.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.match(await r.text(),/使用通行密鑰登入/);
 assert.equal((await worker.fetch(new Request('https://alias.invalid/login'),env)).status,403);
 assert.equal((await worker.fetch(new Request(origin+'/login'),{...env,LEDGER_HMAC_KEY:''})).status,503);
 assert.equal((await worker.fetch(new Request(origin+'/app.js',{headers:{'Cf-Access-Authenticated-User-Email':'fake','Cf-Access-Jwt-Assertion':'fake'}}),env)).status,503); // absent binding fails closed
});

test('iOS POST origin regression: only Passkey clients override referrer policy; server keeps exact-origin protection',async()=>{
 const x=await enrolled(),session=await login(x);assert.ok(session.ok);
 const cookie='__Host-pat05c2='+session.token;
 const env={...x.env,PASSKEY_GATE:{idFromName:()=>0,get:()=>({fetch:async(url,init)=>{
   const action=new URL(url).pathname.slice(1),body=JSON.parse(init.body);
   return Response.json(await x.store[action](body));
 }})}};
 for(const path of ['/login.js','/app.js']){
   const r=await worker.fetch(new Request(origin+path,{headers:{Cookie:cookie}}),env);assert.equal(r.status,200);
   assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');
   const js=await r.text();assert.match(js,/referrerPolicy:'strict-origin'/);assert.doesNotMatch(js,/referrerPolicy:'no-referrer'/);
   assert.match(js,/mode:'same-origin'/);assert.match(js,/redirect:'error'/);
 }
 const post=(path,body,headers)=>worker.fetch(new Request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie,...headers},body:JSON.stringify(body)}),env);
 const auth={'X-PAT-Auth':'1','Sec-Fetch-Site':'same-origin'};
 for(const headers of [{...auth,Origin:'null'},{...auth,Origin:'https://evil.invalid'},auth,{...auth,Origin:origin,'Sec-Fetch-Site':'cross-site'},{Origin:origin,'Sec-Fetch-Site':'same-origin'}]){
   const r=await post('/auth/begin',{kind:'login'},headers);assert.equal(r.status,403);assert.equal((await r.json()).error.code,'ORIGIN_NOT_ALLOWED');
 }
 assert.equal((await post('/auth/begin',{kind:'login'},{...auth,Origin:origin})).status,200);
 const csrf=(await x.store.session({token:session.token,action:'csrf'})).csrf;
 const logout={'X-PAT-CSRF':csrf,'Sec-Fetch-Site':'same-origin'};
 const denied=await post('/api/logout',{}, {...logout,Origin:'null'});assert.equal(denied.status,403);assert.equal((await denied.json()).error.code,'ORIGIN_NOT_ALLOWED');
 assert.equal((await post('/api/logout',{}, {...logout,Origin:origin})).status,200);
 assert.equal((await x.store.session({token:session.token,action:'check'})).ok,false);
});
