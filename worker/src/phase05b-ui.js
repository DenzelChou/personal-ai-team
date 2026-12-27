// A minimal protected diagnostics page, not a replacement for the user's 2.0 control console.
export const page=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PERSONAL AI TEAM｜05B 本機安全測試</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>PERSONAL AI TEAM</h1><p>05B 本機安全測試・僅模擬，不呼叫付費 API</p><section><h2>工作階段</h2><button id="connect">建立測試工作階段</button><button id="logout" disabled>結束測試工作階段</button><p id="status" role="status"></p></section><section><h2>公開測試任務</h2><label for="task">測試文字</label><textarea id="task" maxlength="2000" placeholder="只使用虛構或公開文字"></textarea><label for="provider">模擬供應商</label><select id="provider"><option value="openai">OpenAI</option><option value="gemini">Gemini</option></select><label><input type="checkbox" id="consent"> 我確認為公開專業測試資料，且同意本次本機模擬</label><button id="submit" disabled>模擬分流</button><button id="budget" disabled>讀取模擬帳本</button><pre id="result" aria-live="polite"></pre></section></main><script src="/app.js" defer></script></body></html>`;
export const style=`*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#172536;font:16px -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:680px;margin:auto;padding:24px 16px}h1{color:#173b60;margin-top:0}section{background:#fff;border:1px solid #dce4ed;border-radius:14px;padding:16px;margin:16px 0}label{display:block;margin:12px 0 6px}textarea,select{display:block;width:100%;font:inherit;padding:10px;border:1px solid #b9c9d8;border-radius:8px}textarea{min-height:96px}button{font:inherit;background:#245b8f;color:white;border:0;border-radius:8px;padding:10px 12px;margin:8px 4px 0 0}button:disabled{opacity:.45}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}p{line-height:1.5}`;
export const script=`
'use strict';
const $=id=>document.getElementById(id);
let csrf='',busy=false;
function sync(){for(const k of ['submit','budget','logout'])$(k).disabled=!csrf||busy;$('connect').disabled=busy||Boolean(csrf);}
function clear(message){csrf='';$('consent').checked=false;$('result').textContent='';$('status').textContent=message;sync();}
async function send(path,{method='GET',body,id}={}){
 const h={};if(path==='/api/session')h['X-PAT-Session']='1';
 if(method==='POST'){h['Content-Type']='application/json';h['X-PAT-CSRF']=csrf;if(id)h['X-PAT-Request-Id']=id;}
 const r=await fetch(path,{method,headers:h,...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
 if(!r.ok){if(r.status===403||r.status===401)clear('工作階段失效，請重新驗證。');throw Error('REQUEST_REJECTED');}
 const d=await r.json();if(d.ok!==true||d.paidApiEnabled!==false)throw Error('UNSAFE_RESPONSE');return d;
}
async function run(fn){if(busy)return;busy=true;sync();try{await fn();}catch{$('status').textContent='請求未完成；不自動重試。';}finally{busy=false;sync();}}
$('connect').onclick=()=>run(async()=>{const d=await send('/api/session');if(!/^[0-9a-f]{64}$/.test(d.csrf))throw Error('INVALID_CSRF');csrf=d.csrf;$('status').textContent='本機測試工作階段已建立。';});
$('submit').onclick=()=>run(async()=>{const task=$('task').value.trim();if(!task||!$('consent').checked){$('status').textContent='請輸入公開測試文字並同意本次模擬。';return;}
 $('consent').checked=false;const d=await send('/api/ai/classify',{method:'POST',id:crypto.randomUUID(),body:{task,provider:$('provider').value,consent:true,dataClass:'public',purpose:'professional'}});
 $('result').textContent=JSON.stringify({mode:d.mode,replayed:d.replayed||false,reason:d.reason,result:d.result,budget:d.budget},null,2);
});
$('budget').onclick=()=>run(async()=>{const d=await send('/api/budget');$('result').textContent=JSON.stringify(d.budget,null,2);});
$('logout').onclick=()=>run(async()=>{await send('/api/logout',{method:'POST',body:{}});clear('測試工作階段已結束。');});
$('task').oninput=()=>$('consent').checked=false;$('provider').onchange=()=>$('consent').checked=false;
window.addEventListener('pagehide',()=>{csrf='';$('consent').checked=false;$('result').textContent='';sync();});
sync();
`;
