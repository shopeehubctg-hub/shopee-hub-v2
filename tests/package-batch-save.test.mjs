import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
await build({entryPoints:{save:'app/package-batch-save.ts',periods:'app/pricing-periods.ts'},outdir:'node_modules/.batch-workspace-test',outExtension:{'.js':'.mjs'},bundle:true,platform:'node',format:'esm'});
const {batchCreatePayload,submitBatch}=await import('../node_modules/.batch-workspace-test/save.mjs');
const {effectivePackagePrice,validateNormalMonthlyRule}=await import('../node_modules/.batch-workspace-test/periods.mjs');
const id='93263e93-e6ea-4015-a191-62a655fb4dc2';
const row={id:'row1',name:'Test',prices:{MY:{original:'120',normal:'100',campaign:'90'},SG:{original:'50',normal:'40',campaign:'35'}},skus:{Shopee:'00001',Lazada:'',TikTok:'T001'},items:[{sku:'a',quantity:'2'},{sku:'b',quantity:'3'}],dates:{normal:{mode:'months',months:['2026-10','2026-11'],start:'',end:''},campaign:{mode:'months',months:{'2026-10':['mid_month','payday'],'2026-11':['dday']},start:'',events:[]}}};
test('payload preserves markets, amounts, multiple periods, platform and components',()=>{const p=batchCreatePayload(row,'store','Store',id);assert.equal(p.priceSchedules.length,10);assert.equal(p.priceSchedules[0].sellingPrice,100);assert.equal(p.platforms[0].packageSku,'00001');assert.equal(p.platforms[1].platform,'TikTok Shop');assert.equal(p.components[1].quantity,3);assert(p.batchUpload);assert.throws(()=>batchCreatePayload(row,'store','Store',''),/request ID/);});
test('same price and recurring long-term payloads',()=>{const r=structuredClone(row);r.dates.normal={mode:'long',months:[],start:'2026-10-29',end:''};r.dates.campaign={mode:'long',months:{},start:'2026-10-29',events:['dday','mid_month','payday']};let p=batchCreatePayload(r,'store','Store',id);assert.equal(p.recurringCampaign.events.length,3);assert.equal(p.recurringCampaign.events[0].prices.SG.sellingPrice,35);assert(p.priceSchedules.every(s=>s.effectiveTo===null));r.prices.MY.campaign='';r.prices.SG.campaign='';p=batchCreatePayload(r,'store','Store',id);assert(p.samePricing);assert.equal(p.recurringCampaign,null);assert.equal(p.priceSchedules[1].sellingPrice,100);});
test('partial save and retry reuse UUID, skip confirmed drafts and successes',async()=>{const rows=[row,{...structuredClone(row),id:'row2'},{...structuredClone(row),id:'row3'}];let j={storeId:'store',storeName:'Store',rows,requests:Object.fromEntries(rows.map((r,i)=>[r.id,id.slice(0,-1)+i])),results:{},active:true};const sent=[];let snapshots=[];j=await submitBatch(j,v=>snapshots.push(v),async(url,init)=>{const body=JSON.parse(init.body);sent.push(body);if(sent.length===2)throw Error('timeout');return new Response(JSON.stringify({packageId:body.clientRequestId,ok:sent.length===1,savedAsDraft:sent.length===3}),{status:sent.length===3?503:200});});assert.equal(j.results.row1.kind,'created');assert.equal(j.results.row2.kind,'failed');assert.equal(j.results.row3.kind,'draft');j=await submitBatch(j,()=>{},async(u,init)=>{const body=JSON.parse(init.body);assert.deepEqual(body,sent[1]);return new Response(JSON.stringify({ok:true,packageId:body.clientRequestId}));});assert.equal(j.results.row2.kind,'created');assert.equal(snapshots.length,3);});
test('only explicit pre-write SKU conflict unlocks correction; generic 409 remains unknown',async()=>{const journal={storeId:'store',storeName:'Store',rows:[row],requests:{row1:id},results:{},active:true};const conflict=await submitBatch(journal,()=>{},async()=>new Response(JSON.stringify({code:'BATCH_SKU_CONFLICT',error:'SKU already exists'}),{status:409}));assert.equal(conflict.results.row1.kind,'rejected');await submitBatch(conflict,()=>{},async()=>{assert.fail('Rejected rows must be edited before resubmitting');});const unknown=await submitBatch(journal,()=>{},async()=>new Response(JSON.stringify({error:'Request in use'}),{status:409}));assert.equal(unknown.results.row1.kind,'failed');conflict.results.row1={kind:'ready',message:'Corrected'};conflict.rows=structuredClone(conflict.rows);conflict.rows[0].skus.Shopee='replacement';conflict.requests.row1=id.slice(0,-1)+'3';const corrected=await submitBatch(conflict,()=>{},async(u,init)=>{const body=JSON.parse(init.body);assert.equal(body.platforms[0].packageSku,'replacement');assert.notEqual(body.clientRequestId,id);return new Response(JSON.stringify({ok:true,packageId:body.clientRequestId}));});assert.equal(corrected.results.row1.kind,'created');});

