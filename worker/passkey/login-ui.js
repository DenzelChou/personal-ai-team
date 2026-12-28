// Public shell contains no private payload, credential or department links. Only same-origin WebAuthn.
export const loginPage=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>PERSONAL AI TEAM｜Passkey 登入</title><link rel="stylesheet" href="/login.css"><script src="/login.js" defer></script></head><body><main><section><h1>PERSONAL AI TEAM 2.0</h1><p>安全控制台・僅限擁有者存取</p><button id="signIn">使用通行密鑰登入</button><button id="verify" hidden>繼續系統驗證（Face ID）</button><button id="cancel" hidden>取消驗證</button><p id="status" role="status" aria-live="polite">使用裝置的 Face ID、Touch ID 或系統驗證。</p></section><section><details><summary>首次建立通行密鑰</summary><p>只允許擁有者使用後端配置的一次性註冊密鑰。請勿分享或截圖。</p><label for="enrollKey">一次性註冊密鑰</label><input id="enrollKey" type="password" autocomplete="off" spellcheck="false" maxlength="43"><button id="enroll">建立通行密鑰</button></details></section><section><details><summary>無法使用舊通行密鑰？</summary><p>需由你在受控管理介面核准復原並設定獨立一次性復原密鑰。成功復原會撤銷舊通行密鑰及全部工作階段。</p><label for="recoverKey">一次性復原密鑰</label><input id="recoverKey" type="password" autocomplete="off" spellcheck="false" maxlength="43"><button id="recover">更換通行密鑰</button></details></section><small>本站不要求綁卡、不使用真實 AI；生物辨識資訊由裝置處理，不傳到伺服器。</small></main></body></html>`;
export const loginStyle=`*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#172536;font:16px -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:540px;margin:auto;padding:calc(24px + env(safe-area-inset-top)) 16px 24px}section{background:white;border:1px solid #dce4ed;border-radius:16px;padding:20px;margin-bottom:12px}h1{font-size:24px;margin:0 0 8px;color:#10243a}p,small{line-height:1.6;overflow-wrap:anywhere}button{display:block;width:100%;border:0;background:#245b8f;color:white;font:inherit;font-weight:600;padding:13px;margin-top:12px;border-radius:10px;min-height:44px}button:disabled{opacity:.5}input{width:100%;font:inherit;padding:12px;border:1px solid #b9c9d8;border-radius:9px}label{display:block;margin:12px 0 5px}summary{font-weight:600}small{color:#596b7d}[hidden]{display:none!important}`;
export const loginScript=String.raw`
'use strict';
const $=id=>document.getElementById(id);
const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const dec=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
let busy=false,pending=null;
function state(s){$('status').textContent=s}
function reflect(){for(const k of ['signIn','enroll','recover'])$(k).disabled=busy||Boolean(pending);for(const k of ['verify','cancel']){$(k).hidden=!pending;$(k).disabled=busy;}}
async function post(path,body){
  // Safari sends Origin: null for same-origin POST with no-referrer. Keep strict Origin validation and omit the referrer path.
  const r=await fetch(path,{method:'POST',credentials:'same-origin',redirect:'error',mode:'same-origin',cache:'no-store',referrerPolicy:'strict-origin',headers:{'Content-Type':'application/json','X-PAT-Auth':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||''))throw Error('REJECTED');
  // Bounded before JSON parse; auth response only contains options or a status.
  const reader=r.body.getReader(),parts=[];let n=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>32768){void reader.cancel().catch(()=>{});throw Error('TOO_LARGE')}parts.push(value)}}
  finally{reader.releaseLock()}
  const bytes=new Uint8Array(n);let p=0;for(const c of parts){bytes.set(c,p);p+=c.length}
  const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(d.ok!==true||d.paidApiEnabled!==false)throw Error('UNSAFE');return d;
}
function browserOptions(o,create){
  if(!o||typeof o.challenge!=='string')throw Error('INVALID_OPTIONS');
  const options={...o,challenge:dec(o.challenge)};
  if(create){options.user={...o.user,id:dec(o.user.id)};options.excludeCredentials=(o.excludeCredentials||[]).map(c=>({...c,id:dec(c.id)}))}
  else{if(o.allowCredentials)options.allowCredentials=o.allowCredentials.map(c=>({...c,id:dec(c.id)}))}
  return options;
}
function serialize(c,create){
  if(!c||c.type!=='public-key')throw Error('INVALID_CREDENTIAL');
  const r=c.response,base={clientDataJSON:enc(r.clientDataJSON)};
  if(create){base.attestationObject=enc(r.attestationObject);if(r.getTransports)base.transports=r.getTransports()}
  else{base.authenticatorData=enc(r.authenticatorData);base.signature=enc(r.signature);base.userHandle=r.userHandle?enc(r.userHandle):null}
  return {id:c.id,rawId:enc(c.rawId),type:c.type,response:base,clientExtensionResults:c.getClientExtensionResults()};
}
async function run(kind){
  if(busy)return;
  if(!window.PublicKeyCredential||!navigator.credentials||!window.isSecureContext){state('此瀏覽器無法使用通行密鑰，請使用支援的 HTTPS 瀏覽器。');return}
  const key=kind==='enroll'?$('enrollKey'):kind==='recover'?$('recoverKey'):null;const proof=key?key.value.trim():undefined;if(key)key.value='';
  if(key&&!/^[A-Za-z0-9_-]{43}$/.test(proof||'')){state('請輸入有效的一次性擁有者密鑰。');return}
  busy=true;reflect();state('正在取得一次性驗證挑戰…');
  try{
    const d=await post('/auth/begin',{kind,...(key?{proof}:{})});
    pending={kind,options:browserOptions(d.publicKey,kind!=='login')};state('已取得挑戰，請點選「繼續系統驗證」，使用 Face ID 或裝置驗證。');
  }catch{state('驗證未完成或逾期；未授權存取，請重新操作。')}
  finally{busy=false;reflect()}
}
async function verify(){
  if(busy||!pending)return;
  const {kind,options}=pending;pending=null;busy=true;reflect();
  try{
    // Invoke native WebAuthn directly from this fresh click (Safari user activation).
    const create=kind!=='login';
    const c=create?await navigator.credentials.create({publicKey:options}):await navigator.credentials.get({publicKey:options});
    const result=await post('/auth/finish',{response:serialize(c,create)});
    if(result.kind!==kind)throw Error('UNSAFE');
    if(kind==='login'){state('登入成功。');location.replace('/')}
    else state(kind==='enroll'?'通行密鑰已建立，請再點選登入。':'復原完成，舊工作階段已撤銷，請使用新通行密鑰登入。');
  }catch{state('驗證未完成或逾期；未授權存取，請重新操作。')}
  finally{busy=false;reflect()}
}
$('signIn').onclick=()=>run('login');$('enroll').onclick=()=>run('enroll');$('recover').onclick=()=>run('recover');$('verify').onclick=verify;$('cancel').onclick=()=>{pending=null;state('已取消，挑戰將自動到期。');reflect()};window.addEventListener('pagehide',()=>{pending=null;$('enrollKey').value='';$('recoverKey').value=''});
reflect();
`;
