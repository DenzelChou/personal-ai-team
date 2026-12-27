// Independent browser script: no client provider secrets; no remote API addresses.
export const script=String.raw`
'use strict';
const storeKey='personal-ai-team-links-v1';
const items=[
['ceo','00｜CEO 總管中心','👑'],['admin','01｜行政助理','📄'],['study','02｜學習助理','📚'],['finance','03｜財務助理','💰'],['life','04｜生活助理','🏡'],['health','05｜健康助理','❤️'],['research','06｜研究助理','🔎'],['weather','07｜氣象助理','🌤️']];
const rules=[
{key:'admin',words:['公文','簽呈','函稿','核銷','採購','差旅','公務','發票','行政','郵件','excel','gmail'],output:'正式文稿、表格或行政處理步驟'},
{key:'study',words:['預算法','審計法','決算法','考試','讀書','法條','申論','學習','複習','多益','單字'],output:'重點整理、讀書計畫或練習題'},
{key:'finance',words:['貸款','信貸','利率','月付','本金','利息','債務','保費','預算','現金流','理財','分期','財務','費用'],output:'財務試算、假設及風險'},
{key:'life',words:['旅遊','旅行','親子','景點','餐廳','住宿','行程','家庭','孩子','幼兒','自駕','育兒'],output:'生活或旅遊安排及注意事項'},
{key:'health',words:['運動','訓練','跑步','單車','三鐵','肌力','有氧','飲食','睡眠','健身','重訓'],output:'訓練安排、恢復及安全提醒'},
{key:'research',words:['搜尋','查證','比較','最新','政策','法規','新聞','研究','產品','價格','評價','查詢'],output:'查證結果、來源及比較'},
{key:'weather',words:['天氣','氣溫','降雨','下雨','氣象','空氣品質','aqi','pm2.5','紫外線','颱風'],output:'天氣與空氣品質資料及更新時間'}];
const $=id=>document.getElementById(id);
const name=k=>items.find(i=>i[0]===k)?.[1]||k;
function valid(v){try{const u=new URL(v);return typeof v==='string'&&v.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.hostname==='chatgpt.com'}catch{return false}}
function getLinks(){const safe={};try{const obj=JSON.parse(localStorage.getItem(storeKey)||'{}');for(const [k] of items)if(Object.hasOwn(obj,k)&&valid(obj[k]))safe[k]=obj[k]}catch{}return safe}
function settings(){const links=getLinks();$('fields').replaceChildren();$('settingsStatus').textContent='';items.forEach(([k,n])=>{const l=document.createElement('label');l.textContent=n;l.htmlFor='url-'+k;const i=document.createElement('input');i.id='url-'+k;i.type='url';i.maxLength=2048;i.autocomplete='off';i.placeholder='https://chatgpt.com/...';i.value=links[k]||'';$('fields').append(l,i)});$('settings').showModal()}
function refresh(){const links=getLinks();$('departments').replaceChildren();items.forEach(([k,n,ico])=>{const d=document.createElement('div');d.className='dept';const t=document.createElement('strong');t.textContent=ico+' '+n;const b=document.createElement('button');b.className='alt';b.textContent=links[k]?'開啟聊天室 ↗':'設定聊天室';b.onclick=()=>openDept(k);d.append(t,b);$('departments').append(d)})}
function openDept(k){const url=getLinks()[k];if(valid(url)){window.open(url,'_blank','noopener,noreferrer')}else{settings()}}
function classify(task){
const t=task.toLowerCase();
const scored=rules.map((r,i)=>({...r,i,hits:r.words.filter(w=>t.includes(w.toLowerCase()))})).filter(r=>r.hits.length);
if(!scored.length)return {lead:'ceo',ordered:['ceo'],hits:[]};
scored.sort((a,b)=>b.hits.length-a.hits.length||a.i-b.i);
let lead=scored[0].key;
// Explicit intent patterns override broad supporting terms.
if(/旅遊|旅行|親子行程|景點/.test(t)&&scored.some(r=>r.key==='life'))lead='life';
else if(/貸款|信貸|債務|現金流/.test(t))lead='finance';
else if(/考試|讀書計畫|多益/.test(t))lead='study';
const selected=scored.filter(r=>r.key===lead||r.hits.length>=2||['research','weather'].includes(r.key));
const priority=['research','weather','admin','study','finance','health','life'];
const support=selected.filter(r=>r.key!==lead).sort((a,b)=>priority.indexOf(a.key)-priority.indexOf(b.key));
return {lead,ordered:support.map(r=>r.key).concat(lead),hits:selected.map(r=>name(r.key)+'：'+r.hits.join('、'))};
}
let current=null;
function render(task,c,modeLabel,reason){
if($('taskInput').value.trim()!==task)return; current=c; $('resultMode').textContent=modeLabel;
$('lead').textContent='主責：'+name(c.lead)+'；協辦：'+(c.ordered.filter(k=>k!==c.lead).map(name).join('、')||'無');
$('reason').textContent=reason|| (c.hits.length?'命中關鍵字：'+c.hits.join('；')+'。規則式建議，請依實際需求確認。':'未命中明確關鍵字，先交 CEO 判斷。');
$('order').replaceChildren();$('resultLinks').replaceChildren();
const order=c.ordered.length?c.ordered:['ceo'];
order.forEach((k,i)=>{const li=document.createElement('li');li.textContent=name(k)+'｜'+(k===c.lead?'主責整合':'協辦提供資料');$('order').append(li);const b=document.createElement('button');b.className='alt';b.textContent='開啟 '+name(k).slice(0,2);b.onclick=()=>openDept(k);$('resultLinks').append(b)});
const d=new Date();const date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const id='PAT-'+date.replaceAll('-','')+'-'+crypto.randomUUID().slice(0,8).toUpperCase();
const lines=['PERSONAL AI TEAM｜派工單 2.0','任務編號：'+id,'任務日期：'+date,'分流來源：'+modeLabel,'主責部門：'+name(c.lead),'協辦部門：'+(order.filter(k=>k!==c.lead).map(name).join('、')||'無'),'','任務目的／使用者需求：',task,'','建議執行順序：',...order.map((k,i)=>(i+1)+'. '+name(k)+'：'+(rules.find(r=>r.key===k)?.output||'確認需求及分工')+'。'),'','交付格式：','1. 結論與可直接使用的成果。','2. 資料來源、假設與風險；不確定事項明確標示。','3. 待確認事項及下一步。','4. 協辦先回傳成果給使用者，再由主責整合；最後交 CEO 審核。','派工來源：00｜CEO 總管中心'];
$('dispatch').value=lines.join('\n');$('status').textContent='';$('result').hidden=false;$('result').scrollIntoView({behavior:'smooth',block:'nearest'});
}
$('clear').onclick=clear;$('newTask').onclick=clear;$('settingsBtn').onclick=settings;$('cancel').onclick=()=>$('settings').close();
$('save').onclick=()=>{const links={};for(const [k,n] of items){const v=$('url-'+k).value.trim();if(v&&!valid(v)){$('settingsStatus').textContent=n+'：請輸入 https://chatgpt.com 的有效網址。';return}if(v)links[k]=v}try{localStorage.setItem(storeKey,JSON.stringify(links));$('settings').close();refresh();$('analysisStatus').textContent='聊天室連結已儲存在此網站。'}catch{$('settingsStatus').textContent='無法儲存，請確認瀏覽器允許本機儲存。'}};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('dispatch').value);$('status').textContent='派工單已複製。'}catch(e){$('dispatch').focus();$('dispatch').select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}$('status').textContent=ok?'派工單已複製。':'請長按派工單文字並選擇複製。'}};

const loopback=location.origin==='http://127.0.0.1:8790';
const known=new Set(items.map(x=>x[0]));
const sensitive=/(?:病歷|身分證|身份證|密碼|api[\s_-]*key|機密|個資|帳號|信用卡|薪資|貸款|信貸|保單|病症|處方|軍職|電話|住址|[A-Z][12]\d{8}|\b09\d{8}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i;
const reasons={AI_DISABLED:'AI 未啟用',CONSENT_OR_PRIVACY_RESTRICTION:'資料或用途限制',LEDGER_UNAVAILABLE:'帳本不可用',BUDGET_LIMIT:'模擬額度不足',REQUEST_LIMIT:'模擬次數上限',BUDGET_BLOCKED:'帳本異常已封鎖',PRIOR_MONTH_PENDING:'有前月未結算預留',REQUEST_PENDING:'同一請求處理中',REQUEST_UNKNOWN:'同一請求用量未知',RECONCILIATION_REQUIRED:'需要對帳',MOCK_RESULT_UNAVAILABLE:'模擬回覆不可用',MOCK_USAGE_UNKNOWN:'模擬用量未知'};
let csrf='',expiresAt=0,expiryTimer=null,mode='disabled',inFlight=null,epoch=0,ledgerCurrent=false,blocked=false,operation=null;
const setText=(id,text)=>{$(id).textContent=text};
function reflect(){
  $('connect').disabled=Boolean(inFlight)||Boolean(csrf);
  $('disconnect').disabled=!csrf||Boolean(inFlight);
  $('mockControls').hidden=!(loopback&&csrf&&mode==='mock');
  $('mockAnalyze').disabled=!csrf||mode!=='mock'||Boolean(inFlight)||!ledgerCurrent||(blocked&&!operation);
  $('refreshBudget').disabled=!csrf||mode!=='mock'||Boolean(inFlight);
  $('mockAnalyze').textContent=operation?'重查同一請求（不重扣）':'模擬分析';
}
function begin(){if(inFlight)return null;const op={id:++epoch,controller:new AbortController()};inFlight=op;reflect();return op}
function active(op){return inFlight===op&&epoch===op.id}
function finish(op){if(active(op)){inFlight=null;reflect()}}
function cancel(){if(inFlight)inFlight.controller.abort();inFlight=null;epoch++;reflect()}
function invalidateBudget(message){ledgerCurrent=false;if(!$('budgetPanel').hidden)setText('budgetMessage',message+'（先前數字非即時）');reflect()}
function hideBudget(){ledgerCurrent=false;blocked=false;$('budgetPanel').hidden=true;for(const id of ['targetAmount','capAmount','spentAmount','reservedAmount','priorAmount','remainingAmount','callAmount'])setText(id,'—');$('budgetMeter').value=0;setText('budgetMessage','')}
function hideResult(){current=null;$('result').hidden=true;$('dispatch').value='';$('status').textContent='';$('resultLinks').replaceChildren();$('lead').textContent='';$('reason').textContent='';$('order').replaceChildren()}
function clearOperation(){operation=null;setText('operationStatus','');reflect()}
function disconnect(message='工作階段已結束。'){
  cancel();csrf='';expiresAt=0;mode='disabled';clearTimeout(expiryTimer);expiryTimer=null;
  $('consent').checked=false;hideBudget();setText('workerStatus',message);reflect();
}
function taskText(){const t=$('taskInput').value.trim();if(!t){setText('analysisStatus','請先輸入任務內容。');$('taskInput').focus();return null}if([...t].length>2000){setText('analysisStatus','任務請控制在 2,000 字內。');return null}return t}
function local(task,message='本機規則分析・未呼叫 Worker',label='本機規則'){
  setText('analysisStatus',message);render(task,classify(task),label,label==='本機規則'?undefined:message);
}
function analyze(){if(inFlight){setText('analysisStatus','正在處理請求，請稍候或清除任務。');return}const task=taskText();if(task)local(task)}
function clear(){
  if(inFlight){cancel();invalidateBudget('請求已取消顯示，可能已記帳；請更新帳本');if(!csrf)setText('workerStatus','尚未建立工作階段')}
  $('taskInput').value='';$('consent').checked=false;clearOperation();hideResult();setText('analysisStatus','本機分析不連線、不扣額。');$('taskInput').focus()
}
function parseBudget(b){
  const integer=n=>Number.isSafeInteger(n)&&n>=0;
  if(!b||typeof b!=='object'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)||b.currency!=='TWD'||b.targetCents!==30000||b.capCents!==25000||
    !['spentCents','reservedCents','priorPendingCents','remainingCents','calls'].every(k=>integer(b[k]))||typeof b.blocked!=='boolean'||b.calls>100||
    b.remainingCents!==(b.blocked?0:Math.max(0,b.capCents-b.spentCents-b.reservedCents))||
    (b.blocked?!['PRIOR_MONTH_PENDING','BUDGET_BLOCKED'].includes(b.blockReason):(b.blockReason!==null||b.priorPendingCents!==0||b.spentCents+b.reservedCents>b.capCents))||
    (b.blockReason==='PRIOR_MONTH_PENDING'&&b.priorPendingCents===0))throw Error('INVALID_BUDGET');
  return b;
}
const money=c=>'NT$'+(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function showBudget(input){
  const b=parseBudget(input);
  for(const [id,key] of [['targetAmount','targetCents'],['capAmount','capCents'],['spentAmount','spentCents'],['reservedAmount','reservedCents'],['priorAmount','priorPendingCents'],['remainingAmount','remainingCents']])setText(id,money(b[key]));
  setText('callAmount',String(b.calls)+' / 100');$('budgetMeter').value=Math.min(b.capCents,b.spentCents+b.reservedCents);
  $('budgetPanel').hidden=false;ledgerCurrent=true;blocked=b.blocked;setText('budgetMessage',b.month+'｜模擬帳本・'+(b.blocked?(b.blockReason==='PRIOR_MONTH_PENDING'?'前月未結算，暫停新請求':'帳本異常，暫停新請求'):'已更新'));reflect();
}
function parseMockRoute(r){
  if(!r||!known.has(r.lead)||!Array.isArray(r.support)||r.support.length>7||r.support.some(k=>!known.has(k)||k===r.lead||k==='ceo')||new Set(r.support).size!==r.support.length||
    r.reviewBy!=='ceo'||!Array.isArray(r.ordered)||JSON.stringify(r.ordered)!==JSON.stringify([...r.support,r.lead]))throw Error('INVALID_ROUTE');
  return {lead:r.lead,ordered:[...r.support,r.lead],hits:[]}
}
async function api(path,op,{body,id}={}){
  if(!['/health','/api/session','/api/budget','/api/ai/classify','/api/logout'].includes(path)||!active(op))throw Error('DENIED');
  const h={};if(path==='/api/session')h['X-PAT-Session']='1';
  if(body!==undefined){if(!csrf)throw Error('SESSION_REQUIRED');h['Content-Type']='application/json';h['X-PAT-CSRF']=csrf;if(id)h['X-PAT-Request-Id']=id}
  const timer=setTimeout(()=>op.controller.abort(),20000);
  try{
    const r=await fetch(path,{method:body===undefined?'GET':'POST',headers:h,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:op.controller.signal,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',mode:'same-origin'});
    if(!r.ok)throw Error(r.status===403||r.status===401?'SESSION_REJECTED':r.status===409?'REQUEST_CONFLICT':'HTTP_ERROR');
    if(!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('INVALID_RESPONSE');
    const reader=r.body?.getReader();if(!reader)throw Error('INVALID_RESPONSE');const chunks=[];let n=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>65536){void reader.cancel().catch(()=>{});throw Error('RESPONSE_TOO_LARGE')}chunks.push(value)}}
    finally{reader.releaseLock()}
    const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
    const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!d||d.ok!==true||d.paidApiEnabled!==false)throw Error('UNSAFE_RESPONSE');return d;
  }finally{clearTimeout(timer)}
}
async function readBudget(op){
  const d=await api('/api/budget',op);if(d.mode!==mode)throw Error('MODE_CHANGED');
  if(mode==='disabled'){if(d.budget!==null)throw Error('UNSAFE_RESPONSE');return null}
  return parseBudget(d.budget);
}
async function connect(){
  if(csrf||inFlight)return;const op=begin();if(!op)return;setText('workerStatus','驗證 Access 與安全工作階段…');
  try{
    const health=await api('/health',op);if(!active(op))return;
    if(health.service!=='personal-ai-team-step05c'||!['mock','disabled'].includes(health.mode)||(!loopback&&health.mode!=='disabled'))throw Error('UNSAFE_MODE');
    const s=await api('/api/session',op);if(!active(op))return;
    const now=Date.now();if(!/^[0-9a-f]{64}$/.test(s.csrf)||!Number.isSafeInteger(s.expiresAt)||s.expiresAt<=now||s.expiresAt>now+16*60000)throw Error('INVALID_SESSION');
    csrf=s.csrf;expiresAt=s.expiresAt;mode=health.mode;
    expiryTimer=setTimeout(()=>disconnect('工作階段已逾期，請重新建立。'),Math.max(0,expiresAt-Date.now()));
    const b=await readBudget(op);if(!active(op))return;
    if(b)showBudget(b);else hideBudget();
    setText('workerStatus',mode==='mock'?'已建立安全工作階段・僅本機模擬':'已建立安全工作階段・AI 已停用，本機規則可用');
  }catch{if(active(op))disconnect('安全驗證未完成；保持本機規則，不自動重試。')}
  finally{finish(op)}
}
async function logout(){
  if(!csrf||inFlight)return;const op=begin();if(!op)return;
  try{await api('/api/logout',op,{body:{}});if(active(op)){disconnect('本頁工作階段已撤銷；Cloudflare Access 尚未登出。');clear();}}
  catch{if(active(op)){disconnect('無法確認伺服器已撤銷；本頁已清除，工作階段最晚 15 分鐘到期。');clear();}}
  finally{finish(op)}
}
async function refreshBudget(){
  if(!csrf||mode!=='mock'||inFlight)return;const op=begin();if(!op)return;
  try{const b=await readBudget(op);if(active(op))showBudget(b)}
  catch{if(active(op))disconnect('帳本更新失敗，需重新建立安全工作階段。')}
  finally{finish(op)}
}
async function mockAnalyze(){
  if(!loopback||!csrf||mode!=='mock'||inFlight)return;const task=taskText();if(!task)return;
  const provider=$('provider').value,purpose=$('purpose').value,consent=$('consent').checked;
  $('consent').checked=false;
  if(!ledgerCurrent||!consent||!['professional','personal'].includes(purpose)||!['openai','gemini'].includes(provider)||(provider==='gemini'&&purpose!=='professional')||sensitive.test(task)){
    local(task,'未送出：帳本、同意、用途或資料限制，改用本機規則。','本機規則（安全回退）');return
  }
  const body={task,provider,consent:true,dataClass:'public',purpose},key=JSON.stringify(body);
  if(operation&&operation.key!==key)clearOperation();
  if(!operation){if(blocked){local(task,'帳本已暫停新請求。','本機規則（安全回退）');return}operation={id:crypto.randomUUID(),key}}
  const id=operation.id;hideResult();const op=begin();if(!op)return;
  invalidateBudget('模擬請求處理中');setText('operationStatus','請求編號：'+id+'；相同任務重查沿用此編號。');setText('analysisStatus','正在取得本機模擬結果…');
  try{
    const d=await api('/api/ai/classify',op,{body,id});if(!active(op))return;
    if(d.mode==='mock'){
      if(d.simulated!==true||d.provider!==provider||typeof d.replayed!=='boolean'||!Number.isSafeInteger(d.estimatedCostCents)||d.estimatedCostCents<0)throw Error('INVALID_RESPONSE');
      const route=parseMockRoute(d.result);showBudget(d.budget);setText('analysisStatus',(d.replayed?'已重查同一請求，未重扣；原估扣 ':'模擬完成：本次估扣 ')+money(d.estimatedCostCents)+'，非真實費用。');
      render(task,route,provider==='openai'?'OpenAI 模擬':'Gemini 模擬','本機供應商格式模擬，非真實 AI 分析。');
    }else if(d.mode==='rules'&&Object.hasOwn(reasons,d.reason)){
      if(d.budget!==null&&d.budget!==undefined)showBudget(d.budget);else invalidateBudget('回退時未收到帳本，請更新');
      local(task,reasons[d.reason]+'，改用本機規則。','本機規則（安全回退）');
      if(d.reason==='AI_DISABLED'||d.reason==='LEDGER_UNAVAILABLE')disconnect('模擬不可用，請重新建立工作階段。');
    }else throw Error('INVALID_RESPONSE')
  }catch{
    if(active(op)){disconnect('請求結果不明或安全驗證失敗；不自動重試。');local(task,'可能已記帳。重新建立工作階段後可用同一編號重查，勿改動任務。','本機規則（安全回退）')}
  }finally{finish(op)}
}
$('taskInput').addEventListener('input',()=>{
  $('consent').checked=false;hideResult();clearOperation();
  if(inFlight){cancel();invalidateBudget('任務已修改，請更新帳本確認是否已記帳');if(!csrf)setText('workerStatus','尚未建立工作階段')}
  setText('analysisStatus','本機分析不連線、不扣額。')
});
for(const id of ['provider','purpose'])$(id).addEventListener('change',()=>{if(inFlight){cancel();invalidateBudget('選擇已變更，請更新帳本')}clearOperation();$('consent').checked=false;hideResult()});
$('analyze').onclick=analyze;$('connect').onclick=connect;$('disconnect').onclick=logout;$('refreshBudget').onclick=refreshBudget;$('mockAnalyze').onclick=mockAnalyze;
window.addEventListener('pagehide',()=>{disconnect('頁面已離開；請重新建立工作階段。');$('taskInput').value='';clearOperation();hideResult();$('settings').close();$('fields').replaceChildren()});
refresh();reflect();
`;
