import {test} from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
const compiled=execFileSync('node_modules/.bin/esbuild',['app/account-settings-model.ts','--bundle','--format=esm','--platform=node','--target=node20']);
const {validateFeeRule,applyAccountSettings}=await import(`data:text/javascript;base64,${compiled.toString('base64')}`);
const zero={currency:'MYR',expectedNetFee:null,billed:null,collected:null,outstanding:null,overpaid:null,todayCollected:null,monthCollected:null,pendingStores:0};
function account(month){return {invoiceMonth:month,statementMonth:'2026-09',today:'2026-10-07',timezone:'Asia/Kuala_Lumpur',status:'ready',updatedAt:null,summaries:[{...zero}],stores:[]};}
const rule={type:'fixed',currency:'MYR',basis:'fixed_monthly',fixedAmount:'100.00'};
function version(v,month,action,storeId,feeRule){return {id:`v${v}`,roster_key:'roster-2026-10-my-2',roster_project:'Project',legal_entity:'Entity',currency:'MYR',change_action:action,version:String(v),effective_month:`${month}-01`,store_id:storeId,fee_rule:feeRule,created_at:'2026-10-07T00:00:00Z'};}
test('January can select a current mapped billing client without backdating fees or amounts',()=>{
 const settings=[version(1,'2026-10','setup','shopee-a',rule)];
 const stores=new Map([['shopee-a','Store A']]);
 const row=applyAccountSettings(account('2026-01'),settings,stores,'j-packaging').stores[0];
 assert.equal(row.storeId,'shopee-a');
 assert.equal(row.historicalIdentityOnly,true);
 assert.equal(row.rateRule,null);
 assert.equal(row.billed,null);
 assert.equal(row.appliedSettingsVersion,null);
 assert.equal(row.latestSettingsVersion,'1');
 assert.equal(applyAccountSettings(account('2026-01'),settings,stores,'other').stores.length,0);
});
test('future configured unit appears in November preserving market, but not October or other 57 unconfirmed units',()=>{const settings=[version(1,'2026-11','mapping','store',null)];assert.equal(applyAccountSettings(account('2026-10'),settings,new Map([['store','Store']])).stores.length,0);const row=applyAccountSettings(account('2026-11'),settings,new Map([['store','Store']])).stores[0];assert.equal(row.storeId,'store');assert.equal(row.market,'MY');assert.equal(row.expectedNetFee,null);assert.equal(row.calculatedFee,null);});
test('future mapping then current fee persists both timelines independently',()=>{const settings=[version(1,'2026-11','mapping','store',null),version(2,'2026-10','fee_rule',null,rule)];const october=applyAccountSettings(account('2026-10'),settings,new Map([['store','Store']])).stores[0];assert.equal(october.storeId,null);assert.equal(october.rateRule.fixedAmount,'100.00');const november=applyAccountSettings(account('2026-11'),settings,new Map([['store','Store']])).stores[0];assert.equal(november.storeId,'store');assert.equal(november.rateRule.fixedAmount,'100.00');assert.equal(november.mappingEffectiveMonth,'2026-11');assert.equal(november.rateEffectiveMonth,'2026-10');assert.equal(november.rateHistory.length,1);});
test('future fee then current mapping persists reverse timeline and leaves old month fee pending',()=>{const settings=[version(1,'2026-11','fee_rule',null,rule),version(2,'2026-10','mapping','store',null)];const october=applyAccountSettings(account('2026-10'),settings,new Map([['store','Store']])).stores[0];assert.equal(october.storeId,'store');assert.equal(october.rateRule,null);const november=applyAccountSettings(account('2026-11'),settings,new Map([['store','Store']])).stores[0];assert.equal(november.storeId,'store');assert.equal(november.rateRule.fixedAmount,'100.00');assert.equal(november.latestSettingsVersion,'2');});
test('later versions do not change earlier month rule or erase receipts',()=>{const data=account('2026-10');data.summaries[0].todayCollected='25.00';const row=applyAccountSettings(data,[version(1,'2026-10','fee_rule',null,rule),version(2,'2026-11','fee_rule',null,{...rule,fixedAmount:'200.00'})],new Map()).stores[0];assert.equal(row.rateRule.fixedAmount,'100.00');assert.equal(data.summaries[0].todayCollected,'25.00');});
test('fixed values are exact but not recorded as billed/cash income',()=>{const checked=validateFeeRule({...rule,fixedAmount:'9999999999999999.99'},'MYR');assert.equal(checked.fixedAmount,'9999999999999999.99');const row=applyAccountSettings(account('2026-10'),[version(1,'2026-10','fee_rule',null,checked)],new Map()).stores[0];assert.equal(row.billed,null);assert.equal(row.calculatedFee,null);});
test('missing decimal/type/custom basis label rejected, zero is valid',()=>{assert.equal(validateFeeRule({...rule,fixedAmount:'0'},'MYR').fixedAmount,'0.00');for(const input of [{...rule,fixedAmount:null},{...rule,type:undefined},{type:'percent',currency:'MYR',basis:'custom',percent:'3'},{type:'percent',currency:'MYR',basis:'net_gmv',percent:null}])assert.throws(()=>validateFeeRule(input,'MYR'));});
test('tier bounds, currency and min/cap validation',()=>{assert.throws(()=>validateFeeRule({type:'tiers',currency:'MYR',basis:'net_gmv',tiers:[{from:'0',percent:'3'},{from:'0',percent:'2'}]},'MYR'));assert.throws(()=>validateFeeRule({...rule,currency:'SGD'},'MYR'));assert.throws(()=>validateFeeRule({...rule,minimum:'100',cap:'50'},'MYR'));});

