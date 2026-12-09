import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdir,writeFile} from 'node:fs/promises';
const mock=`const c=globalThis.__repriceTest;export const inventoryAccess=async storeId=>{if(c.denied)throw Object.assign(Error('Access denied'),{status:403});return {db:c.db,member:{tenantId:'tenant'},user:{email:c.actor}}};export const inventoryResponseError=e=>Response.json({error:e.message},{status:e.status??409});export const canAccessModule=async()=>!c.noCalculator;export const deploymentTarget=()=>c.environment;export const assertDeploymentIsolation=()=>{};export const findExport=async()=>c.export;export const PATCH=async request=>{if(c.deliveryThrows)throw Error('interrupted');if(c.deliveryFails)return Response.json({error:'History pending'},{status:503});const input=await request.json(); const row=c.state.package_versions.find(v=>v.packageId===input.packageId&&v.version===input.expectedVersion);if(row)row.sheetSyncStatus='synced';return Response.json({ok:true,sheetSyncStatus:'synced'});};`;
const result=await build({entryPoints:['app/api/packages/reprice/route.ts'],bundle:true,write:false,format:'esm',platform:'node',packages:'external',plugins:[{name:'test-boundary',setup(b){b.onResolve({filter:/.*/},args=>args.importer.endsWith('/reprice/route.ts')&&(/inventory-skus\/access|module-access|deployment-isolation/.test(args.path)||args.path==='../pricing-evidence'||args.path==='../route')?{path:'mock',namespace:'mock'}:null);b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:mock,loader:'js'}));}}]});
await mkdir('node_modules/.reprice-tests',{recursive:true});await writeFile('node_modules/.reprice-tests/api.mjs',result.outputFiles[0].text);
// Actual Drizzle table/condition objects are evaluated by a small transactional adapter.
const schemaBundle=await build({entryPoints:['db/schema.ts'],bundle:true,write:false,format:'esm',platform:'node',packages:'external'});await writeFile('node_modules/.reprice-tests/schema.mjs',schemaBundle.outputFiles[0].text);
const {getTableName}=await import('drizzle-orm');
const basePrices=[{id:'p1',packageId:'package',versionId:'v1',market:'MY',currency:'MYR',priceType:'non_campaign',originalPrice:30000,sellingPrice:20000,promotionType:'monthly',effectiveFrom:'2026-11-01',effectiveTo:null},{id:'p2',packageId:'package',versionId:'v1',market:'MY',currency:'MYR',priceType:'campaign',originalPrice:30000,sellingPrice:19000,promotionType:'custom',effectiveFrom:'2026-11-09',effectiveTo:'2026-11-11'},{id:'p3',packageId:'package',versionId:'v1',market:'SG',currency:'SGD',priceType:'campaign',originalPrice:9000,sellingPrice:5000,promotionType:'custom',effectiveFrom:'2026-11-09',effectiveTo:'2026-11-11'}];
const scenario=serviceScenario=>({source:'Shopee Pricing Calculator',packageName:'Test',category:'Beauty',serviceScenario,cashbackProgramme:true,customCommission:null,commissionRate:16.2,transactionRate:3.78,pricingGoal:'sameCustomerPrice',discountUnit:'rm',discountValue:0,serviceRate:5.94,serviceCap:108,preorderListing:false,preorderRate:2.16,platformSupportFee:.54,shopeeVoucherRate:0,sellerVoucher:0,cofundVoucher:0,autoTopUpRate:0,sellerShipping:0,facebookShipping:10,extraProfit:0,facebookPrice:200,mainProductQuantity:2,facebookPricePerUnit:100,customerPricePerUnit:100,suggestedShopeePrice:210,customerVoucherPrice:200,markupRate:5,markupAmount:10,markupCustomized:false,systemSuggestedMarkupRate:5,systemSuggestedShopeePrice:210,targetPayout:190,actualPayout:190});
const ctx=globalThis.__repriceTest={actor:'test@example.test',environment:'staging'};
ctx.db={execute:async()=>[],update:t=>({set:value=>({where:async()=>Object.assign(ctx.state[getTableName(t)][0],value)})}),transaction:async fn=>{const before=structuredClone(ctx.state);try{return await fn(ctx.db);}catch(e){ctx.state=before;throw e;}},select:(projection)=>{let table,versionRead=0;const q={from(t){table=getTableName(t);q.conflict=Boolean(projection?.id||projection?.packageId);return q;},where(){return q;},for(){ctx.locks++;return q;},innerJoin(){return q;},orderBy(){versionRead=1;return q;},limit(){return Promise.resolve(q.rows());},rows(){if(table==='packages')return ctx.missing?[]:ctx.request.replacement&&!versionRead&&q.conflict?[]:ctx.state.packages;if(table==='package_versions')return projection?.sheetSyncStatus?ctx.state.package_versions.filter(v=>v.packageId===ctx.request.requestId&&v.version===1):versionRead?[ctx.state.package_versions.filter(v=>v.packageId===ctx.request.packageId).at(-1)]:ctx.state.package_versions.filter(v=>v.calculatorSettings?._calculatorReprice?.requestId===ctx.request.requestId);if(table==='package_prices')return ctx.state.package_prices.filter(p=>p.versionId===ctx.state.package_versions.at(-1).id);if(table==='package_platform_skus')return q.conflict?[]:ctx.state.package_platform_skus.filter(p=>p.versionId===ctx.state.package_versions.at(-1).id);if(table==='stores')return [{platform:'Shopee MY'}];throw Error(table);},then(a,b){return Promise.resolve(q.rows()).then(a,b);}};return q;},insert:t=>({values:async value=>{const table=getTableName(t);if(ctx.failChild&&table==='package_platform_skus')throw Error('child failure');ctx.state[table].push(...(Array.isArray(value)?value:[value]));}})};
const {POST}=await import('../node_modules/.reprice-tests/api.mjs');
function reset(){Object.assign(ctx,{actor:'test@example.test',environment:'staging',denied:false,noCalculator:false,missing:false,deliveryThrows:false,deliveryFails:false,failChild:false,locks:0,export:{id:'11111111-1111-4111-8111-111111111111',actor:'test@example.test',createdAt:'2026-11-03T00:00:00Z',normal:210,campaign:210,scenarios:[scenario('Non-Campaign Day'),scenario('Campaign Day')]},state:{packages:[{id:'package',tenantId:'tenant',storeId:'store',status:'active',name:'Test'}],package_versions:[{id:'v1',packageId:'package',version:1,components:[{inventorySku:'001',quantity:2,name:'Product'}],calculatorSettings:{_longTermLifecycle:true,_packageMetadata:{name:'Test',market:'MY,SG'}},sheetSyncStatus:'synced',promotionType:'monthly',effectiveFrom:'2026-11-01',effectiveTo:null}],package_prices:structuredClone(basePrices),package_platform_skus:[{id:'sku1',packageId:'package',versionId:'v1',platform:'Shopee',packageSku:'001'}],package_audit_log:[]}});fixedRecommendations();}
const body=()=>({storeId:'store',packageId:'package',expectedVersion:1,requestId:'22222222-2222-4222-8222-222222222222',exportId:ctx.export.id,priceTypes:['normal_early','campaign','normal_late']});
async function post(b=body()){ctx.request=b;return POST(new Request('https://stage.test/api/packages/reprice',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}));}
test('atomic append preserves originals, periods, other-market prices, components and platform SKUs',async()=>{reset();const r=await post();assert.equal(r.status,200,JSON.stringify(await r.clone().json()));assert.equal((await r.json()).saved,true);assert.equal(ctx.locks,1);assert.equal(ctx.state.package_versions.length,2);assert.equal(ctx.state.package_prices.length,6);assert.deepEqual(ctx.state.package_prices.slice(0,3),basePrices);const version=ctx.state.package_versions.at(-1);assert.deepEqual(version.components,ctx.state.package_versions[0].components);assert.equal(version.effectiveTo,null);const next=ctx.state.package_prices.slice(3);for(let i=0;i<3;i++){const {id,versionId,createdBy,...actual}=next[i];const {id:_,versionId:__,...expected}=basePrices[i];assert.deepEqual(actual,{...expected,sellingPrice:i===0?21000:i===1?22000:expected.sellingPrice});}assert.equal(ctx.state.package_platform_skus.at(-1).packageSku,'001');});
test('same request replay after newer version returns receipt without writing; changed payload conflicts',async()=>{reset();const b=body();await post(b);ctx.state.package_versions.push({...ctx.state.package_versions.at(-1),id:'v3',version:3,calculatorSettings:{}});const before=structuredClone(ctx.state);assert.equal((await post(b)).status,200);assert.deepEqual(ctx.state,before);assert.equal((await post({...b,priceTypes:['campaign']})).status,409);assert.deepEqual(ctx.state,before);});
test('child failure rolls back version, all prices and audit',async()=>{reset();ctx.failChild=true;const before=structuredClone(ctx.state);assert.equal((await post()).status,409);assert.deepEqual(ctx.state,before);});
test('lost post-save History response retains saved receipt and replay confirms without duplicate version',async()=>{reset();ctx.deliveryThrows=true;const b=body(),r=await post(b);assert.equal(r.status,503);assert.equal((await r.json()).saved,true);assert.equal(ctx.state.package_versions.length,2);ctx.deliveryThrows=false;assert.equal((await post(b)).status,200);assert.equal(ctx.state.package_versions.length,2);});
test('permissions, unconfigured environment, missing target, expired, stale version and unsynced state reject without writes',async()=>{for(const patch of [{denied:true},{noCalculator:true},{environment:'local'},{missing:true}]){reset();Object.assign(ctx,patch);assert.ok((await post()).status>=400);assert.equal(ctx.state.package_versions.length,1);}for(const patch of [{version:9},{sheetSyncStatus:'pending'},{calculatorSettings:{_packageEnded:true}}]){reset();Object.assign(ctx.state.package_versions[0],patch);assert.equal((await post()).status,409);assert.equal(ctx.state.package_versions.length,1);}});