test('each listing is saved separately with one shared set of inventory and prices',()=>{
  const original=batchCreatePayload(row,'store','Store',id);
  const multi={...row,skus:{Shopee:'00001\r\n SP-B \n',Lazada:'L A',TikTok:'T001\nT002'}};
  const result=batchCreatePayload(multi,'store','Store',id);
  assert.deepEqual(result.platforms,[
    {platform:'Shopee',packageSku:'00001'},{platform:'Shopee',packageSku:'SP-B'},
    {platform:'Lazada',packageSku:'L A'},{platform:'TikTok Shop',packageSku:'T001'},{platform:'TikTok Shop',packageSku:'T002'}
  ]);
  assert.deepEqual(result.components,original.components);
  assert.deepEqual(result.priceSchedules,original.priceSchedules);
  assert.throws(()=>batchCreatePayload({...multi,skus:{...multi.skus,Lazada:'sp-b'}},'store','Store',id),/duplicated/);
});

test('compact Monthly clips an in-progress campaign and omits campaigns after opting out',()=>{
  const monthly=structuredClone(row);
  monthly.pricingMode='split_normal';
  for(const price of Object.values(monthly.prices))price.normalLate=price.normal;
  monthly.dates={
    compact:true,
    normal:{mode:'months',months:['2027-01'],start:'2027-01-01',end:''},
    campaign:{mode:'months',months:{'2027-01':['mid_month','payday']},start:'',events:['mid_month','payday']},
  };
  let payload=batchCreatePayload(monthly,'store','Store',id);
  assert.deepEqual(payload.priceSchedules.filter(line=>line.market==='MY').map(line=>[line.priceType,line.effectiveFrom,line.effectiveTo]),[
    ['non_campaign','2027-01-01','2027-01-31'],
    ['campaign','2027-01-14','2027-01-15'],
    ['campaign','2027-01-24','2027-01-25'],
  ]);

  monthly.dates.normal.start='2027-01-15';
  payload=batchCreatePayload(monthly,'store','Store',id);
  assert.equal(payload.priceSchedules.find(line=>line.market==='MY'&&line.priceType==='campaign').effectiveFrom,'2027-01-15');

  monthly.dates.campaign.months={};
  monthly.dates.campaign.events=[];
  monthly.prices.MY.campaign=monthly.prices.SG.campaign='';
  payload=batchCreatePayload(monthly,'store','Store',id);
  assert.equal(payload.campaignDisabled,true);
  assert.equal(payload.campaignLongTerm,false);
  assert.ok(payload.priceSchedules.every(line=>line.priceType==='non_campaign'));
  assert.equal(payload.normalMonthlyRule.prices.MY.late.sellingPrice,100);
});

