// Isolated STEP05B mock-only ledger. New namespace; never read/clear prior ledger.
// Amount is integer TWD cents. No raw task, email, credential, provider prose or response stored.
import {taipeiPeriod,estimateCents,reservationCents,MONTH_LIMIT_CENTS,TOTAL_TARGET_CENTS} from './budget.js';
import {MODELS} from './providers.js';
import {requestIdOK} from './security05b.js';
export const PILOT_DAY=5,PILOT_MONTH=100;
const empty=()=>({spent:0,reserved:0,calls:0});
const monthOK=x=>typeof x==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x);
const hashOK=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const moneyOK=x=>Number.isSafeInteger(x)&&x>=0;
const validRow=r=>r&&['spent','reserved','calls'].every(k=>moneyOK(r[k]));
const known=new Set(['ceo','admin','study','finance','life','health','research','weather']);
function cleanRoute(route){
  if(!route||!known.has(route.lead)||!Array.isArray(route.support)||route.support.length>7||
     route.support.some(x=>!known.has(x)||x==='ceo'||x===route.lead)||new Set(route.support).size!==route.support.length)return null;
  return {lead:route.lead,support:[...route.support]}; // no provider reason
}
function requireId(id){if(!requestIdOK(id))throw Error('INVALID_REQUEST_ID');}
export class SecureLedger05B {
  constructor(storage,clock=()=>new Date()){this.storage=storage;this.clock=clock;}
  async current(tx){
    const period=taipeiPeriod(this.clock()),row=await tx.get('month:'+period.month)||empty(),total=await tx.get('pending-total')||0;
    if(!validRow(row)||!moneyOK(total)||total<row.reserved)throw Error('INCONSISTENT_LEDGER');
    const prior=total-row.reserved,global=Boolean(await tx.get('global-block'));
    return {...period,row,total,prior,global};
  }
  view(s){
    const blocked=s.global||s.prior>0;
    return {month:s.month,currency:'TWD',targetCents:TOTAL_TARGET_CENTS,capCents:MONTH_LIMIT_CENTS,spentCents:s.row.spent,reservedCents:s.row.reserved,
      priorPendingCents:s.prior,remainingCents:blocked?0:Math.max(0,MONTH_LIMIT_CENTS-s.row.spent-s.row.reserved),
      calls:s.row.calls,blocked,blockReason:s.global?'BUDGET_BLOCKED':s.prior>0?'PRIOR_MONTH_PENDING':null};
  }
  async claim({id,owner,fingerprint,provider}){
    requireId(id);if(!hashOK(owner)||!hashOK(fingerprint)||!Object.hasOwn(MODELS,provider))throw Error('INVALID_CLAIM');
    const amount=reservationCents(provider),key='request:'+id;
    return this.storage.transaction(async tx=>{
      const s=await this.current(tx),existing=await tx.get(key);
      if(existing){
        if(existing.owner!==owner||existing.fingerprint!==fingerprint||existing.provider!==provider)
          return {ok:false,reason:'REQUEST_CONFLICT'};
        if(existing.state==='settled')return {ok:false,reason:'REQUEST_REPLAY',replayed:true,chargeCents:existing.charge,route:existing.route,budget:this.view(s)};
        return {ok:false,reason:existing.state==='unknown'?'REQUEST_UNKNOWN':'REQUEST_PENDING',budget:this.view(s)};
      }
      if(s.global||s.prior>0)return {ok:false,reason:s.global?'BUDGET_BLOCKED':'PRIOR_MONTH_PENDING',budget:this.view(s)};
      const daily=await tx.get('day:'+s.day)||0;
      if(!moneyOK(daily))throw Error('INCONSISTENT_LEDGER');
      if(s.row.calls>=PILOT_MONTH||daily>=PILOT_DAY)return {ok:false,reason:'REQUEST_LIMIT',budget:this.view(s)};
      if(s.row.spent+s.row.reserved+amount>MONTH_LIMIT_CENTS)return {ok:false,reason:'BUDGET_LIMIT',budget:this.view(s)};
      s.row.reserved+=amount;s.row.calls++;s.total+=amount;
      await tx.put('month:'+s.month,s.row);await tx.put('day:'+s.day,daily+1);await tx.put('pending-total',s.total);
      await tx.put(key,{owner,fingerprint,provider,month:s.month,amount,state:'pending'});
      return {ok:true,id,amountCents:amount,budget:this.view(s)};
    });
  }
  async unknown(id){
    requireId(id);
    return this.storage.transaction(async tx=>{
      const key='request:'+id,item=await tx.get(key);
      if(!item)return {ok:false,reason:'UNKNOWN_RESERVATION'};
      if(item.state!=='settled')await tx.put(key,{...item,state:'unknown'});
      return {ok:true,budget:this.view(await this.current(tx))};
    });
  }
  // Reconciliation is internal and mock-only. Manual evidence and billing period are required;
  // the candidate has no public endpoint, no live credentials, and no automated refund.
  async settle(id,usage,route,{reconcile=false,billingMonth,evidence}={}){
    requireId(id);
    return this.storage.transaction(async tx=>{
      const key='request:'+id,item=await tx.get(key),s=await this.current(tx);
      if(!item)return {ok:false,reason:'UNKNOWN_RESERVATION'};
      if(item.state==='settled')return {ok:true,duplicate:true,chargeCents:item.charge,route:item.route,budget:this.view(s)};
      if(reconcile){
        if(evidence!=='SIMULATED_RECONCILIATION_ONLY'||!monthOK(billingMonth)||![item.month,s.month].includes(billingMonth))
          return {ok:false,reason:'RECONCILIATION_EVIDENCE_REQUIRED',budget:this.view(s)};
      }else if(item.month!==s.month||item.state==='unknown'){
        await tx.put(key,{...item,state:'unknown'});
        return {ok:false,reason:item.month!==s.month?'PRIOR_MONTH_PENDING':'RECONCILIATION_REQUIRED',budget:this.view(s)};
      }
      let charge;
      try{charge=estimateCents(item.provider,usage?.input,usage?.output);}
      catch{await tx.put(key,{...item,state:'unknown'});return {ok:false,reason:'UNKNOWN_USAGE',budget:this.view(s)};}
      const m=MODELS[item.provider];
      let anomaly=charge>item.amount||usage.input>m.inputLimit||usage.output>m.outputLimit;
      const source=await tx.get('month:'+item.month);
      if(!validRow(source)||source.reserved<item.amount||s.total<item.amount)throw Error('INCONSISTENT_LEDGER');
      source.reserved-=item.amount;s.total-=item.amount;
      const targetMonth=reconcile?billingMonth:item.month;
      const target=targetMonth===item.month?source:(await tx.get('month:'+targetMonth)||empty());
      if(!validRow(target))throw Error('INCONSISTENT_LEDGER');
      target.spent+=charge;
      if(target.spent+target.reserved>MONTH_LIMIT_CENTS)anomaly=true;
      const safeRoute=anomaly?null:cleanRoute(route);
      await tx.put('month:'+item.month,source);
      if(targetMonth!==item.month)await tx.put('month:'+targetMonth,target);
      await tx.put('pending-total',s.total);
      if(anomaly)await tx.put('global-block',true);
      await tx.put(key,{...item,state:'settled',billingMonth:targetMonth,charge,route:safeRoute});
      return {ok:true,anomaly,chargeCents:charge,route:safeRoute,budget:this.view(await this.current(tx))};
    });
  }
  async status(){return this.storage.transaction(async tx=>this.view(await this.current(tx)));}
}
export class BudgetLedger05B {
  constructor(state){this.ledger=new SecureLedger05B(state.storage);}
  async fetch(request){
    try{
      if(request.method!=='POST')return Response.json({ok:false},{status:405});
      const path=new URL(request.url).pathname;
      if(path==='/status')return Response.json(await this.ledger.status());
      const d=await request.json();
      if(path==='/claim')return Response.json(await this.ledger.claim(d));
      if(path==='/unknown')return Response.json(await this.ledger.unknown(d.id));
      if(path==='/settle')return Response.json(await this.ledger.settle(d.id,d.usage,d.route));
      // Deliberately no reconciliation RPC/public route: offline harness can exercise method directly.
      return Response.json({ok:false},{status:404});
    }catch{return Response.json({ok:false,reason:'LEDGER_ERROR'},{status:503});}
  }
}
export function connectBudget05B(ns){
  if(!ns)throw Error('LEDGER_UNAVAILABLE');
  const stub=ns.get(ns.idFromName('pat05b-mock-only'));
  async function invoke(path,body={}){
    const r=await stub.fetch('https://budget.internal/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw Error('LEDGER_UNAVAILABLE');return r.json();
  }
  return {claim:d=>invoke('claim',d),unknown:id=>invoke('unknown',{id}),settle:(id,usage,route)=>invoke('settle',{id,usage,route}),status:()=>invoke('status')};
}
