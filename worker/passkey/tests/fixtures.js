// TEST ONLY: generate real P-256 authenticator fixtures; no production verifier replacement.
import {encodeCBOR} from '@levischuck/tiny-cbor';
export const b64=x=>Buffer.from(x).toString('base64url');
export const bytes=x=>new Uint8Array(Buffer.from(x,'base64url'));
const random=n=>crypto.getRandomValues(new Uint8Array(n));
export const secret=()=>b64(random(32));
const concat=(...parts)=>new Uint8Array(Buffer.concat(parts.map(x=>Buffer.from(x))));
const sha=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',x));
const text=x=>new TextEncoder().encode(x);
function derInt(a){let i=0;while(i<a.length-1&&a[i]===0)i++;let v=a.slice(i);if(v[0]&128)v=concat(Uint8Array.of(0),v);return concat(Uint8Array.of(2,v.length),v)}
function der(raw){const a=derInt(raw.slice(0,32)),b=derInt(raw.slice(32));return concat(Uint8Array.of(48,a.length+b.length),a,b)}
export async function authenticator(){
  const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',kp.publicKey),id=b64(random(32)),cose=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,bytes(jwk.x)],[-3,bytes(jwk.y)]]));
  let userHandle;
  async function authData(rpId,flags,counter,register){
    const count=new Uint8Array(4);new DataView(count.buffer).setUint32(0,counter);
    const base=concat(await sha(text(rpId)),Uint8Array.of(flags),count);
    return register?concat(base,new Uint8Array(16),Uint8Array.of(0,32),bytes(id),cose):base;
  }
  const wrap=(response)=>({id,rawId:id,type:'public-key',clientExtensionResults:{},response});
  return {id,async register(options,{origin='http://localhost:8791',rpId=options.rp.id,challenge=options.challenge,flags=0x45,crossOrigin=false,fmt='none',counter=0}={}){
    userHandle=options.user.id;
    const cd=text(JSON.stringify({type:'webauthn.create',challenge,origin,crossOrigin}));
    const auth=await authData(rpId,flags,counter,true);
    return wrap({clientDataJSON:b64(cd),attestationObject:b64(encodeCBOR(new Map([['fmt',fmt],['authData',auth],['attStmt',new Map()]]))),transports:['internal']})
  },async login(options,{origin='http://localhost:8791',rpId=options.rpId,challenge=options.challenge,flags=0x05,counter=0,handle=userHandle,crossOrigin=false,badSignature=false}={}){
    const cd=text(JSON.stringify({type:'webauthn.get',challenge,origin,crossOrigin})),ad=await authData(rpId,flags,counter,false);
    const raw=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},kp.privateKey,concat(ad,await sha(cd))));
    if(badSignature)raw[10]^=1;
    return wrap({clientDataJSON:b64(cd),authenticatorData:b64(ad),signature:b64(der(raw)),userHandle:handle})
  }};
}
export class MemoryStorage{
  constructor(){this.data=new Map();this.chain=Promise.resolve();}
  async transaction(fn){const before=this.chain;let release;this.chain=new Promise(r=>release=r);await before;try{const copy=structuredClone(this.data);const result=await fn({get:async k=>structuredClone(copy.get(k)),put:async(k,v)=>{copy.set(k,structuredClone(v))}});this.data=copy;return result}finally{release()}}
}