test('compact Long-term uses one start and Early Bird uses a single price',()=>{
  const schedule=structuredClone(row);
  schedule.pricingMode='split_normal';
  for(const price of Object.values(schedule.prices))price.normalLate=price.normal;
  schedule.dates={
    compact:true,
    normal:{mode:'long',months:[],start:'2027-02-04',end:''},
    campaign:{mode:'long',months:{},events:['payday'],start:'2027-02-04'},
  };
  let payload=batchCreatePayload(schedule,'store','Store',id);
  assert.equal(payload.recurringCampaign.startDate,'2027-02-04');
  assert.deepEqual(payload.recurringCampaign.events.map(event=>event.id),['payday']);
  assert.ok(payload.priceSchedules.every(line=>line.effectiveFrom==='2027-02-04'&&line.effectiveTo===null));

  schedule.pricingMode='uniform';
  schedule.dates.normal={mode:'custom',months:[],start:'2027-02-04',end:'2027-02-06'};
  schedule.dates.campaign={mode:'months',months:{},events:[],start:''};
  for(const price of Object.values(schedule.prices))price.campaign=price.normal;
  payload=batchCreatePayload(schedule,'store','Store',id);
  assert.equal(payload.pricingMode,'uniform');
  assert.equal(payload.recurringCampaign,null);
  assert.deepEqual(payload.priceSchedules.filter(line=>line.market==='MY').map(line=>[line.sellingPrice,line.effectiveFrom,line.effectiveTo]),[
    [100,'2027-02-04','2027-02-06'], [100,'2027-02-04','2027-02-06'],
  ]);
});

test('compact Monthly keeps gaps, preserves month-specific opt-outs and clips only the first month',()=>{
 const schedule=structuredClone(row);
 schedule.pricingMode='split_normal';
 for(const price of Object.values(schedule.prices))price.normalLate=price.normal;
 schedule.dates={
  compact:true,
  normal:{mode:'months',months:['2027-03','2027-01','2028-02'],start:'2027-01-15',end:''},
  campaign:{mode:'months',months:{'2027-01':['mid_month'],'2027-03':[],'2028-02':['payday']},start:'',events:[]},
 };
 const payload=batchCreatePayload(schedule,'store','Store',id);
 assert.deepEqual(payload.priceSchedules.filter(line=>line.market==='MY').map(line=>[line.priceType,line.effectiveFrom,line.effectiveTo]),[
  ['non_campaign','2027-01-15','2027-01-31'],
  ['non_campaign','2027-03-01','2027-03-31'],
  ['non_campaign','2028-02-01','2028-02-29'],
  ['campaign','2027-01-15','2027-01-15'],
  ['campaign','2028-02-24','2028-02-25'],
 ]);
 schedule.dates.campaign.months['2027-02']=['dday'];
 assert.throws(()=>batchCreatePayload(schedule,'store','Store',id),/check the events for 2027-02/);
});

test('Early Bird uses one Normal price and clips selected Campaign dates across month boundaries',()=>{
 const schedule=structuredClone(row);
 schedule.pricingMode='normal_campaign';
 schedule.dates={
  compact:true,
  normal:{mode:'custom',months:[],start:'2026-12-15',end:'2026-12-31'},
  campaign:{mode:'months',months:{},events:['dday','mid_month'],start:''},
 };
 const payload=batchCreatePayload(schedule,'store','Store',id);
 const windows=market=>payload.priceSchedules.filter(line=>line.market===market)
  .map(line=>[line.priceType,line.effectiveFrom,line.effectiveTo]);
 assert.deepEqual(windows('MY'),[
  ['non_campaign','2026-12-15','2026-12-31'],
  ['campaign','2026-12-15','2026-12-15'],
  ['campaign','2026-12-29','2026-12-31'],
 ]);
 assert.deepEqual(windows('SG'),windows('MY'));
 assert.equal(payload.normalMonthlyRule,null);
 assert.equal(payload.recurringCampaign,null);
 assert.equal(payload.samePricing,false);
 schedule.dates.campaign.events=[];
 assert.equal(batchCreatePayload(schedule,'store','Store',id).campaignDisabled,true);
 schedule.dates.campaign.events=['mid_month'];
 schedule.dates.normal.start='2026-12-16';
 const noEvent=batchCreatePayload(schedule,'store','Store',id);
 assert.equal(noEvent.campaignDisabled,true);
 assert.ok(noEvent.priceSchedules.every(line=>line.priceType==='non_campaign'));
});