test('configured Production uses the same atomic receipt and post-save retry protections',async()=>{reset();ctx.environment='production';ctx.deliveryThrows=true;const b=body(),r=await post(b);assert.equal(r.status,503);assert.equal((await r.json()).saved,true);assert.equal(ctx.state.package_versions.length,2);ctx.deliveryThrows=false;assert.equal((await post(b)).status,200);assert.equal(ctx.state.package_versions.length,2);});


function fixedRecommendations(){ctx.export.pricingMode='split_normal';ctx.export.normal=210;ctx.export.campaign=220;ctx.export.normalLate=230;ctx.export.scenarios=['normal_1_15','campaign','normal_16_end'].map((period,i)=>({...scenario(period==='campaign'?'Campaign Day':'Non-Campaign Day'),calculationKind:'three_period_recommendations',pricingSchemaVersion:2,pricingMode:'split_normal',pricingPeriod:period,suggestedShopeePrice:210+i*10}));}

test('legacy and uniform packages both adopt all three prices in an appended version',async()=>{
 for(const mode of [undefined,'normal_campaign','uniform','split_normal']){
  reset();
  const saved=ctx.state.package_versions[0];
  if(mode)saved.calculatorSettings._pricingMode=mode;
  saved.calculatorSettings.scenarios=[scenario('Non-Campaign Day'),scenario('Campaign Day')];
  ctx.state.package_prices.push({...basePrices[2],id:'p4',priceType:'non_campaign',originalPrice:10000,sellingPrice:6000,effectiveTo:null});
  if(mode==='split_normal')saved.calculatorSettings._normalMonthlyRule={schema:1,prices:{
    MY:{early:{originalPrice:300,sellingPrice:200},late:{originalPrice:300,sellingPrice:203}},
    SG:{early:{originalPrice:100,sellingPrice:60},late:{originalPrice:100,sellingPrice:65}},
  }};
  const before=structuredClone(ctx.state);
  const response=await post();
  assert.equal(response.status,200,await response.clone().text());
  const next=ctx.state.package_versions.at(-1);
  assert.equal(next.calculatorSettings._pricingMode,'split_normal');
  const prices=next.calculatorSettings._normalMonthlyRule.prices;
  assert.deepEqual(prices.MY,{early:{originalPrice:300,sellingPrice:210},late:{originalPrice:300,sellingPrice:230}});
  assert.deepEqual(prices.SG,{early:{originalPrice:100,sellingPrice:60},late:{originalPrice:100,sellingPrice:mode==='split_normal'?65:60}});
  assert.deepEqual(next.calculatorSettings.scenarios.map(s=>s.pricingPeriod).sort(),['campaign','normal_16_end','normal_1_15']);
  assert.deepEqual(ctx.state.package_versions[0],before.package_versions[0]);
  const latestPrices=ctx.state.package_prices.slice(4);
  assert.deepEqual(latestPrices.map(p=>p.sellingPrice),[21000,22000,5000,6000]);
  for(let i=0;i<4;i++){
   const {originalPrice,effectiveFrom,effectiveTo}=before.package_prices[i];
   assert.deepEqual({originalPrice:latestPrices[i].originalPrice,effectiveFrom:latestPrices[i].effectiveFrom,effectiveTo:latestPrices[i].effectiveTo},{originalPrice,effectiveFrom,effectiveTo});
  }
 }
});

