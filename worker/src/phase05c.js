// New, independent protected console. Never contains a live provider path.
// Existing 05B authentication, session, replay and ledger implementations are reused.
import phase05b,{BudgetLedger05B,SessionGate05B} from './phase05b.js';
import {configuredOrigin,ownerContext,isLoopback,sameSource} from './security05b.js';
import {page,style} from './phase05c-ui.js';
import {script} from './phase05c-client.js';
export {BudgetLedger05B,SessionGate05B};
const fixture='pat05c-local-fixture';
const placeholder='REPLACE_WITH_ACCESS_AUDIENCE';
const staticRoutes=new Map([['/',[page,'text/html; charset=utf-8']],['/app.js',[script,'text/javascript; charset=utf-8']],['/style.css',[style,'text/css; charset=utf-8']]]);
function header(type='application/json; charset=utf-8'){
  return {'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'};
}
function response(status,data){return new Response(JSON.stringify({paidApiEnabled:false,...data}),{status,headers:header()})}
const fail=(status,code)=>response(status,{ok:false,error:{code}});
export function candidateMode(env){
  const origin=configuredOrigin(env);
  if(!origin)return null;
  if(env.CANDIDATE_KIND==='local'&&isLoopback(origin)&&env.ACCESS_AUDIENCE===fixture&&env.OWNER_EMAIL==='owner@example.invalid')
    return env.AI_MODE==='mock'?'mock':'disabled';
  // Non-loopback candidates must be explicit staging and use a real owner configuration.
  // Template values cannot accidentally open the candidate, even with a forged fixture context.
  if(env.CANDIDATE_KIND!=='staging'||isLoopback(origin)||new URL(origin).hostname.endsWith('.invalid')||
    typeof env.ACCESS_AUDIENCE!=='string'||!env.ACCESS_AUDIENCE||[fixture,placeholder,'pat05b-local-fixture'].includes(env.ACCESS_AUDIENCE)||
    typeof env.OWNER_EMAIL!=='string'||!env.OWNER_EMAIL.includes('@')||env.OWNER_EMAIL.endsWith('.invalid'))return null;
  return 'disabled';
}
export default {async fetch(request,env,ctx){
  try{
    const mode=candidateMode(env);if(!mode)return fail(503,'CANDIDATE_NOT_CONFIGURED');
    const path=new URL(request.url).pathname,asset=staticRoutes.get(path);
    // Direct Worker routes retain platform Access ctx; no assets binding, no public fast path.
    // Delegate normal API calls to 05B, preserving binding objects and enforcing disabled staging.
    if(!asset&&path!=='/health'&&!(path==='/api/ai/classify'&&mode!=='mock')){
      const r=await phase05b.fetch(request,{...env,AI_MODE:mode},ctx);
      return r;
    }
    const auth=await ownerContext(request,env,ctx);if(!auth.ok)return fail(auth.status,auth.code);
    if(path==='/api/ai/classify')return fail(409,'AI_DISABLED'); // never parse task or reserve money in staging
    if(request.method!=='GET')return fail(405,'METHOD_NOT_ALLOWED');
    if(asset)return new Response(asset[0],{headers:header(asset[1])});
    if(!sameSource(request,auth.origin,false))return fail(403,'ORIGIN_NOT_ALLOWED');
    return response(200,{ok:true,service:'personal-ai-team-step05c',mode});
  }catch{return fail(500,'INTERNAL_ERROR')}
}};