test('new four-day D-Day may use an adjacent selected Normal month, never an unselected one',()=>{
 const schedule=structuredClone(row);
 schedule.pricingMode='split_normal';
 for(const price of Object.values(schedule.prices))price.normalLate=price.normal;
 schedule.dates={
  compact:true,
  normal:{mode:'months',months:['2026-12','2027-01','2027-03'],start:'2026-12-01',end:''},
  campaign:{mode:'months',months:{'2026-12':['dday'],'2027-01':['dday'],'2027-03':['dday']},start:'',events:['dday']},
 };
 const result=batchCreatePayload(schedule,'store','Store',id);
 assert.deepEqual(result.priceSchedules.filter(price=>price.market==='MY'&&price.priceType==='campaign').map(({effectiveFrom,effectiveTo})=>[effectiveFrom,effectiveTo]),[
  ['2026-12-09','2026-12-12'],
  ['2026-12-29','2027-01-01'],
  ['2027-03-01','2027-03-03'],
 ]);
});

test('monthly create saves explicit January D-Day lead-in without a December Normal interval',()=>{
 const january=structuredClone(row);
 january.pricingMode='split_normal';
 for(const price of Object.values(january.prices))price.normalLate=price.normal;
 january.dates={compact:true,fullDDayMonths:['2027-01'],
  normal:{mode:'months',months:['2027-01'],start:'2027-01-01',end:''},
  campaign:{mode:'months',months:{'2027-01':['dday']},start:'',events:['dday']},
 };
 const result=batchCreatePayload(january,'store','Store',id);
 assert.deepEqual(result.monthlyDDayLeadIns,['2027-01']);
 assert.deepEqual(result.priceSchedules.filter(price=>price.market==='MY').map(row=>[row.priceType,row.effectiveFrom,row.effectiveTo]),[
  ['non_campaign','2027-01-01','2027-01-31'],['campaign','2026-12-29','2027-01-01'],
 ]);
});

test('Calculator Early Bird saves three prices inside the selected finite dates',()=>{
 const schedule=structuredClone(row);
 schedule.pricingMode='split_normal';
 schedule.prices.MY.normalLate='95';
 schedule.prices.SG.normalLate='38';
 schedule.dates={
  compact:true,
  normal:{mode:'custom',months:[],start:'2027-02-10',end:'2027-02-19'},
  campaign:{mode:'months',months:{},start:'',events:['mid_month']},
 };
 const payload=batchCreatePayload(schedule,'store','Store',id,true);
 assert.equal(payload.longTerm,false);
 assert.equal(payload.recurringCampaign,null);
 const rule=validateNormalMonthlyRule(payload.normalMonthlyRule,payload.pricingMode,payload.priceSchedules);
 const settings={_pricingMode:payload.pricingMode,_normalMonthlyRule:rule};
 const price=(date,market)=>effectivePackagePrice(payload.priceSchedules,settings,date,market)?.sellingPrice;
 for(const [market,early,campaign,late] of [['MY',100,90,95],['SG',40,35,38]]){
  assert.deepEqual(['2027-02-09','2027-02-12','2027-02-14','2027-02-16','2027-02-20'].map(date=>price(date,market)),
   [undefined,early,campaign,late,undefined]);
 }
 schedule.dates.campaign.events=[];
 const withoutCampaign=batchCreatePayload(schedule,'store','Store',id,true);
 assert.equal(withoutCampaign.campaignDisabled,true);
 assert.deepEqual(withoutCampaign.normalMonthlyRule,rule);
 assert.ok(withoutCampaign.priceSchedules.every(price=>price.priceType==='non_campaign'));
});
