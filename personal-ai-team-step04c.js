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
function getLinks(){try{const obj=JSON.parse(localStorage.getItem(storeKey)||'{}');return obj&&typeof obj==='object'&&!Array.isArray(obj)?obj:{}}catch(e){return {}}}
function valid(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(u.hostname==='chatgpt.com'||u.hostname.endsWith('.chatgpt.com'))}catch(e){return false}}
function settings(){const links=getLinks();$('fields').replaceChildren();items.forEach(([k,n])=>{const l=document.createElement('label');l.textContent=n;l.htmlFor='url-'+k;const i=document.createElement('input');i.id='url-'+k;i.type='url';i.placeholder='https://chatgpt.com/...';i.value=links[k]||'';$('fields').append(l,i)});$('settings').showModal()}
function refresh(){const links=getLinks();$('departments').replaceChildren();items.forEach(([k,n,ico])=>{const d=document.createElement('div');d.className='dept';const t=document.createElement('strong');t.textContent=ico+' '+n;const b=document.createElement('button');b.className='alt';b.textContent='開啟聊天室 ↗';b.onclick=()=>openDept(k);d.append(t,b);$('departments').append(d)})}
function openDept(k){const url=getLinks()[k];if(valid(url)){window.open(url,'_blank','noopener')}else{settings()}}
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
const id='PAT-'+date.replaceAll('-','')+'-'+String(d.getHours()).padStart(2,'0')+String(d.getMinutes()).padStart(2,'0')+String(d.getSeconds()).padStart(2,'0');
const lines=['PERSONAL AI TEAM｜派工單 2.0','任務編號：'+id,'任務日期：'+date,'分流來源：'+modeLabel,'主責部門：'+name(c.lead),'協辦部門：'+(order.filter(k=>k!==c.lead).map(name).join('、')||'無'),'','任務目的／使用者需求：',task,'','建議執行順序：',...order.map((k,i)=>`${i+1}. ${name(k)}：${rules.find(r=>r.key===k)?.output||'確認需求及分工'}。`),'','交付格式：','1. 結論與可直接使用的成果。','2. 資料來源、假設與風險；不確定事項明確標示。','3. 待確認事項及下一步。','4. 協辦先回傳成果給使用者，再由主責整合；最後交 CEO 審核。','派工來源：00｜CEO 總管中心'];
$('dispatch').value=lines.join('\n');$('status').textContent='';$('result').hidden=false;$('result').scrollIntoView({behavior:'smooth',block:'nearest'});
}
$('clear').onclick=clear;$('newTask').onclick=clear;$('settingsBtn').onclick=settings;$('cancel').onclick=()=>$('settings').close();
$('save').onclick=()=>{const links=getLinks();for(const [k,n] of items){const v=$('url-'+k).value.trim();if(v&&!valid(v)){alert(n+'：請輸入有效的 ChatGPT HTTPS 網址。');return}if(v)links[k]=v;else delete links[k]}try{localStorage.setItem(storeKey,JSON.stringify(links));$('settings').close();refresh();alert('連結已儲存。')}catch(e){alert('無法儲存，請確認瀏覽器允許本機儲存。')}};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('dispatch').value);$('status').textContent='派工單已複製。'}catch(e){$('dispatch').focus();$('dispatch').select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}$('status').textContent=ok?'派工單已複製。':'請長按派工單文字並選擇複製。'}};

