// STEP05C-2 owner-only WebAuthn gate. No identity from a header or CF Access simulation.
// WebAuthn ceremony and ECDSA verification use pinned SimpleWebAuthn, not homemade crypto.
import {generateRegistrationOptions,generateAuthenticationOptions,verifyRegistrationResponse,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {decodeAttestationObject} from '@simplewebauthn/server/helpers';
import {fingerprint,SESSION_MS} from '../src/security05b.js';
const b64re=/^[A-Za-z0-9_-]+$/;
const toB64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export function fromB64(s,max=16384){
  if(typeof s!=='string'||!b64re.test(s)||s.length>Math.ceil(max*4/3))throw Error('INVALID_ENCODING');
  const b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  if(b.length>max||toB64(b)!==s)throw Error('INVALID_ENCODING');return b;
}
const rand=()=>toB64(crypto.getRandomValues(new Uint8Array(32)));
const secretOK=x=>{try{return fromB64(x,32).length===32}catch{return false}};
const tokenOK=secretOK;
const hash=async t=>toB64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))));
const eq=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const jsonDecode=s=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(fromB64(s,4096)));
const FLOW_TTL=120000,MAX_FLOWS=16,MAX_SESSIONS=16,MAX_BEGIN=30;
const gen=s=>s.owner?.generation||0;
export function candidate(env){
  if(!secretOK(env.LEDGER_HMAC_KEY))return null;
  let u;try{u=new URL(env.APP_ORIGIN);if(u.origin!==env.APP_ORIGIN)return null;}catch{return null;}
  const origin=u.origin;
  // localhost rather than raw IP because a WebAuthn RP ID is a domain.
  if(env.CANDIDATE_KIND==='local'&&origin==='http://localhost:8791')return {origin,rpID:'localhost',mode:env.AI_MODE==='mock'?'mock':'disabled'};
  if(env.CANDIDATE_KIND!=='staging'||u.protocol!=='https:'||u.hostname.endsWith('.invalid')||u.hostname==='localhost'||u.hostname.includes(':')||/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))return null;
  return {origin,rpID:u.hostname,mode:'disabled'};
}
async function proofId(key,env){
  if(!secretOK(key)||eq(key,env.LEDGER_HMAC_KEY))return null;
  return fingerprint(env.LEDGER_HMAC_KEY,['passkey-proof-v1',key]);
}
async function identity(env,config){
  // Stable, not derived from credential ID; recovery must not reset ledger identity.
  const owner=await fingerprint(env.LEDGER_HMAC_KEY,['pat05c2-owner-v1',config.origin]);
  const bytes=Uint8Array.from(owner.match(/../g),x=>parseInt(x,16));
  return {owner,userID:bytes,userHandle:toB64(bytes)};
}
function cleanState(s,now){
  s=s||{owner:null,flows:{},sessions:{},usedProofs:[],rate:{minute:0,count:0}};
  for(const [k,v] of Object.entries(s.flows))if(v.exp<=now)delete s.flows[k];
  for(const [k,v] of Object.entries(s.sessions))if(v.exp<=now)delete s.sessions[k];
  return s;
}
const stateKey='passkey-gate-v1';
const denied=()=>({ok:false,code:'AUTH_REJECTED'});
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
function validateResponse(r,creation){
  if(!plain(r)||r.type!=='public-key'||r.id!==r.rawId||!plain(r.response)||!plain(r.clientExtensionResults))throw Error('INVALID_RESPONSE');
  if(!fromB64(r.id,1023).length)throw Error('INVALID_ID');
  const cd=jsonDecode(r.response.clientDataJSON);
  if(!plain(cd)||(cd.crossOrigin!==undefined&&cd.crossOrigin!==false)||cd.topOrigin!==undefined)throw Error('CROSS_ORIGIN');
  if(creation){
    // Only privacy-preserving none attestation; no cert-chain/metadata network path.
    const obj=decodeAttestationObject(fromB64(r.response.attestationObject,12288));
    if(obj.get('fmt')!=='none'||obj.get('attStmt')?.size!==0)throw Error('ATTESTATION_NOT_NONE');
  }else{
    fromB64(r.response.authenticatorData,2048);fromB64(r.response.signature,512);fromB64(r.response.userHandle,64);
  }
}
/** All state changes are atomic on a single SQLite Durable Object. Verification runs after consuming flow. */
export class PasskeyStore {
  constructor(storage,env,clock=()=>Date.now()){this.storage=storage;this.env=env;this.clock=clock;}
  async begin({kind,proof,priorFlow}){
    const config=candidate(this.env);if(!config||!['enroll','login','recover'].includes(kind))return denied();
    const ident=await identity(this.env,config),flow=rand(),flowHash=await hash(flow),oldFlow=tokenOK(priorFlow)?await hash(priorFlow):null;
    const configured=kind==='enroll'?this.env.PASSKEY_ENROLLMENT_KEY:kind==='recover'?this.env.PASSKEY_RECOVERY_KEY:null;
    const configuredProof=kind==='login'?null:await proofId(configured,this.env);
    const submittedProof=kind==='login'?null:await proofId(proof,this.env);
    // The library produces the challenge; never accept a browser-supplied challenge, origin or RP ID.
    const publicKey=kind==='login'?await generateAuthenticationOptions({rpID:config.rpID,userVerification:'required',timeout:FLOW_TTL}):
      await generateRegistrationOptions({rpName:'PERSONAL AI TEAM',rpID:config.rpID,userName:'owner',userDisplayName:'PERSONAL AI TEAM owner',userID:ident.userID,timeout:FLOW_TTL,
        attestationType:'none',authenticatorSelection:{residentKey:'required',requireResidentKey:true,userVerification:'required',authenticatorAttachment:'platform'},supportedAlgorithmIDs:[-7]});
    return this.storage.transaction(async tx=>{
      const now=this.clock(),s=cleanState(await tx.get(stateKey),now),minute=Math.floor(now/60000);
      if(s.rate.minute!==minute)s.rate={minute,count:0};
      if(s.rate.count>=MAX_BEGIN)return {ok:false,code:'RATE_LIMIT'};
      s.rate.count++;if(oldFlow)delete s.flows[oldFlow];
      const allowed=(kind==='login'&&Boolean(s.owner))||(kind==='enroll'&&!s.owner&&configuredProof&&eq(configuredProof,submittedProof)&&!s.usedProofs.includes(configuredProof))||
        (kind==='recover'&&Boolean(s.owner)&&configuredProof&&eq(configuredProof,submittedProof)&&this.env.PASSKEY_RECOVERY_KEY!==this.env.PASSKEY_ENROLLMENT_KEY&&!s.usedProofs.includes(configuredProof)&&s.usedProofs.length<17);
      if(!allowed||Object.keys(s.flows).length>=MAX_FLOWS){await tx.put(stateKey,s);return denied();}
      s.flows[flowHash]={kind,challenge:publicKey.challenge,generation:gen(s),proofId:configuredProof,exp:now+FLOW_TTL};
      await tx.put(stateKey,s);return {ok:true,flow,publicKey};
    });
  }
  async finish({flow,response,priorSession}){
    const config=candidate(this.env);if(!config||!tokenOK(flow))return denied();
    const ident=await identity(this.env,config),flowHash=await hash(flow);
    // A valid flow is consumed BEFORE checking the signature: no retry after success or failure.
    const captured=await this.storage.transaction(async tx=>{
      const s=cleanState(await tx.get(stateKey),this.clock()),f=s.flows[flowHash];if(!f)return null;
      delete s.flows[flowHash];await tx.put(stateKey,s);if(f.generation!==gen(s))return null;
      return {f,owner:s.owner};
    });
    if(!captured)return denied();
    const {f,owner}=captured;
    try{
      validateResponse(response,f.kind!=='login');
      if(f.kind==='login'){
        if(!owner||response.id!==owner.id||response.response.userHandle!==ident.userHandle)return denied();
        const v=await verifyAuthenticationResponse({response,expectedChallenge:f.challenge,expectedOrigin:config.origin,expectedRPID:config.rpID,expectedType:'webauthn.get',
          credential:{id:owner.id,publicKey:fromB64(owner.publicKey,2048),counter:owner.counter},requireUserVerification:true});
        if(!v.verified||!v.authenticationInfo.userVerified||v.authenticationInfo.credentialID!==owner.id||v.authenticationInfo.credentialDeviceType!==owner.deviceType)return denied();
        const counter=v.authenticationInfo.newCounter,token=rand(),csrf=rand(),tokenHash=await hash(token),csrfHash=await hash(csrf),prev=tokenOK(priorSession)?await hash(priorSession):null;
        return this.storage.transaction(async tx=>{
          const now=this.clock(),s=cleanState(await tx.get(stateKey),now);
          // Re-check generation and current counter after asynchronous verification; concurrent assertions cannot roll it back.
          if(now>=f.exp||!s.owner||gen(s)!==f.generation||s.owner.id!==owner.id||s.owner.counter!==owner.counter||
            (counter!==0||s.owner.counter!==0)&&counter<=s.owner.counter)return denied();
          if(prev)delete s.sessions[prev];if(Object.keys(s.sessions).length>=MAX_SESSIONS)return {ok:false,code:'SESSION_LIMIT'};
          s.owner.counter=counter;s.owner.backedUp=v.authenticationInfo.credentialBackedUp;
          s.sessions[tokenHash]={generation:gen(s),csrfHash,exp:now+SESSION_MS};
          await tx.put(stateKey,s);return {ok:true,kind:'login',token,expiresAt:now+SESSION_MS};
        });
      }
      const key=f.kind==='enroll'?this.env.PASSKEY_ENROLLMENT_KEY:this.env.PASSKEY_RECOVERY_KEY;
      const current=await proofId(key,this.env);if(!current||!eq(current,f.proofId))return denied();
      const v=await verifyRegistrationResponse({response,expectedChallenge:f.challenge,expectedOrigin:config.origin,expectedRPID:config.rpID,expectedType:'webauthn.create',
        requireUserPresence:true,requireUserVerification:true,supportedAlgorithmIDs:[-7]});
      if(!v.verified||v.registrationInfo.fmt!=='none'||!v.registrationInfo.userVerified)return denied();
      const info=v.registrationInfo,c=info.credential;
      if(c.id!==response.id||!c.publicKey?.length||c.publicKey.length>2048||!Number.isSafeInteger(c.counter)||c.counter<0)return denied();
      return this.storage.transaction(async tx=>{
        const s=cleanState(await tx.get(stateKey),this.clock());
        if(this.clock()>=f.exp||gen(s)!==f.generation||s.usedProofs.includes(current)||
          (f.kind==='enroll'&&s.owner)||(f.kind==='recover'&&(!s.owner||s.owner.id===c.id||s.usedProofs.length>=17)))return denied();
        s.owner={id:c.id,publicKey:toB64(c.publicKey),counter:c.counter,deviceType:info.credentialDeviceType,backedUp:info.credentialBackedUp,generation:gen(s)+1};
        s.usedProofs.push(current);s.flows={};s.sessions={}; // Recovery invalidates all old sessions and pending challenges, but leaves budget namespace untouched.
        await tx.put(stateKey,s);return {ok:true,kind:f.kind}; // Registration alone never issues a login cookie: prove possession with a fresh assertion.
      });
    }catch{return denied();}
  }
  async session({token,csrf,action}){
    const config=candidate(this.env);if(!config||!tokenOK(token)||!['check','write','csrf','logout'].includes(action))return denied();
    if(['write','logout'].includes(action)&&!tokenOK(csrf))return denied();
    const tokenHash=await hash(token),given=tokenOK(csrf)?await hash(csrf):null,newCsrf=action==='csrf'?rand():null,newHash=newCsrf?await hash(newCsrf):null;
    const ident=await identity(this.env,config);
    return this.storage.transaction(async tx=>{
      const now=this.clock(),s=cleanState(await tx.get(stateKey),now),r=s.sessions[tokenHash];
      if(!s.owner||!r||r.generation!==gen(s)||r.exp<=now||(['write','logout'].includes(action)&&!eq(given,r.csrfHash)))return denied();
      if(action==='logout'){delete s.sessions[tokenHash];await tx.put(stateKey,s);}
      if(action==='csrf'){r.csrfHash=newHash;await tx.put(stateKey,s);} // no extension of absolute expiry
      return {ok:true,owner:ident.owner,expiresAt:r.exp,...(newCsrf?{csrf:newCsrf}:{})};
    });
  }
}
export class PasskeyGate05C2 {
  constructor(state,env){this.store=new PasskeyStore(state.storage,env);}
  async fetch(req){
    try{
      if(req.method!=='POST')return Response.json(denied(),{status:405});
      const path=new URL(req.url).pathname,body=await req.json();
      if(path==='/begin')return Response.json(await this.store.begin(body));
      if(path==='/finish')return Response.json(await this.store.finish(body));
      if(path==='/session')return Response.json(await this.store.session(body));
      return Response.json(denied(),{status:404});
    }catch{return Response.json(denied(),{status:503});}
  }
}
export function connectGate(ns){
  if(!ns)throw Error('GATE_UNAVAILABLE');const stub=ns.get(ns.idFromName('pat05c2-owner'));
  return async(action,body)=>{
    const r=await stub.fetch('https://passkey.internal/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw Error('GATE_UNAVAILABLE');return r.json();
  };
}
