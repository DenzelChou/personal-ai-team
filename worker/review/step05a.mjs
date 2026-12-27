// Offline review calculator only. Not imported by Worker, does not send requests,
// modify settings, buy credits, create keys, authorize deployment or enable live AI.
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {MODELS} from '../src/providers.js';
import {estimateCents,reservationCents,MONTH_LIMIT_CENTS,TOTAL_TARGET_CENTS,FX_ASSUMPTION,DAILY_LIMIT,MONTH_CALL_LIMIT} from '../src/budget.js';

export const reviewedOn='2026-12-28';
export const prices=Object.freeze({
  openai:Object.freeze({model:'gpt-6-luna',input:10,output:50,maxInputRate:25,maxOutputRate:75,source:'https://developers.openai.com/api/docs/models/gpt-6-luna'}),
  gemini:Object.freeze({model:'gemini-3.5-flash-lite',input:30,output:250,maxInputRate:30,maxOutputRate:250,source:'https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite'})
}); // USD cents per 1M tokens, public standard rates; no tools, caching discount or free allowance assumed.
export const plan=Object.freeze({
  budgetCents:30000,internalCapCents:25000,fxTwdPerUsd:40,feeBufferBps:1000,
  openaiUsdCents:400,geminiFutureUsdCents:100,minOpenaiPrepayUsdCents:500,
  typicalGeminiPrepayUsdCents:500,cloudflarePaidMonthlyUsdCents:500,
  pilotDaily:5,pilotMonthly:100
}); // Proposed limits only, no settings applied. Gemini remains disabled.
const whole=(x,max=10_000_000)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const ceilDiv=(a,b)=>(a+b-1n)/b;
function providerPrice(provider){
  if(!Object.hasOwn(prices,provider))throw Error('UNKNOWN_PROVIDER');
  return prices[provider];
}
export function modelCost(provider,input,output,calls){
  const p=providerPrice(provider);
  if(!whole(input)||!whole(output)||!whole(calls,MONTH_CALL_LIMIT))throw Error('INVALID_SCENARIO');
  // Short-context standard rate applies only to the example. Never extrapolate OpenAI short pricing into long context.
  if(provider==='openai'&&input>272000)throw Error('LONG_CONTEXT_STANDARD_RATE_NOT_APPLICABLE');
  if(input>MODELS[provider].inputLimit||output>MODELS[provider].outputLimit)throw Error('INVALID_SCENARIO');
  const standardPerCallCents=Number(ceilDiv((BigInt(input)*BigInt(p.input)+BigInt(output)*BigInt(p.output))*BigInt(plan.fxTwdPerUsd),1_000_000n));
  const conservativePerCallCents=estimateCents(provider,input,output);
  return {provider,input,output,calls,standardPerCallCents,conservativePerCallCents,
    standardMonthlyCents:standardPerCallCents*calls,conservativeMonthlyCents:conservativePerCallCents*calls};
}
export function cashEstimate(usdCents,fx=plan.fxTwdPerUsd,feeBps=plan.feeBufferBps){
  if(!whole(usdCents,1_000_000)||!Number.isSafeInteger(fx)||fx<1||fx>1000||!whole(feeBps,10000))throw Error('INVALID_CASH_SCENARIO');
  const result=Number(ceilDiv(BigInt(usdCents)*BigInt(fx)*BigInt(10000+feeBps),10000n));
  return {usdCents,fx,feeBps,estimatedTwdCents:result,withinMonthlyCashBudget:result<=plan.budgetCents};
}
export function verifyExistingPolicy(){
  const rows=Object.keys(prices).map(provider=>{
    const m=MODELS[provider],p=prices[provider];
    return {provider,modelMatches:m.model===p.model,conservativeTariffs:m.inputRate>=p.maxInputRate&&m.outputRate>=p.maxOutputRate,
      fullContextReservationCents:reservationCents(provider)};
  });
  return {rows,limitsMatch:MONTH_LIMIT_CENTS===plan.internalCapCents&&TOTAL_TARGET_CENTS===plan.budgetCents&&FX_ASSUMPTION===plan.fxTwdPerUsd&&
    DAILY_LIMIT>=plan.pilotDaily&&MONTH_CALL_LIMIT>=plan.pilotMonthly};
}
export const requiredEvidence=Object.freeze([
  'runtimeAtConfiguredDate','ownerOnlyAccessAndPreviewProtection','sameOriginAndCsrf',
  'serverIdempotencyAndCrossMonthReconciliation','boundedProviderResponseAndTimeout','accountAndModelVerified',
  'pricingAndFxRefreshed','providerSpendCapsAndAlerts','autoReloadOffAndCashApproval',
  'secretAndLogControls','realIPhoneSafari','rollbackAndKillSwitch','explicitLiveApproval'
]);
// These are all pending in STEP 05A. A false/missing or truthy non-boolean value cannot be evidence.
// Even a fully checked list is not an authorization or a runtime gate.
export function reviewReadiness(evidence={}){
  const missing=requiredEvidence.filter(k=>!Object.hasOwn(evidence,k)||evidence[k]!==true);
  return {status:missing.length?'BLOCKED':'MANUAL_REVIEW_REQUIRED',missing,deployAuthorized:false,liveAuthorized:false};
}
function present(){
  const cfg=readFileSync(fileURLToPath(new URL('../wrangler.step04.toml',import.meta.url)),'utf-8');
  return {reviewedOn,existing:verifyExistingPolicy(),compatibilityDate:cfg.match(/^compatibility_date\s*=\s*"([^"]+)"/m)?.[1],
    candidateDisabled:/^AI_MODE\s*=\s*"disabled"\s*$/m.test(cfg),
    examples:['openai','gemini'].flatMap(p=>[100,300,600].map(n=>modelCost(p,2000,512,n))),
    proposedMonthlySupplierCaps:cashEstimate(plan.openaiUsdCents+plan.geminiFutureUsdCents),
    openaiFirstPrepay:cashEstimate(plan.minOpenaiPrepayUsdCents),
    bothFirstPrepays:cashEstimate(plan.minOpenaiPrepayUsdCents+plan.typicalGeminiPrepayUsdCents),
    openaiAndWorkersPaid:cashEstimate(plan.minOpenaiPrepayUsdCents+plan.cloudflarePaidMonthlyUsdCents),
    readiness:reviewReadiness()};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(present(),null,2));