test('incomplete or above-original batches cannot partially update the package',async()=>{
 for(const invalid of ['partial','legacy dropdown','missing recommendation','above original']){
  reset();
  let request=body();
  if(invalid==='partial')request={...request,priceTypes:['normal_early','campaign']};
  if(invalid==='legacy dropdown')request={...request,priceSelection:{normalSourcePeriod:'normal_1_15'}};
  if(invalid==='missing recommendation')ctx.export.scenarios.pop();
  if(invalid==='above original')ctx.export.scenarios[2].suggestedShopeePrice=301;
  const before=structuredClone(ctx.state);
  assert.equal((await post(request)).status,409);
  assert.deepEqual(ctx.state,before);
 }
});

test('an already-saved legacy request can still confirm its original receipt',async()=>{
 reset();
 const request={...body(),priceTypes:['non_campaign'],priceSelection:{normalSourcePeriod:'normal_16_end'}};
 const {requestId,...payload}=request;
 const {createHash}=await import('node:crypto');
 const sorted=Object.fromEntries(Object.entries(payload).sort(([left],[right])=>left.localeCompare(right)));
 const hash=createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
 const saved=ctx.state.package_versions[0];
 ctx.state.package_versions.push({...saved,id:'legacy-v2',version:2,calculatorSettings:{
  ...saved.calculatorSettings,_calculatorReprice:{requestId,hash,actor:ctx.actor},
 }});
 const before=structuredClone(ctx.state);
 const response=await post(request);
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).replayed,true);
 assert.deepEqual(ctx.state,before);
});