// Tested only with a loopback workerd mock. Production or arbitrary URLs are deliberately impossible.
const FRONTEND_ORIGIN='http://127.0.0.1:8788';
const WORKER_ORIGIN='http://127.0.0.1:8787';
const loopback=location.origin===FRONTEND_ORIGIN;
const known=new Set(items.map(x=>x[0]));
const sensitive=/(?:病歷|身分證|身份證|密碼|api[\s_-]*key|機密|個資|帳號|信用卡|薪資|貸款|信貸|保單|病症|處方|軍職|電話|住址|[A-Z][12]\d{8}|\b09\d{8}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i;
const tokenFormat=/^[A-Za-z0-9_-]{32,128}$/;
const reasons={
  AI_DISABLED:'Worker 未開啟模擬功能',
  CONSENT_OR_PRIVACY_RESTRICTION:'資料或用途限制',
  LEDGER_UNAVAILABLE:'帳本不可用',
  BUDGET_LIMIT:'模擬額度不足',
  REQUEST_LIMIT:'模擬次數已達上限',
  BUDGET_BLOCKED:'帳本異常，已阻擋',
  MOCK_PROVIDER_UNAVAILABLE:'模擬供應商暫時不可用',
  MOCK_RESULT_UNAVAILABLE:'模擬回覆不可用'
};
let ownerToken='',connected=false,inFlight=null,epoch=0,ledgerCurrent=false;
function setText(id,text){$(id).textContent=text;}
function reflect(){
  $('connect').disabled=!loopback||Boolean(inFlight)||connected;
  $('ownerToken').disabled=!loopback||Boolean(inFlight)||connected;
  $('disconnect').disabled=!connected&&!inFlight;
  $('mockControls').hidden=!connected;
  $('mockAnalyze').disabled=!connected||Boolean(inFlight);
  $('refreshBudget').disabled=!connected||Boolean(inFlight);
}
function begin(){
  if(inFlight) return null;
  const op={id:++epoch,controller:new AbortController()};
  inFlight=op;reflect();return op;
}
function active(op){return inFlight===op&&epoch===op.id;}
function finish(op){if(active(op)){inFlight=null;reflect();}}
function cancel(){
  if(inFlight)inFlight.controller.abort();
  inFlight=null;epoch++;reflect();
}
function invalidateBudget(message){ledgerCurrent=false;if(!$('budgetPanel').hidden)setText('budgetMessage',message+'（先前數字非即時）');}
function hideBudget(){
  ledgerCurrent=false;$('budgetPanel').hidden=true;
  for(const id of ['targetAmount','capAmount','spentAmount','reservedAmount','remainingAmount','callAmount'])setText(id,'—');
  $('budgetMeter').value=0;setText('budgetMessage','');
}
function disconnect(message='已中斷連線，權杖已從本頁記憶移除。'){
  cancel();ownerToken='';connected=false;$('ownerToken').value='';$('consent').checked=false;hideBudget();
  setText('workerStatus',message);reflect();
}
function taskText(){
  const t=$('taskInput').value.trim();
  if(!t){setText('analysisStatus','請先輸入任務內容。');$('taskInput').focus();return null;}
  if([...t].length>2000){setText('analysisStatus','任務請控制在 2,000 字內。');return null;}
  return t;
}
function hideResult(){current=null;$('result').hidden=true;$('dispatch').value='';$('status').textContent='';}
function local(task,message='本機規則分析・未呼叫 Worker',label='本機規則'){
  setText('analysisStatus',message);
  render(task,classify(task),label,label==='本機規則'?undefined:message);
}
function analyze(){
  if(inFlight){setText('analysisStatus','正在處理模擬請求，請稍候或先中斷。');return;}
  const task=taskText();if(task)local(task);
}
function clear(){
  if(inFlight){cancel();invalidateBudget('請求已取消顯示，請更新帳本確認是否已記帳');if(!connected)setText('workerStatus','未連線・本機規則模式');}
  $('taskInput').value='';$('consent').checked=false;hideResult();setText('analysisStatus','本機分析不連線、不扣額。');$('taskInput').focus();
}
function parseBudget(b){
  const validInteger=n=>Number.isSafeInteger(n)&&n>=0;
  if(!b||typeof b!=='object'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)||b.currency!=='TWD'||b.targetCents!==30000||b.capCents!==25000||
    !['spentCents','reservedCents','remainingCents','calls'].every(k=>validInteger(b[k]))||typeof b.blocked!=='boolean'||
    b.calls>600||b.remainingCents!==Math.max(0,b.capCents-b.spentCents-b.reservedCents)||
    (!b.blocked&&b.spentCents+b.reservedCents>b.capCents))throw new Error('INVALID_BUDGET');
  return b;
}
const money=cents=>'NT$'+(cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function showBudget(input){
  const b=parseBudget(input);
  for(const [id,key] of [['targetAmount','targetCents'],['capAmount','capCents'],['spentAmount','spentCents'],['reservedAmount','reservedCents'],['remainingAmount','remainingCents']])setText(id,money(b[key]));
  setText('callAmount',String(b.calls));$('budgetMeter').value=Math.min(b.capCents,b.spentCents+b.reservedCents);
  $('budgetPanel').hidden=false;ledgerCurrent=true;setText('budgetMessage',b.month+'｜模擬帳本'+(b.blocked?'・已熔斷，禁止新呼叫':'・已更新'));
}
function parseMockRoute(r){
  if(!r||!known.has(r.lead)||!Array.isArray(r.support)||r.support.length>7||
    r.support.some(k=>!known.has(k)||k===r.lead)||new Set(r.support).size!==r.support.length||
    r.reviewBy!=='ceo'||!Array.isArray(r.ordered)||JSON.stringify(r.ordered)!==JSON.stringify([...r.support,r.lead]))
    throw new Error('INVALID_ROUTE');
  return {lead:r.lead,ordered:[...r.support,r.lead],hits:[]};
}
async function api(path,token,op,body){
  if(!loopback||!['/api/budget','/api/ai/classify'].includes(path)||!tokenFormat.test(token)||!active(op))throw new Error('DENIED');
  const headers={Authorization:'Bearer '+token};
  if(body!==undefined)headers['Content-Type']='application/json';
  const timeout=setTimeout(()=>op.controller.abort(),8000);
  try{
    const r=await fetch(WORKER_ORIGIN+path,{method:body===undefined?'GET':'POST',headers,
      ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:op.controller.signal,
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',mode:'cors'});
    if(!r.ok)throw new Error(r.status===401?'UNAUTHORIZED':'HTTP_ERROR');
    if(!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))throw new Error('INVALID_RESPONSE');
    const reader=r.body?.getReader();if(!reader)throw new Error('INVALID_RESPONSE');
    const pieces=[];let length=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;
      if(length>65536){await reader.cancel().catch(()=>{});throw new Error('INVALID_RESPONSE');}pieces.push(value);}}
    finally{reader.releaseLock();}
    const bytes=new Uint8Array(length);let offset=0;for(const p of pieces){bytes.set(p,offset);offset+=p.length;}
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!data||data.ok!==true||data.paidApiEnabled!==false)throw new Error('UNSAFE_RESPONSE');
    return data;
  }finally{clearTimeout(timeout);}
}
async function readBudget(token,op){
  const response=await api('/api/budget',token,op);
  if(response.mode!=='mock')throw new Error('NOT_MOCK');
  return parseBudget(response.budget);
}
async function connect(){
  if(!loopback||connected||inFlight)return;
  const token=$('ownerToken').value.trim();$('ownerToken').value='';
  if(!tokenFormat.test(token)){setText('workerStatus','請輸入有效格式的本機測試權杖。');return;}
  const op=begin();if(!op)return;
  setText('workerStatus','正在驗證本機模擬帳本…');
  try{
    const budget=await readBudget(token,op);if(!active(op))return;
    ownerToken=token;connected=true;showBudget(budget);setText('workerStatus','已連線・僅限本機模擬，無付費 API');
  }catch(e){
    if(active(op))disconnect(e.message==='UNAUTHORIZED'?'權杖驗證失敗，請重新輸入。':'無法確認模擬 Worker，已保持離線。');
  }finally{finish(op);}
}
async function refreshBudget(){
  if(!connected||inFlight)return;const op=begin();if(!op)return;
  try{const b=await readBudget(ownerToken,op);if(active(op))showBudget(b);}
  catch{if(active(op))disconnect('帳本無法更新，已保持離線。請重新連線。');}
  finally{finish(op);}
}
async function mockAnalyze(){
  if(!connected||inFlight)return;
  const task=taskText();if(!task)return;
  if(!ledgerCurrent){$('consent').checked=false;local(task,'帳本尚未更新，請先更新模擬帳本，已改用本機規則。','本機規則（安全回退）');return;}
  const provider=$('provider').value,purpose=$('purpose').value,consent=$('consent').checked;
  $('consent').checked=false;
  // This heuristic is not DLP. Even opted-in requests must be synthetic/public; local rejection sends nothing.
  if(!consent||!['professional','personal'].includes(purpose)||!['openai','gemini'].includes(provider)||
    (provider==='gemini'&&purpose!=='professional')||sensitive.test(task)){
    local(task,'未送出：未同意、用途不符或可能含敏感資訊，改用本機規則。','本機規則（安全回退）');return;
  }
  hideResult();
  const op=begin();if(!op)return;
  invalidateBudget('模擬請求處理中');
  setText('analysisStatus','正在取得本機模擬結果…');
  try{
    const data=await api('/api/ai/classify',ownerToken,op,{task,provider,consent:true,dataClass:'public',purpose});
    if(!active(op))return;
    if(data.mode==='mock'){
      if(data.simulated!==true||data.provider!==provider||!Number.isSafeInteger(data.estimatedCostCents)||data.estimatedCostCents<0)throw new Error('INVALID_RESPONSE');
      const route=parseMockRoute(data.result);showBudget(data.budget);
      setText('analysisStatus','模擬完成：本次估扣 '+money(data.estimatedCostCents)+'；不是實際費用。');
      render(task,route,provider==='openai'?'OpenAI 模擬':'Gemini 模擬','模擬回覆：使用本機規則產生供應商格式，並非真實 AI 分析。');
    }else if(data.mode==='rules'&&Object.hasOwn(reasons,data.reason)){
      if(data.budget!==null&&data.budget!==undefined)showBudget(data.budget);
      else invalidateBudget('回退時未收到帳本，請更新');
      local(task,reasons[data.reason]+'，已改用本機規則。','本機規則（安全回退）');
      if(data.reason==='AI_DISABLED'||data.reason==='LEDGER_UNAVAILABLE')disconnect('Worker 模擬不可用，已中斷連線。');
    }else throw new Error('INVALID_RESPONSE');
  }catch{
    if(active(op)){
      disconnect('模擬請求失敗或回覆不安全，已中斷連線；不自動重試。');
      local(task,'模擬請求未取得可信結果，改用本機規則。已送出請求可能已記帳，重新連線後確認。','本機規則（安全回退）');
    }
  }finally{finish(op);}
}
$('taskInput').addEventListener('input',()=>{
  $('consent').checked=false;hideResult();
  if(inFlight){cancel();invalidateBudget('任務已修改，請更新帳本確認是否已記帳');if(!connected)setText('workerStatus','未連線・本機規則模式');}
  setText('analysisStatus','本機分析不連線、不扣額。');
});
for(const id of ['provider','purpose'])$(id).addEventListener('change',()=>{$('consent').checked=false;});
$('analyze').onclick=analyze;$('connect').onclick=connect;$('disconnect').onclick=()=>disconnect();
$('refreshBudget').onclick=refreshBudget;$('mockAnalyze').onclick=mockAnalyze;
window.addEventListener('pagehide',()=>disconnect());
if(!loopback){$('connectControls').hidden=true;setText('workerStatus','非指定本機測試環境；模擬連線已鎖定，僅可使用本機規則。');}
refresh();reflect();
