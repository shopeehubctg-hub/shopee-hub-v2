import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
let auth={email:'owner@example.com'}, member={id:1,tenant_id:'tenant-a',role:'superadmin',active:true,module_access_mode:'custom',store_access_mode:'all'}, calls=[], handler;
const bundled=await build({entryPoints:['app/api/overview/sales/route.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'dependencies',setup(b){b.onResolve({filter:/^server-only$/},()=>({path:'server-only',namespace:'mock'}));b.onResolve({filter:/chatgpt-auth|supabase-rest|permission-management/},a=>({path:a.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='server-only'?'':a.path.includes('chatgpt-auth')?'export const getChatGPTUser=()=>globalThis.auth();':a.path.includes('permission-management')?'export const effectivePermissionModules=()=>globalThis.modules;':'export const supabaseRest=(q)=>globalThis.query(q);',loader:'js'}));}}]});
const context={exports:{},module:{exports:{}},Response,URL,Date,Promise,encodeURIComponent,auth:async()=>auth,modules:['overview','overview_store_sales'],query:async q=>{if(q.startsWith('customer_users?'))return [member];if(q.startsWith('tenants?'))return [{active:true}];calls.push(q);return handler(q);}};
vm.runInNewContext(bundled.outputFiles[0].text,context);const GET=context.module.exports.GET;
const request=q=>new Request('https://local.test/api/overview/sales'+q);
test('sales endpoint denies ordinary accounts without Store Daily Sales access',async()=>{calls=[];handler=()=>[];member={id:2,tenant_id:'tenant-a',role:'customer',active:true,module_access_mode:'custom',store_access_mode:'selected'};context.modules=['overview'];assert.equal((await GET(request(''))).status,403);assert.equal(calls.length,2);});
test('ordinary All Stores sums only server-assigned stores and never reads company totals',async()=>{member={id:2,tenant_id:'tenant-a',role:'customer',active:true,module_access_mode:'custom',store_access_mode:'selected'};context.modules=['overview','overview_store_sales'];calls=[];handler=q=>q.startsWith('user_module_permissions?')||q.startsWith('tenant_module_permissions?')?[]:q==='rpc/permission_effective_stores'?['store-a','store-b']:q.includes('order=report_date.desc')?[{report_date:'2026-10-28'}]:q.startsWith('bigseller_store_daily?')?[{store_id:'store-a',report_date:'2026-10-28',marketplace:'Shopee',currency:'MYR',gross_revenue:'100.00',synced_at:'2026-10-29T01:00:00Z'},{store_id:'store-b',report_date:'2026-10-28',marketplace:'Shopee',currency:'MYR',gross_revenue:'50.00',synced_at:'2026-10-29T02:00:00Z'}]:[];const response=await GET(request(''));assert.equal(response.status,200);const result=await response.json();assert.equal(result.scope,'assigned');assert.equal(result.storeCount,2);assert.equal(result.rows[0].day_all,150);assert.ok(calls.some(q=>q.includes('store_id=in.(store-a,store-b)')));assert.ok(calls.every(q=>!q.startsWith('sales_overview_daily?')&&!q.startsWith('sales_daily?')));});
test('All Stores regions include only active, authorized Shopee storefronts in enabled markets',async()=>{
 member={id:2,tenant_id:'tenant-a',role:'customer',active:true,module_access_mode:'custom',store_access_mode:'selected'};
 const store=(id,serviceStatus='active')=>({id,serviceStatus});
 const daily=(store_id,gross_revenue)=>({
  store_id,gross_revenue,report_date:'2026-10-28',marketplace:'Shopee',currency:'MYR',
  canceled_orders:0,canceled_sales:'0.00',synced_at:'2026-10-29T01:00:00Z',
 });
 const facts=[daily('store-my','75.00'),daily('store-sg','25.00')];
 calls=[];
 handler=q=>{
  if(q==='rpc/permission_effective_stores')return ['store-my','store-sg','store-ended','store-disabled','unknown-platform'];
  if(q==='rpc/read_store_projects')return {
   projects:[{id:'project-a',markets:[
    {market:'MY',enabled:true,stores:[store('store-my'),store('store-private')]},
    {market:'SG',enabled:true,stores:[store('store-ended','ended')]},
    {market:'TH',enabled:false,stores:[store('store-disabled')]},
   ]}],
   ungroupedStores:[{...store('store-sg'),market:'SG'},{...store('unknown-platform'),market:null}],
  };
  if(q.includes('order=report_date.desc'))return [{report_date:'2026-10-28'}];
  if(q.startsWith('bigseller_store_daily?'))return facts.filter(row=>decodeURIComponent(q).includes(row.store_id));
  return [];
 };
 const response=await GET(request('?regions=1&tenant_id=other&storeId=store-private'));
 assert.equal(response.status,200);
 const result=await response.json();
 assert.deepEqual(result.marketBreakdown.map(({market,salesCents,storeCount})=>[market,salesCents,storeCount]),[
  ['MY',7500,1],['SG',2500,1],
 ]);
 const regionalQueries=calls.filter(q=>q.includes('canceled_orders'));
 assert.equal(regionalQueries.length,2);
 assert.ok(regionalQueries.every(q=>q.includes('tenant_id=eq.tenant-a')&&q.includes('marketplace=eq.Shopee')));
 assert.doesNotMatch(regionalQueries.join(' '),/store-private|store-ended|store-disabled|unknown-platform/);

 calls=[];
 context.modules=['overview'];
 try{
  assert.equal((await GET(request('?regions=1'))).status,403);
  assert.ok(!calls.includes('rpc/read_store_projects'));
 }finally{context.modules=['overview','overview_store_sales'];}
});
test('ordinary sales reads every bounded page and preserves decimal text',async()=>{member={id:2,tenant_id:'tenant-a',role:'customer',active:true,module_access_mode:'custom',store_access_mode:'selected'};context.modules=['overview','overview_store_sales'];calls=[];const stores=Array.from({length:501},(_,i)=>({store_id:`store-${i}`})),page=stores.slice(0,500).map(({store_id})=>({store_id,report_date:'2026-10-28',marketplace:'Shopee',currency:'MYR',gross_revenue:'0.01',synced_at:'2026-10-29T01:00:00Z'}));handler=q=>q.startsWith('user_module_permissions?')||q.startsWith('tenant_module_permissions?')?[]:q==='rpc/permission_effective_stores'?stores.map(store=>store.store_id):q.includes('order=report_date.desc')?[{report_date:'2026-10-28'}]:q.includes('offset=0')?page:q.includes('offset=500')?[{store_id:'store-500',report_date:'2026-10-28',marketplace:'Shopee',currency:'MYR',gross_revenue:'0.01',synced_at:'2026-10-29T01:00:00Z'}]:[];const response=await GET(request(''));assert.equal(response.status,200);const result=await response.json();assert.equal(result.rows[0].day_all,5.01);assert.ok(calls.some(q=>q.includes('gross_revenue::text')));assert.ok(calls.some(q=>q.includes('limit=500&offset=500')));});
test('sales endpoint bounds queries to authenticated tenant and requested month',async()=>{member={id:1,tenant_id:'tenant-a',role:'superadmin',active:true,module_access_mode:'custom',store_access_mode:'all'};context.modules=['overview','overview_store_sales'];calls=[];handler=q=>q.endsWith('limit=1')&&q.includes('order=')?[{report_date:'2026-10-28'}]:q.includes('select=currency&')?[{currency:'MYR'}]:[];const response=await GET(request('?month=2026-09&tenant_id=tenant-b&storeId=other'));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal((await response.json()).month,'2026-09');assert.ok(calls.every(q=>q.includes('tenant_id=eq.tenant-a')));assert.ok(calls.every(q=>!q.includes('tenant-b')));});
test('month-by-month sales is opt-in, tenant scoped, and preserves missing months',async()=>{member={id:1,tenant_id:'tenant-a',role:'superadmin',active:true,module_access_mode:'custom',store_access_mode:'all'};calls=[];handler=q=>q.endsWith('limit=1')?[{report_date:'2026-10-28'}]:q.includes('mtd_gross_revenue')?[{report_date:'2026-10-28',platform:'all',currency:'MYR',mtd_gross_revenue:'150.00',synced_at:'2026-10-29T01:00:00Z'},{report_date:'2026-10-28',platform:'Shopee',currency:'MYR',mtd_gross_revenue:'100.00',synced_at:'2026-10-29T01:00:00Z'}]:[];const response=await GET(request('?period=monthly'));assert.equal(response.status,200);const result=await response.json();assert.equal(result.period,'monthly');assert.equal(result.months.length,12);assert.equal(result.months.at(-1).all,150);assert.equal(result.months.at(-2).status,'missing');assert.ok(calls.every(q=>q.includes('tenant_id=eq.tenant-a')));});
test('invalid months fail without queries; missing data is not an error',async()=>{calls=[];assert.equal((await GET(request('?month=2026-13'))).status,400);assert.equal(calls.length,0);handler=()=>[];assert.deepEqual((await (await GET(request(''))).json()).rows,[]);});
test('currency mismatch and database failure return safe errors',async()=>{handler=q=>q.includes('order=report_date.desc')?[{report_date:'2026-10-28'}]:q.includes('currency')?[{currency:'SGD'}]:[];assert.equal((await GET(request(''))).status,503);handler=()=>{throw Error('secret-database-details')};const response=await GET(request(''));assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/secret/);});

import {JSDOM} from 'jsdom';
import React,{act} from 'react';
const componentBundle=await build({entryPoints:['app/overview-sales.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'}});
const module={exports:{}};vm.runInNewContext(componentBundle.outputFiles[0].text,{module,exports:module.exports,require,fetch:(...args)=>globalThis.fetch(...args),AbortController,console,Intl,Date});const {OverviewSales}=module.exports;
const leaderboardBundle=await build({entryPoints:['app/overview-live-leaderboard.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic'});
const leaderboardModule={exports:{}};
vm.runInNewContext(leaderboardBundle.outputFiles[0].text,{module:leaderboardModule,exports:leaderboardModule.exports,require,fetch:(...args)=>globalThis.fetch(...args),AbortController,Intl,Date});
const {OverviewLiveLeaderboard}=leaderboardModule.exports;
test('sales UI uses latest MTD snapshot, uses latest month/platform, and distinguishes loading/empty/failure',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));
 const paymentInsights=React.createElement('section',{id:'payment-gateway'},'Payment Insights');
 let resolve;globalThis.fetch=(url)=>url.includes('live-leaderboard')?Promise.resolve({ok:true,json:async()=>({status:'pending',shops:[]})}):new Promise(r=>resolve=r);
 await act(async()=>root.render(React.createElement(OverviewSales,{canView:true,paymentInsights})));
 assert.ok(document.querySelector('.overview-analysis #payment-gateway'));
 assert.match(document.body.textContent,/Loading sales/);assert.doesNotMatch(document.body.textContent,/No sales data/);
 const row=(day,mtd)=>({report_date:`2026-10-${day}`,synced_at:'2026-10-29T02:00:00Z',day_all:100,day_shopee:100,day_lazada:0,day_tiktok:null,mtd_all:mtd,mtd_shopee:mtd,mtd_lazada:0,mtd_tiktok:null,target:1000,days_remaining:3,estimated_monthly:310,sales_difference:700,daily_sales_target:233.33,target_progress_pct:30});
 await act(async()=>resolve({ok:true,json:async()=>({month:'2026-10',rows:[row('27',200),row('28',300)],sample:true})}));
 assert.equal(document.querySelector('.sales-target-card').nextElementSibling.id,'payment-gateway');
 assert.match(document.body.textContent,/Sample data/);assert.match(document.querySelector('.sales-metrics').textContent,/300.00/);assert.doesNotMatch(document.querySelector('.sales-metrics').textContent,/500.00/);
 assert.equal(document.querySelector('.sales-toolbar select'),null);assert.equal(document.querySelector('input[type=month]'),null);
 assert.match(document.querySelector('[aria-label="Daily sales chart"]').getAttribute('aria-label'),/Daily/);
 assert.match(document.querySelector('[aria-label="Selected day platform sales"]').textContent,/100.00/);
 await act(async()=>document.querySelector('.sales-day').click());
 assert.match(document.querySelector('.sales-trend h4').textContent,/27 Oct/);
 assert.match(document.querySelector('.sales-metrics').textContent,/300.00/);
 globalThis.fetch=async url=>url.includes('live-leaderboard')?{ok:true,json:async()=>({status:'pending',shops:[]})}:{ok:true,json:async()=>({period:'monthly',months:[{month:'2026-09',throughDate:'2026-09-30',all:null,shopee:null,lazada:null,tiktok:null,status:'missing'},{month:'2026-10',throughDate:'2026-10-28',all:300,shopee:300,lazada:null,tiktok:null,status:'partial'}]})};
 const mtdButton=[...document.querySelectorAll('.sales-trend-tabs button')].find(b=>b.textContent==='Month by Month');
 await act(async()=>mtdButton.click());
 assert.equal(document.querySelector('[aria-label="Month by month sales chart"]')!==null,true);
 assert.match(document.querySelector('.sales-day:not(:disabled)').getAttribute('aria-label'),/300.00/);
 assert.match(document.querySelector('[aria-label="Selected month platform sales"]').textContent,/Shopee.*Lazada.*TikTok/);
 const platform=document.querySelector('.sales-trend select');await act(async()=>{platform.value='tiktok';platform.dispatchEvent(new Event('change',{bubbles:true}));});assert.match(document.querySelector('.sales-day:not(:disabled)').getAttribute('aria-label'),/—/);
 globalThis.fetch=async url=>({ok:true,json:async()=>url.includes('live-leaderboard')?{status:'pending',shops:[]}:{month:'2026-10',rows:[],sample:false}});await act(async()=>root.render(React.createElement(OverviewSales,{refreshKey:1,canView:true})));assert.match(document.body.textContent,/No sales data/);
 globalThis.fetch=async()=>({ok:false,json:async()=>({error:'Unable to load sales.'})});await act(async()=>root.render(React.createElement(OverviewSales,{refreshKey:2,canView:true})));assert.match(document.querySelector('[role="alert"]').textContent,/Retry/);assert.doesNotMatch(document.body.textContent,/No sales data/);
 let reads=0;globalThis.fetch=async()=>{reads++;throw Error('locked must not fetch');};await act(async()=>root.render(React.createElement(OverviewSales,{canView:false})));assert.equal(reads,0);assert.match(document.body.textContent,/Sales data is restricted/);assert.doesNotMatch(document.body.textContent,/300.00|200.00/);assert.equal(document.querySelectorAll('svg[aria-label=Locked]').length,5);
 await act(async()=>root.unmount());dom.window.close();
});