test('replacement is atomic, preserves components, and retries without creating another package',async()=>{
 const replacement={originalPrice:230,listingSkus:['NEW-001']};
 const prepare=()=>{
  reset();
  Object.assign(ctx.state.packages[0],{packageSku:'001',market:'MY',channel:'Shopee'});
  ctx.state.package_prices=ctx.state.package_prices.filter(p=>p.market==='MY').map(p=>({
   ...p,originalPrice:20000,sellingPrice:15000,...(p.priceType==='campaign'?{effectiveTo:'2099-12-31'}:{}),
  }));
 };
 prepare();
 let before=structuredClone(ctx.state);
 let response=await post({...body(),replacement:{...replacement,listingSkus:['001']}});
 assert.equal(response.status,409);
 assert.deepEqual(ctx.state,before);
 ctx.failChild=true;
 response=await post({...body(),replacement});
 assert.equal(response.status,409);
 assert.deepEqual(ctx.state,before);
 ctx.failChild=false;
 const request={...body(),replacement};
 response=await post(request);
 assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
 assert.equal((await response.json()).replacementPackageId,request.requestId);
 assert.deepEqual(ctx.state.packages.map(p=>[p.status,p.packageSku]),[['expired','001'],['active','NEW-001']]);
 const newVersion=ctx.state.package_versions.find(v=>v.packageId===request.requestId);
 assert.deepEqual(newVersion.components,before.package_versions[0].components);
 assert.equal(newVersion.calculatorSettings._normalMonthlyRule.prices.MY.late.sellingPrice,230);
 assert.equal(newVersion.calculatorSettings._normalMonthlyRule.prices.MY.late.originalPrice,230);
 assert.equal(newVersion.sheetSyncStatus,'synced');
 before=structuredClone(ctx.state);
 response=await post(request);
 assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
 assert.equal((await response.json()).replayed,true);
 assert.deepEqual(ctx.state,before);
});
