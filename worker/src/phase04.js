// STEP 04A candidate entrypoint. STEP 03C is left untouched.
// Only an in-process mock transport can be selected. A later reviewed code change
// is required to enable any network transport, even if env contains real keys.
import foundation from './index.js';
import {classify} from './router.js';
import {callProvider,MODELS} from './providers.js';
import {BudgetLedger,connectLedger} from './budget.js';
export {BudgetLedger};
const MAX_BYTES=16384;
const DEPTS={
  ceo:['00｜CEO 總管中心','釐清需求或直接處理'],
  admin:['01｜行政助理','正式文稿、表格或行政流程及檢核'],
  study:['02｜學習助理','重點整理、讀書計畫或練習題'],
  finance:['03｜財務助理','財務試算、假設及風險'],
  life:['04｜生活助理','生活安排及注意事項'],
  health:['05｜健康助理','訓練規劃、恢復及安全提醒'],
  research:['06｜研究助理','查證結果、來源及比較'],
  weather:['07｜氣象助理','天氣、警特報、空氣品質及更新時間']
};
const safeHeaders=(request,env)=>{
  const h=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
  const origin=request.headers.get('Origin');
  if(origin&&origin===env.ALLOWED_ORIGIN)h.set('Access-Control-Allow-Origin',origin);
  return h;
};
function reply(request,env,status,data){return new Response(JSON.stringify(data),{status,headers:safeHeaders(request,env)});}
function fail(request,env,status,code){return reply(request,env,status,{ok:false,error:{code}});}
function mode(env){return env.AI_MODE==='mock'?'mock':'disabled';}
function fallback(task,reason,budget=null){
  return {ok:true,mode:'rules',paidApiEnabled:false,reason,budget,result:classify(task)};
}
function enrich(route){
  const order=[...route.support,route.lead];
  return {...route,ordered:order,reviewBy:'ceo',workItems:order.map(key=>({department:key,label:DEPTS[key][0],role:key===route.lead?'lead':'support',deliverable:DEPTS[key][1]}))};
}
async function verifyOwner(request,env){
  // Reuse STEP 03C's already-tested token validation, fail-closed policy and CORS.
  const h=new Headers({'Content-Type':'application/json'});
  for(const name of ['Origin','Authorization']){const value=request.headers.get(name);if(value)h.set(name,value);}
  return foundation.fetch(new Request('https://foundation.internal/api/classify',{method:'POST',headers:h,body:'{"task":"驗證"}'}),env);
}
async function boundedJSON(request){
  if((request.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()!=='application/json')throw new Error('INVALID_MEDIA_TYPE');
  if(Number(request.headers.get('Content-Length'))>MAX_BYTES)throw new Error('BODY_TOO_LARGE');
  if(!request.body)throw new Error('INVALID_REQUEST');
  const reader=request.body.getReader(),chunks=[];
  let length=0;
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;
      if(length>MAX_BYTES){await reader.cancel().catch(()=>{});throw new Error('BODY_TOO_LARGE');}chunks.push(value);}
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function validInput(x){
  return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>['task','provider','consent','dataClass','purpose'].includes(k))&&
    typeof x.task==='string'&&x.task.trim()&&[...x.task.trim()].length<=2000&&Object.hasOwn(MODELS,x.provider)&&
    (x.consent===undefined||typeof x.consent==='boolean')&&
    (x.dataClass===undefined||['public','sensitive'].includes(x.dataClass))&&
    (x.purpose===undefined||['professional','personal'].includes(x.purpose));
}
function eligible(x){
  // User must explicitly attest to non-sensitive content and consent.
  // This heuristic is only an extra guard, NOT a reliable DLP system.
  if(x.consent!==true||x.dataClass!=='public')return false;
  if(x.provider==='gemini'&&x.purpose!=='professional')return false;
  // Tight default scope: confidential/health/personal finance tasks stay local.
  if (/(?:病歷|身分證|身分證字號|身份證|密碼|api.?key|機密|個資|帳號|信用卡|薪資|貸款|信貸|保單|病症|處方|軍事機密|軍職)/i.test(x.task)) return false;
  return true;
}
// Deterministic simulation, shaped like provider APIs; no real AI output or network.
export function mockTransport(provider,task){
  const rule=classify(task);
  const text=JSON.stringify({lead:rule.lead,support:rule.support,reason:'模擬回覆：依本機規則產生，並非 AI 語意分析。'});
  return async (url,init)=>{
    const expected=provider==='openai'?'https://api.openai.com/v1/responses':
      'https://generativelanguage.googleapis.com/v1beta/models/'+MODELS.gemini.model+':generateContent';
    if(url!==expected||init.method!=='POST')throw new Error('INVALID_MOCK_REQUEST');
    if(provider==='openai')return Response.json({
      model:MODELS.openai.model,status:'completed',usage:{input_tokens:500,output_tokens:120,total_tokens:620},
      output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
    return Response.json({modelVersion:MODELS.gemini.model,
      usageMetadata:{promptTokenCount:500,candidatesTokenCount:100,thoughtsTokenCount:20,totalTokenCount:620},
      candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  };
}
export function createPhase04({ledgerFactory=connectLedger,transportFactory=mockTransport}={}){
  return {async fetch(request,env={}){
    const path=new URL(request.url).pathname;
    if(!['/api/ai/classify','/api/budget'].includes(path))return foundation.fetch(request,env);
    const origin=request.headers.get('Origin');
    if(origin&&origin!==env.ALLOWED_ORIGIN)return fail(request,env,403,'ORIGIN_NOT_ALLOWED');
    const expected=path==='/api/budget'?'GET':'POST';
    if(request.method==='OPTIONS'){
      const headers=(request.headers.get('Access-Control-Request-Headers')||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      if(!origin||request.headers.get('Access-Control-Request-Method')!==expected||
         headers.some(x=>!['authorization','content-type'].includes(x)))return fail(request,env,400,'INVALID_PREFLIGHT');
      const h=safeHeaders(request,env);h.set('Access-Control-Allow-Methods',expected+', OPTIONS');h.set('Access-Control-Allow-Headers','Content-Type, Authorization');
      return new Response(null,{status:204,headers:h});
    }
    if(request.method!==expected)return fail(request,env,405,'METHOD_NOT_ALLOWED');
    try{
      const auth=await verifyOwner(request,env);
      if(!auth.ok)return auth;
      const active=mode(env);
      if(path==='/api/budget'){
        if(active==='disabled')return reply(request,env,200,{ok:true,mode:'disabled',paidApiEnabled:false,budget:null});
        try{return reply(request,env,200,{ok:true,mode:'mock',paidApiEnabled:false,budget:await ledgerFactory(env.BUDGET_LEDGER,'mock').status()});}
        catch{return fail(request,env,503,'LEDGER_UNAVAILABLE');}
      }
      let data;
      try{data=await boundedJSON(request);}
      catch(e){return fail(request,env,e.message==='BODY_TOO_LARGE'?413:e.message==='INVALID_MEDIA_TYPE'?415:400,'INVALID_REQUEST');}
      if(!validInput(data))return fail(request,env,400,'INVALID_REQUEST');
      const task=data.task.trim();
      if(active!=='mock')return reply(request,env,200,fallback(task,'AI_DISABLED'));
      if(!eligible(data))return reply(request,env,200,fallback(task,'CONSENT_OR_PRIVACY_RESTRICTION'));
      let ledger,hold;
      try{
        ledger=ledgerFactory(env.BUDGET_LEDGER,'mock');
        hold=await ledger.reserve(data.provider,crypto.randomUUID());
        if(hold?.ok!==true||typeof hold.id!=='string')return reply(request,env,200,fallback(task,hold?.reason||'LEDGER_UNAVAILABLE',hold?.budget||null));
      }catch{return reply(request,env,200,fallback(task,'LEDGER_UNAVAILABLE'));}
      let parsed;
      try{
        // Fake fixture key only. Never read real provider keys in this phase.
        parsed=await callProvider(data.provider,task,'SIMULATION_ONLY_NOT_A_REAL_KEY',transportFactory(data.provider,task));
      }catch{return reply(request,env,200,fallback(task,'MOCK_PROVIDER_UNAVAILABLE',hold.budget));}
      let settled;
      try{settled=await ledger.settle(hold.id,parsed.usage);}
      catch{return reply(request,env,200,fallback(task,'LEDGER_UNAVAILABLE',hold.budget));}
      if(!settled?.ok || settled.anomaly || !parsed.result)
        return reply(request,env,200,fallback(task,settled?.anomaly?'BUDGET_BLOCKED':'MOCK_RESULT_UNAVAILABLE',settled?.budget||hold.budget));
      return reply(request,env,200,{ok:true,mode:'mock',provider:data.provider,model:MODELS[data.provider].model,paidApiEnabled:false,
        simulated:true,estimatedCostCents:settled.chargeCents,budget:settled.budget,result:enrich(parsed.result)});
    }catch{return fail(request,env,500,'INTERNAL_ERROR');}
  }};
}
export default createPhase04();
