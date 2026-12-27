// Cloudflare Worker foundation: deliberately has NO outbound provider requests.
import { classify } from './router.js';

const VERSION = '0.1.0';
const MAX_BYTES = 16_384;
const MAX_TASK_CHARS = 2_000;

function originAllowed(request, env) {
  const origin = request.headers.get('Origin');
  return origin === null || Boolean(env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN);
}

function headers(request, env) {
  const h = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin'
  });
  const origin = request.headers.get('Origin');
  if (origin && origin === env.ALLOWED_ORIGIN) h.set('Access-Control-Allow-Origin', origin);
  return h;
}

function json(request, env, status, body, extra = {}) {
  const h = headers(request, env);
  h.set('Content-Type', 'application/json; charset=utf-8');
  for (const [key,value] of Object.entries(extra)) h.set(key,value);
  return new Response(JSON.stringify(body), {status, headers:h});
}

function error(request, env, status, code, message, extra) {
  return json(request, env, status, {ok:false,error:{code,message}}, extra);
}

// Separate, user-entered high-entropy access token (NOT an AI provider key).
// Verify using Web Crypto rather than ordinary string comparison.
async function validToken(request, secret) {
  const authorization = request.headers.get('Authorization') || '';
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(authorization);
  if (!match) return false;
  const encode = value => new TextEncoder().encode(value);
  const algorithm = {name:'HMAC',hash:'SHA-256'};
  const expected = await crypto.subtle.importKey('raw',encode(secret),algorithm,false,['verify']);
  const presented = await crypto.subtle.importKey('raw',encode(match[1]),algorithm,false,['sign']);
  const challenge = encode('personal-ai-team:foundation:auth:v1');
  const signature = await crypto.subtle.sign('HMAC',presented,challenge);
  return crypto.subtle.verify('HMAC',expected,signature,challenge);
}

async function readTask(request) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return {error:[415,'UNSUPPORTED_MEDIA_TYPE','請傳送 application/json。']};
  const declared = request.headers.get('Content-Length');
  if (declared && Number(declared) > MAX_BYTES) return {error:[413,'BODY_TOO_LARGE','請求內容過大。']};
  if (!request.body) return {error:[400,'INVALID_JSON','缺少 JSON 內容。']};
  // Bound actual bytes even when Content-Length is missing or inaccurate.
  const reader = request.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel().catch(()=>{});
        return {error:[413,'BODY_TOO_LARGE','請求內容過大。']};
      }
      chunks.push(value);
    }
  } catch {
    return {error:[400,'INVALID_JSON','無法讀取請求內容。']};
  } finally {
    reader.releaseLock();
  }
  const raw = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { raw.set(chunk,offset); offset += chunk.byteLength; }
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)); }
  catch { return {error:[400,'INVALID_JSON','JSON 格式不正確。']}; }
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).length !== 1 || typeof data.task !== 'string') {
    return {error:[400,'INVALID_TASK','請只提供 task 文字欄位。']};
  }
  const task = data.task.trim();
  if (!task || [...task].length > MAX_TASK_CHARS) {
    return {error:[400,'INVALID_TASK','任務需為 1 至 2,000 個字元。']};
  }
  return {task};
}

async function handle(request, env) {
  if (!originAllowed(request,env)) {
    return error(request,env,403,'ORIGIN_NOT_ALLOWED','來源未獲允許。');
  }
  const {pathname} = new URL(request.url);
  if (pathname !== '/health' && pathname !== '/api/classify') {
    return error(request,env,404,'NOT_FOUND','找不到 API 路徑。');
  }
  const method = pathname === '/health' ? 'GET' : 'POST';
  if (request.method === 'OPTIONS') {
    const h = headers(request,env);
    if (!request.headers.get('Origin') || request.headers.get('Access-Control-Request-Method') !== method) {
      return error(request,env,400,'INVALID_PREFLIGHT','預檢請求不正確。');
    }
    const requested = (request.headers.get('Access-Control-Request-Headers') || '').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
    if (requested.some(x=>!['content-type','authorization'].includes(x))) {
      return error(request,env,400,'INVALID_PREFLIGHT','預檢標頭不獲允許。');
    }
    h.set('Access-Control-Allow-Methods', method + ', OPTIONS');
    h.set('Access-Control-Allow-Headers','Content-Type, Authorization');
    return new Response(null,{status:204,headers:h});
  }
  if (request.method !== method) {
    return error(request,env,405,'METHOD_NOT_ALLOWED','不支援此請求方式。',{Allow:method+', OPTIONS'});
  }
  if (pathname === '/health') {
    return json(request,env,200,{ok:true,service:'personal-ai-team-api',version:VERSION,mode:'rules',paidApiEnabled:false});
  }
  const secret = env.API_ACCESS_TOKEN;
  // Fail closed until an owner explicitly configures a random, independent secret.
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(secret)) {
    return error(request,env,503,'ACCESS_NOT_CONFIGURED','API 存取尚未設定。');
  }
  if (!(await validToken(request,secret))) {
    return error(request,env,401,'UNAUTHORIZED','存取驗證失敗。',{'WWW-Authenticate':'Bearer'});
  }
  const parsed = await readTask(request);
  if (parsed.error) return error(request,env,...parsed.error);
  return json(request,env,200,{
    ok:true,
    mode:'rules',
    paidApiEnabled:false,
    result:classify(parsed.task)
  });
}

export default {
  async fetch(request, env = {}) {
    try { return await handle(request,env); }
    catch {
      // No raw input, secrets or stack traces in logs or responses.
      return error(request,env,500,'INTERNAL_ERROR','服務暫時無法處理。');
    }
  }
};