test('sales endpoint rejects missing sessions and inactive members',async()=>{auth=null;calls=[];assert.equal((await GET(request(''))).status,401);auth={email:'owner@example.com'};member.active=false;assert.equal((await GET(request(''))).status,403);assert.equal(calls.length,0);member.active=true;});

test('independent leaderboard access never fetches or reveals locked company sales',async()=>{const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});for(const key of ['window','document','navigator','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});globalThis.IS_REACT_ACT_ENVIRONMENT=true;const {createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));const reads=[];globalThis.fetch=async url=>{reads.push(url);assert.ok(url.includes('live-leaderboard'));return {ok:true,json:async()=>({status:'complete',scope:'assigned',shops:[{name:'Permitted Store',rank:1,salesCents:100,observed:true}],updated:null})};};await act(async()=>root.render(React.createElement(React.Fragment,null,React.createElement(OverviewSales,{canView:false}),React.createElement(OverviewLiveLeaderboard,{canView:true}))));assert.match(document.body.textContent,/Permitted Store/);assert.match(document.body.textContent,/Your stores/);assert.match(document.body.textContent,/Sales data is restricted/);assert.equal(reads.length,1);assert.equal(document.querySelectorAll('svg[aria-label=Locked]').length,5);assert.equal(document.querySelector('[aria-label="Daily sales chart"]'),null);await act(async()=>root.unmount());dom.window.close();});
