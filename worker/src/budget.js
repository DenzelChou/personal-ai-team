// Persistent shared monthly reservation ledger; all mutations are atomic.
// Currency unit: integer TWD cents (1 TWD = 100 cents). No task text / secrets stored.
import {getModel} from './providers.js';
export const MONTH_LIMIT_CENTS=25_000;
export const TOTAL_TARGET_CENTS=30_000;
export const FX_ASSUMPTION=40; // planning buffer, not a live exchange rate
export const DAILY_LIMIT=30;
export const MONTH_CALL_LIMIT=600;

export function taipeiPeriod(now=new Date()) {
  const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const v=Object.fromEntries(p.map(x=>[x.type,x.value]));
  return {month:v.year+'-'+v.month,day:v.year+'-'+v.month+'-'+v.day};
}
const count=x=>Number.isSafeInteger(x)&&x>=0;
export function estimateCents(provider,input,output){
  const m=getModel(provider);
  if(!count(input)||!count(output)||input>10_000_000||output>10_000_000) throw new Error('INVALID_USAGE');
  // cents USD / million * tokens * TWD/USD = cents TWD; round up.
  const n=(BigInt(input)*BigInt(m.inputRate)+BigInt(output)*BigInt(m.outputRate))*BigInt(FX_ASSUMPTION);
  return Number((n+999999n)/1000000n);
}
export function reservationCents(provider){
  const m=getModel(provider);
  // Reserve the provider's complete documented maximum input AND output,
  // rather than assuming text length or the requested cap equals billing.
  return estimateCents(provider,m.inputLimit,m.outputLimit);
}
const empty=()=>({spent:0,reserved:0,calls:0,blocked:false});
function view(month,row){
  return {month, currency:'TWD', targetCents:TOTAL_TARGET_CENTS, capCents:MONTH_LIMIT_CENTS,
    spentCents:row.spent,reservedCents:row.reserved,remainingCents:Math.max(0,MONTH_LIMIT_CENTS-row.spent-row.reserved),calls:row.calls,blocked:row.blocked};
}
function assertId(id){if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))throw new Error('INVALID_ID');}
export class Ledger {
  constructor(storage, clock=()=>new Date()){this.storage=storage;this.clock=clock;}
  async reserve(provider,id){
    assertId(id);
    const amount=reservationCents(provider);
    const {month,day}=taipeiPeriod(this.clock()), monthKey='month:'+month,dayKey='day:'+day,key='reservation:'+id;
    return this.storage.transaction(async tx=>{
      const row=await tx.get(monthKey)||empty(), daily=await tx.get(dayKey)||0;
      // A previous anomalous provider charge requires explicit review (not monthly auto-reset).
      if(await tx.get('global-block')||row.blocked) return {ok:false,reason:'BUDGET_BLOCKED',budget:view(month,{...row,blocked:true})};
      if(await tx.get(key)) return {ok:false,reason:'DUPLICATE_REQUEST',budget:view(month,row)};
      if(row.calls>=MONTH_CALL_LIMIT||daily>=DAILY_LIMIT) return {ok:false,reason:'REQUEST_LIMIT',budget:view(month,row)};
      if(row.spent+row.reserved+amount>MONTH_LIMIT_CENTS) return {ok:false,reason:'BUDGET_LIMIT',budget:view(month,row)};
      row.reserved+=amount;row.calls++;
      await tx.put(monthKey,row);await tx.put(dayKey,daily+1);
      await tx.put(key,{provider,month,amount,state:'reserved'});
      return {ok:true,id,amountCents:amount,budget:view(month,row)};
    });
  }
  async settle(id,usage){
    assertId(id);
    return this.storage.transaction(async tx=>{
      const key='reservation:'+id, item=await tx.get(key);
      if(!item) return {ok:false,reason:'UNKNOWN_RESERVATION'};
      const monthKey='month:'+item.month,row=await tx.get(monthKey);
      if(!row) throw new Error('LEDGER_INCONSISTENT');
      if(item.state==='settled') return {ok:true,duplicate:true,budget:view(item.month,row)};
      // Uncertain charge: leave the full reservation in place, never auto-refund.
      let charge;
      try {charge=estimateCents(item.provider,usage?.input,usage?.output);} catch {return {ok:false,reason:'UNKNOWN_USAGE',budget:view(item.month,row)};}
      const model=getModel(item.provider), anomaly=charge>item.amount||usage.input>model.inputLimit||usage.output>model.outputLimit;
      row.reserved-=item.amount;row.spent+=charge;
      if(anomaly){row.blocked=true;await tx.put('global-block',true);}
      await tx.put(monthKey,row);await tx.put(key,{...item,state:'settled',charge});
      return {ok:true,anomaly,chargeCents:charge,budget:view(item.month,row)};
    });
  }
  async status(){
    const {month}=taipeiPeriod(this.clock());
    return this.storage.transaction(async tx=>{
      const row=await tx.get('month:'+month)||empty();
      return view(month,{...row,blocked:row.blocked||Boolean(await tx.get('global-block'))});
    });
  }
}
// Internal Durable Object routes only, inaccessible through the public Worker.
export class BudgetLedger {
  constructor(state){this.ledger=new Ledger(state.storage);}
  async fetch(request){
    try{
      const path=new URL(request.url).pathname;
      if(request.method!=='POST') return Response.json({ok:false},{status:405});
      if(path==='/status') return Response.json(await this.ledger.status());
      const data=await request.json();
      if(path==='/reserve')return Response.json(await this.ledger.reserve(data.provider,data.id));
      if(path==='/settle')return Response.json(await this.ledger.settle(data.id,data.usage));
      return Response.json({ok:false},{status:404});
    }catch{return Response.json({ok:false,reason:'LEDGER_ERROR'},{status:503});}
  }
}
export function connectLedger(namespace,mode){
  if(!namespace)throw new Error('LEDGER_UNAVAILABLE');
  // One object across both providers, separate namespaces-by-name across mock/live.
  const stub=namespace.get(namespace.idFromName('personal-ai-team-budget-v1-'+mode));
  const invoke=async(path,body)=>{
    const r=await stub.fetch('https://ledger.internal/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw new Error('LEDGER_UNAVAILABLE');
    const data=await r.json();
    if(!data||typeof data!=='object')throw new Error('LEDGER_UNAVAILABLE');
    return data;
  };
  return {reserve:(provider,id)=>invoke('reserve',{provider,id}),settle:(id,usage)=>invoke('settle',{id,usage}),status:()=>invoke('status',{})};
}