test('setup creates a store billing unit with company, mapping and rate; later company change preserves earlier months and rate',()=>{
 const setup={...version(1,'2026-10','setup','store',rule),roster_key:'store:store',legal_entity:'Company A'};
 const company={...version(2,'2026-11','company','store',rule),roster_key:'store:store',legal_entity:'Company B'};
 const october=applyAccountSettings(account('2026-10'),[setup,company],new Map([['store','Store']])).stores[0];
 assert.equal(october.entity,'Company A');assert.equal(october.storeId,'store');assert.equal(october.rateRule.fixedAmount,'100.00');
 const november=applyAccountSettings(account('2026-11'),[setup,company],new Map([['store','Store']])).stores[0];
 assert.equal(november.entity,'Company B');assert.equal(november.rateRule.fixedAmount,'100.00');assert.equal(november.rateHistory.length,1);
});

test('ledger-backed billing rows without market remain visible in country sections',()=>{const data=account('2026-10');data.stores.push({id:'real-term',rosterKey:'real-unit',currency:'SGD',market:undefined,expectedNetFee:'10.00',billed:'10.00',collected:'0.00',outstanding:'10.00'});const result=applyAccountSettings(data,[],new Map());assert.equal(result.stores[0].market,'SG');assert.equal(result.stores[0].billed,'10.00');});

test('registered Billing name resolves as of invoice month independently of Platform and never creates fee or cash',()=>{
 const setup={...version(1,'2026-10','company','store',null),legal_entity:'Platform October',billing_registered_name:null};const november={...version(2,'2026-11','company','store',null),legal_entity:'Platform November',billing_registered_name:'Billing November'};const laterRule={...version(3,'2026-11','fee_rule','store',rule),legal_entity:'Stale copied Platform',billing_registered_name:'Stale copied Billing'};
 const october=applyAccountSettings(account('2026-10'),[setup,november,laterRule],new Map()).stores[0];assert.equal(october.entity,'Platform October');assert.equal(october.billingEntity,null);assert.equal(october.billed,null);
 const next=applyAccountSettings(account('2026-11'),[setup,november,laterRule],new Map()).stores[0];assert.equal(next.entity,'Platform November');assert.equal(next.billingEntity,'Billing November');assert.equal(next.billed,null);assert.equal(next.rateRule.fixedAmount,'100.00');
});
test('canonical billing units ignore incompatible mapping history without losing earlier verified as-of bindings',()=>{
 const key='store:shopee-a',names=new Map([['shopee-a','Store A'],['shopee-b','Store B']]);
 const good={...version(1,'2026-10','setup','shopee-a',rule),roster_key:key};const bad={...version(2,'2026-11','mapping','shopee-b',null),roster_key:key};const history=[good,bad],snapshot=structuredClone(history);
 for(const month of ['2026-10','2026-11']){const row=applyAccountSettings(account(month),history,names).stores[0];assert.equal(row.storeId,'shopee-a');assert.equal(row.storeName,'Store A');assert.equal(row.mappingEffectiveMonth,'2026-10');assert.equal(row.latestSettingsVersion,'2');assert.equal(row.rateRule.fixedAmount,'100.00');assert.ok(row.candidates.every(candidate=>candidate.storeId==='shopee-a'));}
 const pending=applyAccountSettings(account('2026-11'),[bad],names).stores[0];assert.equal(pending.storeId,null);assert.equal(pending.mappingStatus,'missing');assert.equal(pending.status,'pending_mapping');assert.equal(pending.mappingEffectiveMonth,null);assert.deepEqual(pending.candidates,[]);assert.equal(pending.billed,null);assert.deepEqual(history,snapshot);
 const ledger=account('2026-11');ledger.stores=[{id:'verified-term',rosterKey:key,project:'Verified A',currency:'MYR',storeId:'shopee-a',storeName:'Store A',billed:'12.00',collected:'0.00',outstanding:'12.00',expectedNetFee:null,status:'invoiced'}];const retained=applyAccountSettings(ledger,[bad],names).stores[0];assert.equal(retained.storeId,'shopee-a');assert.equal(retained.billed,'12.00');assert.equal(retained.outstanding,'12.00');
 // Non-canonical roster units remain editable across stores and months.
 const ordinary=applyAccountSettings(account('2026-11'),[version(1,'2026-10','mapping','shopee-a',null),version(2,'2026-11','mapping','shopee-b',null)],names).stores[0];assert.equal(ordinary.storeId,'shopee-b');assert.equal(ordinary.mappingEffectiveMonth,'2026-11');
});

test('a company-only SG unit keeps its recorded sales currency before a rate is assigned',()=>{
 const company={...version(1,'2026-11','company',null,null),roster_key:'roster-2026-10-sg-9',
  roster_project:'MFORMULA SG',market:'SG',input_currency:'SGD'};
 const row=applyAccountSettings(account('2027-01'),[company],new Map(),'j-packaging').stores[0];
 assert.equal(row.currency,'MYR');
 assert.equal(row.salesCurrency,'SGD');
 assert.equal(row.rateRule,null);
});

test('company metadata uses the effective snapshot and preserves an explicit saved FX policy',()=>{
 const current={...version(1,'2026-11','company',null,null),roster_key:'roster-2026-10-sg-9',
  roster_project:'MFORMULA SG',market:'SG',input_currency:'SGD',fx_policy:'bnm-service-average'};
 const future={...current,version:'2',effective_month:'2027-02-01',input_currency:'MYR',fx_policy:'none'};
 const row=applyAccountSettings(account('2027-01'),[current,future],new Map(),'j-packaging').stores[0];
 assert.equal(row.salesCurrency,'SGD');
 assert.equal(row.fxPolicy,'bnm-service-average');
});
