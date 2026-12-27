// STEP05B secure local candidate exclusively. No real provider transport or secrets read.
import {classify} from './router.js';
import {MODELS,buildProviderRequest,parseProviderResponse} from './providers.js';
import {mockTransport} from './phase04.js';
import {ownerContext,sameSource,fingerprint,requestIdOK,connectSessions,issueSession,checkSession,sessionCookie,expiredCookie,SessionGate05B,isLoopback} from './security05b.js';
import {BudgetLedger05B,connectBudget05B} from './budget05b.js';
import {page,script,style} from './phase05b-ui.js';
export {BudgetLedger05B,SessionGate05B};
const PROVIDER_RESPONSE_MAX=65536;
const MAX_REQUEST=16384;
const waitAbort=(promise,signal)=>{
  if(!signal)return promise;
  if(signal.aborted)return Promise.reject(Error('TIMEOUT'));
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(Error('TIMEOUT'));
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
};
export async function readBoundedJSON(message,maxBytes,signal){
  if(!/^application\/json(?:\s*;|$)/i.test(message.headers.get('Content-Type')||''))throw Error('INVALID_MEDIA_TYPE');
  const n=message.headers.get('Content-Length');
  if(n!==null&&(!/^\d+$/.test(n)||Number(n)>maxBytes))throw Error('BODY_TOO_LARGE');
  if(!message.body)throw Error('INVALID_JSON');
  const reader=message.body.getReader();let length=0;const chunks=[];
  try{
    for(;;){
      const {value,done}=await waitAbort(reader.read(),signal);if(done)break;
      length+=value.byteLength;if(length>maxBytes)throw Error('BODY_TOO_LARGE');
      chunks.push(value);
    }
    const bytes=new Uint8Array(length);let offset=0;
    for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch(e){void reader.cancel().catch(()=>{});throw e;}
  finally{reader.releaseLock();}
}
export async function boundedMockCall(provider,task,transport,timeoutMs=15000){
  if(typeof transport!=='function')throw Error('MOCK_TRANSPORT_REQUIRED');
  const {url,init}=buildProviderRequest(provider,task,'SIMULATION_ONLY_NOT_A_REAL_KEY');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const r=await waitAbort(transport(url,{...init,redirect:'error',signal:controller.signal}),controller.signal);
    if(!r?.ok||r.redirected)throw Error('PROVIDER_FAILURE');
    return parseProviderResponse(provider,await readBoundedJSON(r,PROVIDER_RESPONSE_MAX,controller.signal));
  }finally{clearTimeout(timer);}
}
function headers(type='application/json; charset=utf-8'){
  return new Headers({'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Resource-Policy':'same-origin'});
}
function json(status,data,extra={}){
  const h=headers();for(const [k,v] of Object.entries(extra))h.set(k,v);
  return new Response(JSON.stringify({paidApiEnabled:false,...data}),{status,headers:h});
}
function fail(status,code){return json(status,{ok:false,error:{code}});}
function fallback(task,reason,budget=null){return json(200,{ok:true,mode:'rules',reason,budget,result:classify(task)});}
function validInput(x){
  return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')==='consent,dataClass,provider,purpose,task'&&
    typeof x.task==='string'&&x.task.trim()&&[...x.task.trim()].length<=2000&&Object.hasOwn(MODELS,x.provider)&&
    typeof x.consent==='boolean'&&['public','sensitive'].includes(x.dataClass)&&['professional','personal'].includes(x.purpose);
}
function eligible(x){
  return x.consent===true&&x.dataClass==='public'&&(x.provider!=='gemini'||x.purpose==='professional')&&
    !/(?:病歷|身分證|身份證|密碼|api[\s_-]*key|機密|個資|帳號|信用卡|薪資|貸款|信貸|保單|病症|處方|軍職|電話|住址|[A-Z][12]\d{8}|\b09\d{8}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(x.task);
}
function mockResult(provider,route,charge,budget,replayed=false){
  return json(200,{ok:true,mode:'mock',provider,model:MODELS[provider].model,simulated:true,replayed,estimatedCostCents:charge,
    budget,result:{...route,ordered:[...route.support,route.lead],reviewBy:'ceo',reason:'本機模擬結果，非真實 AI 分析。'}});
}
export function createPhase05B({sessionFactory=connectSessions,budgetFactory=connectBudget05B,transportFactory=mockTransport}={}){
  return {async fetch(request,env,ctx){
    try{
      const auth=await ownerContext(request,env,ctx);
      if(!auth.ok)return fail(auth.status,auth.code);
      const path=new URL(request.url).pathname,method=request.method;
      // Direct Worker responses, not Static Assets. Access required before every route.
      if(['/', '/app.js','/style.css'].includes(path)){
        if(method!=='GET')return fail(405,'METHOD_NOT_ALLOWED');
        return new Response(path==='/'?page:path==='/app.js'?script:style,{headers:headers(path==='/'?'text/html; charset=utf-8':path==='/app.js'?'text/javascript; charset=utf-8':'text/css; charset=utf-8')});
      }
      const get=['/health','/api/session','/api/budget'],post=['/api/ai/classify','/api/logout'];
      if(!get.includes(path)&&!post.includes(path))return fail(404,'NOT_FOUND');
      const write=post.includes(path);
      if(method!==(write?'POST':'GET'))return fail(405,'METHOD_NOT_ALLOWED');
      if(!sameSource(request,auth.origin,write))return fail(403,'ORIGIN_NOT_ALLOWED');
      const mock=env.AI_MODE==='mock'&&isLoopback(auth.origin);
      if(path==='/health')return json(200,{ok:true,service:'personal-ai-team-step05b',mode:mock?'mock':'disabled'});
      let sessions;
      try{sessions=sessionFactory(env.SECURE_SESSIONS);}catch{return fail(503,'SESSION_UNAVAILABLE');}
      if(path==='/api/session'){
        if(request.headers.get('X-PAT-Session')!=='1')return fail(403,'SESSION_HEADER_REQUIRED');
        try{
          const s=await issueSession(sessions,request,auth.owner);
          if(!s.ok)return fail(503,'SESSION_LIMIT');
          return json(200,{ok:true,csrf:s.csrf,expiresAt:s.expiresAt},{'Set-Cookie':sessionCookie(s.token)});
        }catch{return fail(503,'SESSION_UNAVAILABLE');}
      }
      try{if(!await checkSession(sessions,request,auth.owner,write,path==='/api/logout'))return fail(403,'SESSION_OR_CSRF_REQUIRED');}
      catch{return fail(503,'SESSION_UNAVAILABLE');}
      if(path==='/api/logout')return json(200,{ok:true},{'Set-Cookie':expiredCookie()});
      if(path==='/api/budget'){
        if(!mock)return json(200,{ok:true,mode:'disabled',budget:null});
        try{return json(200,{ok:true,mode:'mock',budget:await budgetFactory(env.SECURE_LEDGER).status()});}
        catch{return fail(503,'LEDGER_UNAVAILABLE');}
      }
      const id=request.headers.get('X-PAT-Request-Id');
      if(!requestIdOK(id))return fail(400,'INVALID_REQUEST_ID');
      let data;
      try{data=await readBoundedJSON(request,MAX_REQUEST,AbortSignal.timeout(8000));}
      catch(e){return fail(e.message==='BODY_TOO_LARGE'?413:e.message==='INVALID_MEDIA_TYPE'?415:400,'INVALID_REQUEST');}
      if(!validInput(data))return fail(400,'INVALID_REQUEST');
      const task=data.task.trim();
      if(!mock)return fallback(task,'AI_DISABLED');
      if(!eligible(data))return fallback(task,'CONSENT_OR_PRIVACY_RESTRICTION');
      let ledger,claim;
      try{
        ledger=budgetFactory(env.SECURE_LEDGER);
        claim=await ledger.claim({id,owner:auth.owner,provider:data.provider,
          fingerprint:await fingerprint(env.LEDGER_HMAC_KEY,['pat05b-payload-v1',auth.owner,task,data.provider,data.consent,data.dataClass,data.purpose])});
      }catch{return fallback(task,'LEDGER_UNAVAILABLE');}
      if(claim?.ok!==true){
        if(claim?.reason==='REQUEST_CONFLICT')return fail(409,'REQUEST_CONFLICT');
        if(claim?.reason==='REQUEST_REPLAY'&&claim.route)return mockResult(data.provider,claim.route,claim.chargeCents,claim.budget,true);
        return fallback(task,claim?.reason||'LEDGER_UNAVAILABLE',claim?.budget||null);
      }
      let parsed;
      try{parsed=await boundedMockCall(data.provider,task,transportFactory(data.provider,task));}
      catch{
        try{await ledger.unknown(id);}catch{/* pending reservation stays held */}
        return fallback(task,'MOCK_USAGE_UNKNOWN',claim.budget);
      }
      let settled;
      try{settled=await ledger.settle(id,parsed.usage,parsed.result);}
      catch{return fallback(task,'LEDGER_UNAVAILABLE',claim.budget);}
      if(!settled?.ok||settled.anomaly||!settled.route)return fallback(task,settled?.anomaly?'BUDGET_BLOCKED':settled?.reason||'MOCK_RESULT_UNAVAILABLE',settled?.budget||claim.budget);
      return mockResult(data.provider,settled.route,settled.chargeCents,settled.budget);
    }catch{return fail(500,'INTERNAL_ERROR');}
  }};
}
export default createPhase05B();
