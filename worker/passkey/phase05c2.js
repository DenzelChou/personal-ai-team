// Independent Passkey entrypoint. Never fabricate Cloudflare Access ctx or provider keys.
import {candidate,connectGate,PasskeyGate05C2,fromB64} from './gate.js';
import {loginPage,loginScript,loginStyle} from './login-ui.js';
import {page,style} from '../src/phase05c-ui.js';
import {script as originalScript} from '../src/phase05c-client.js';
import {sameSource,fingerprint,requestIdOK} from '../src/security05b.js';
import {BudgetLedger05B,connectBudget05B} from '../src/budget05b.js';
import {boundedMockCall,readBoundedJSON} from '../src/phase05b.js';
import {mockTransport} from '../src/phase04.js';
import {MODELS} from '../src/providers.js';
import {classify} from '../src/router.js';
export {PasskeyGate05C2,BudgetLedger05B};
const SESSION_COOKIE='__Host-pat05c2',FLOW_COOKIE='__Host-pat05c2-flow';
const publicAssets=new Map([['/login',[loginPage,'text/html; charset=utf-8']],['/login.js',[loginScript,'text/javascript; charset=utf-8']],['/login.css',[loginStyle,'text/css; charset=utf-8']]]);
const consolePage=page.replaceAll('05C 安全候選版','05C-2 Passkey 安全候選版').replace('此頁需通過 Access 身分驗證','此頁需通過擁有者 Passkey 身分驗證').replace('建立安全工作階段','取得本頁安全工作階段').replace('結束本頁工作階段不等於登出 Cloudflare Access。','結束工作階段會撤銷本次登入。').replace('結束工作階段</button>','登出 Passkey</button>').replace('STEP 05C','STEP 05C-2');
// Scope the request-level policy override to this Passkey console; keep the shared legacy client and response headers unchanged.
const consoleScript=originalScript.replace("referrerPolicy:'no-referrer'","referrerPolicy:'strict-origin'").replaceAll('http://127.0.0.1:8790','http://localhost:8791').replaceAll('personal-ai-team-step05c','personal-ai-team-step05c2').replace('/^[0-9a-f]{64}$/','/^[A-Za-z0-9_-]{43}$/').replace('驗證 Access 與安全工作階段…','驗證 Passkey 工作階段…').replace("expiryTimer=setTimeout(()=>disconnect('工作階段已逾期，請重新建立。'),","expiryTimer=setTimeout(()=>{disconnect('工作階段已逾期，請重新登入。');clear();location.replace('/login')},").replace("disconnect('本頁工作階段已撤銷；Cloudflare Access 尚未登出。');clear();","disconnect('本頁工作階段已撤銷。');clear();location.replace('/login');");
const assets=new Map([['/',[consolePage,'text/html; charset=utf-8']],['/app.js',[consoleScript,'text/javascript; charset=utf-8']],['/style.css',[style,'text/css; charset=utf-8']]]);
function headers(type='application/json; charset=utf-8'){
  return new Headers({'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)','Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'});
}
function json(status,data,cookies=[]){const h=headers();for(const cookie of cookies)h.append('Set-Cookie',cookie);return new Response(JSON.stringify({paidApiEnabled:false,...data}),{status,headers:h});}
const fail=(status,code,cookies=[])=>json(status,{ok:false,error:{code}},cookies);
const cookie=(name,value,maxAge)=>name+'='+value+'; Path=/; Max-Age='+maxAge+'; HttpOnly; Secure; SameSite=Strict';
const clearFlow=()=>cookie(FLOW_COOKIE,'',0),clearSession=()=>cookie(SESSION_COOKIE,'',0);
function readCookie(request,name){
  const found=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
  if(found.length!==1)return null;const v=found[0].slice(name.length+1);
  try{return fromB64(v,32).length===32?v:null}catch{return null;}
}
function validInput(x){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')==='consent,dataClass,provider,purpose,task'&&typeof x.task==='string'&&x.task.trim()&&[...x.task.trim()].length<=2000&&Object.hasOwn(MODELS,x.provider)&&typeof x.consent==='boolean'&&['public','sensitive'].includes(x.dataClass)&&['professional','personal'].includes(x.purpose)}
const eligible=x=>x.consent===true&&x.dataClass==='public'&&(x.provider!=='gemini'||x.purpose==='professional')&&!/(?:病歷|身分證|身份證|密碼|api[\s_-]*key|機密|個資|帳號|信用卡|薪資|貸款|信貸|保單|病症|處方|軍職|電話|住址|[A-Z][12]\d{8}|\b09\d{8}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(x.task);
const fallback=(task,reason,budget=null)=>json(200,{ok:true,mode:'rules',reason,budget,result:classify(task)});
function mockResult(provider,route,charge,budget,replayed=false){return json(200,{ok:true,mode:'mock',provider,model:MODELS[provider].model,simulated:true,replayed,estimatedCostCents:charge,budget,result:{...route,ordered:[...route.support,route.lead],reviewBy:'ceo',reason:'本機模擬結果，非真實 AI 分析。'}})}
async function classifyMock(request,env,owner,gate,token){
  const id=request.headers.get('X-PAT-Request-Id');if(!requestIdOK(id))return fail(400,'INVALID_REQUEST_ID');
  let data;try{data=await readBoundedJSON(request,16384,AbortSignal.timeout(8000))}catch(e){return fail(e.message==='BODY_TOO_LARGE'?413:e.message==='INVALID_MEDIA_TYPE'?415:400,'INVALID_REQUEST')}
  if(!validInput(data))return fail(400,'INVALID_REQUEST');const task=data.task.trim();if(!eligible(data))return fallback(task,'CONSENT_OR_PRIVACY_RESTRICTION');
  // If revoked during body reading, do not claim. Already in-flight work may settle; never clear its hold.
  if(!(await gate('session',{token,csrf:request.headers.get('X-PAT-CSRF'),action:'write'})).ok)return fail(403,'AUTH_REQUIRED');
  let ledger,claim;try{ledger=connectBudget05B(env.SECURE_LEDGER);
    claim=await ledger.claim({id,owner,provider:data.provider,fingerprint:await fingerprint(env.LEDGER_HMAC_KEY,['pat05c2-payload-v1',owner,task,data.provider,data.consent,data.dataClass,data.purpose])});
  }catch{return fallback(task,'LEDGER_UNAVAILABLE')}
  if(claim?.ok!==true){if(claim?.reason==='REQUEST_CONFLICT')return fail(409,'REQUEST_CONFLICT');if(claim?.reason==='REQUEST_REPLAY'&&claim.route)return mockResult(data.provider,claim.route,claim.chargeCents,claim.budget,true);return fallback(task,claim?.reason||'LEDGER_UNAVAILABLE',claim?.budget||null)}
  let parsed;try{parsed=await boundedMockCall(data.provider,task,mockTransport(data.provider,task))}
  catch{try{await ledger.unknown(id)}catch{}return fallback(task,'MOCK_USAGE_UNKNOWN',claim.budget)}
  let settled;try{settled=await ledger.settle(id,parsed.usage,parsed.result)}catch{return fallback(task,'LEDGER_UNAVAILABLE',claim.budget)}
  if(!settled?.ok||settled.anomaly||!settled.route)return fallback(task,settled?.anomaly?'BUDGET_BLOCKED':settled?.reason||'MOCK_RESULT_UNAVAILABLE',settled?.budget||claim.budget);
  return mockResult(data.provider,settled.route,settled.chargeCents,settled.budget);
}
export default {async fetch(request,env){
  try{
    const config=candidate(env);if(!config)return fail(503,'CANDIDATE_NOT_CONFIGURED');
    const url=new URL(request.url);if(url.origin!==config.origin)return fail(403,'ORIGIN_NOT_ALLOWED');
    const path=url.pathname,method=request.method,publicAsset=publicAssets.get(path);
    if(publicAsset){if(method!=='GET')return fail(405,'METHOD_NOT_ALLOWED');return new Response(publicAsset[0],{headers:headers(publicAsset[1])})}
    const gate=connectGate(env.PASSKEY_GATE),token=readCookie(request,SESSION_COOKIE),flow=readCookie(request,FLOW_COOKIE);
    if(['/auth/begin','/auth/finish'].includes(path)){
      if(method!=='POST')return fail(405,'METHOD_NOT_ALLOWED');
      if(!sameSource(request,config.origin,true)||request.headers.get('X-PAT-Auth')!=='1')return fail(403,'ORIGIN_NOT_ALLOWED');
      let body;try{body=await readBoundedJSON(request,24576,AbortSignal.timeout(8000))}catch(e){return fail(e.message==='BODY_TOO_LARGE'?413:400,'INVALID_REQUEST')}
      if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'INVALID_REQUEST');
      if(path==='/auth/begin'){
        if(!['enroll','recover','login'].includes(body.kind)||Object.keys(body).sort().join(',')!==(body.kind==='login'?'kind':'kind,proof'))return fail(400,'INVALID_REQUEST');
        const r=await gate('begin',{kind:body.kind,proof:body.proof,priorFlow:flow});
        if(!r.ok)return fail(r.code==='RATE_LIMIT'?429:403,r.code,[clearFlow()]);
        return json(200,{ok:true,publicKey:r.publicKey},[cookie(FLOW_COOKIE,r.flow,120)]);
      }
      if(Object.keys(body).join(',')!=='response'||!flow)return fail(403,'AUTH_REJECTED',[clearFlow()]);
      const r=await gate('finish',{flow,response:body.response,priorSession:token});
      if(!r.ok)return fail(403,'AUTH_REJECTED',[clearFlow()]);
      if(r.kind==='login')return json(200,{ok:true,kind:r.kind},[clearFlow(),cookie(SESSION_COOKIE,r.token,900)]);
      return json(200,{ok:true,kind:r.kind},[clearFlow(),clearSession()]);
    }
    const asset=assets.get(path),write=['/api/ai/classify','/api/logout'].includes(path),get=['/health','/api/session','/api/budget'].includes(path);
    if(!asset&&!write&&!get)return fail(404,'NOT_FOUND');if(method!==(write?'POST':'GET'))return fail(405,'METHOD_NOT_ALLOWED');
    if(!asset&&!sameSource(request,config.origin,write))return fail(403,'ORIGIN_NOT_ALLOWED');
    if(!token){if(path==='/'&&method==='GET'){const h=headers();h.set('Location','/login');return new Response(null,{status:303,headers:h})}return fail(403,'AUTH_REQUIRED')}
    const check=await gate('session',{token,csrf:request.headers.get('X-PAT-CSRF'),action:path==='/api/logout'?'logout':write?'write':path==='/api/session'&&request.headers.get('X-PAT-Session')==='1'?'csrf':'check'});
    if(!check.ok){if(path==='/'){const h=headers();h.set('Location','/login');h.append('Set-Cookie',clearSession());return new Response(null,{status:303,headers:h})}return fail(403,'AUTH_REQUIRED')}
    if(asset)return new Response(asset[0],{headers:headers(asset[1])});
    if(path==='/api/logout')return json(200,{ok:true},[clearSession()]);
    if(path==='/api/session'){if(!check.csrf)return fail(403,'SESSION_HEADER_REQUIRED');return json(200,{ok:true,csrf:check.csrf,expiresAt:check.expiresAt})}
    if(path==='/health')return json(200,{ok:true,service:'personal-ai-team-step05c2',mode:config.mode});
    if(path==='/api/budget'){
      if(config.mode==='disabled')return json(200,{ok:true,mode:'disabled',budget:null});
      try{return json(200,{ok:true,mode:'mock',budget:await connectBudget05B(env.SECURE_LEDGER).status()})}catch{return fail(503,'LEDGER_UNAVAILABLE')}
    }
    if(config.mode!=='mock')return fail(409,'AI_DISABLED'); // staging never parses task, reserves funds or contacts provider
    return classifyMock(request,env,check.owner,gate,token);
  }catch{return fail(503,'SECURITY_GATE_UNAVAILABLE')}
}};
