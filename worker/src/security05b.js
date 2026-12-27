// STEP 05B isolated candidate: actual Cloudflare Access context only.
// No trusting client identity headers, cookies as identity, or fake production auth.
export const SESSION_MS=15*60*1000;
export const COOKIE='__Host-pat05b';
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async value=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
const isHex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const keyOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(x);
export const requestIdOK=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
export const isLoopback=origin=>origin==='http://127.0.0.1:8790';
export function configuredOrigin(env){
  try{
    const u=new URL(env.APP_ORIGIN);
    if(u.origin!==env.APP_ORIGIN||(!isLoopback(u.origin)&&u.protocol!=='https:'))return null;
    return u.origin;
  }catch{return null;}
}
export async function ownerContext(request,env,ctx){
  const origin=configuredOrigin(env), actual=new URL(request.url).origin;
  if(!origin||origin!==actual)return {ok:false,status:403,code:'ORIGIN_NOT_ALLOWED'};
  if(typeof env.ACCESS_AUDIENCE!=='string'||!env.ACCESS_AUDIENCE||env.ACCESS_AUDIENCE.length>256||
     typeof env.OWNER_EMAIL!=='string'||!env.OWNER_EMAIL.includes('@')||!keyOK(env.LEDGER_HMAC_KEY))
    return {ok:false,status:503,code:'ACCESS_NOT_CONFIGURED'};
  const access=ctx?.access;
  if(!access||access.aud!==env.ACCESS_AUDIENCE||typeof access.getIdentity!=='function')
    return {ok:false,status:403,code:'ACCESS_REQUIRED'};
  let identity;
  try{identity=await access.getIdentity();}catch{return {ok:false,status:403,code:'ACCESS_REQUIRED'};}
  const owner=env.OWNER_EMAIL.trim().toLowerCase();
  if(typeof identity?.email!=='string'||identity.email.toLowerCase()!==owner)
    return {ok:false,status:403,code:'OWNER_REQUIRED'};
  return {ok:true,origin,owner:await fingerprint(env.LEDGER_HMAC_KEY,['owner-v1',env.ACCESS_AUDIENCE,owner])};
}
export function sameSource(request,origin,write=false){
  const sent=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
  if(sent!==null&&sent!==origin)return false;
  if(site!==null && site!=='same-origin' && (write || site!=='none'))return false;
  return !write||sent===origin;
}
export async function fingerprint(secret,value){
  if(!keyOK(secret))throw Error('FINGERPRINT_KEY_MISSING');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(value))));
}
export function cookieValue(request){
  const matches=(request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));
  if(matches.length!==1)return null;
  const value=matches[0].slice(COOKIE.length+1);
  return isHex(value)?value:null;
}
export const sessionCookie=token=>COOKIE+'='+token+'; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Strict';
export const expiredCookie=()=>COOKIE+'=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict';
const validHash=isHex;
class SessionStore {
  constructor(storage,clock=()=>Date.now()){this.storage=storage;this.clock=clock;}
  async create(owner,tokenHash,csrfHash,previousHash){
    if(![owner,tokenHash,csrfHash].every(validHash)||(previousHash!==null&&!validHash(previousHash)))throw Error('INVALID_SESSION');
    return this.storage.transaction(async tx=>{
      const now=this.clock(),records=await tx.get('sessions')||{};
      for(const [id,r] of Object.entries(records))if(r.exp<=now)delete records[id];
      // Rotation only invalidates the previous session for this owner.
      if(previousHash&&records[previousHash]?.owner===owner)delete records[previousHash];
      if(Object.keys(records).length>=16)return {ok:false,reason:'SESSION_LIMIT'};
      records[tokenHash]={owner,csrfHash,exp:now+SESSION_MS};
      await tx.put('sessions',records);return {ok:true,expiresAt:now+SESSION_MS};
    });
  }
  async check(owner,tokenHash,csrfHash,write=false){
    if(![owner,tokenHash].every(validHash)||(write&&!validHash(csrfHash)))return {ok:false};
    return this.storage.transaction(async tx=>{
      const records=await tx.get('sessions')||{},r=records[tokenHash];
      return {ok:Boolean(r&&r.exp>this.clock()&&r.owner===owner&&(!write||r.csrfHash===csrfHash))};
    });
  }
  async revoke(owner,tokenHash,csrfHash){
    if(![owner,tokenHash,csrfHash].every(validHash))return {ok:false};
    return this.storage.transaction(async tx=>{
      const records=await tx.get('sessions')||{},r=records[tokenHash];
      if(!r||r.exp<=this.clock()||r.owner!==owner||r.csrfHash!==csrfHash)return {ok:false};
      delete records[tokenHash];await tx.put('sessions',records);return {ok:true};
    });
  }
}
export {SessionStore};
export class SessionGate05B {
  constructor(state){this.store=new SessionStore(state.storage);}
  async fetch(request){
    try{
      if(request.method!=='POST')return Response.json({ok:false},{status:405});
      const path=new URL(request.url).pathname,d=await request.json();
      if(path==='/create')return Response.json(await this.store.create(d.owner,d.tokenHash,d.csrfHash,d.previousHash));
      if(path==='/check')return Response.json(await this.store.check(d.owner,d.tokenHash,d.csrfHash,d.write===true));
      if(path==='/revoke')return Response.json(await this.store.revoke(d.owner,d.tokenHash,d.csrfHash));
      return Response.json({ok:false},{status:404});
    }catch{return Response.json({ok:false},{status:503});}
  }
}
export function connectSessions(ns){
  if(!ns)throw Error('SESSION_UNAVAILABLE');
  const stub=ns.get(ns.idFromName('pat05b-sessions'));
  async function call(action,body){
    const res=await stub.fetch('https://session.internal/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!res.ok)throw Error('SESSION_UNAVAILABLE');return res.json();
  }
  return {create:d=>call('create',d),check:d=>call('check',d),revoke:d=>call('revoke',d)};
}
export async function issueSession(sessions,request,owner){
  const token=random(),csrf=random(),previous=cookieValue(request);
  const r=await sessions.create({owner,tokenHash:await digest(token),csrfHash:await digest(csrf),previousHash:previous?await digest(previous):null});
  return r.ok===true?{ok:true,token,csrf,expiresAt:r.expiresAt}:{ok:false};
}
export async function checkSession(sessions,request,owner,write=false,revoke=false){
  const token=cookieValue(request),csrf=request.headers.get('X-PAT-CSRF');
  if(!token||(write&&!isHex(csrf)))return false;
  const body={owner,tokenHash:await digest(token),csrfHash:write?await digest(csrf):null,write};
  const r=await (revoke?sessions.revoke(body):sessions.check(body));return r.ok===true;
}
