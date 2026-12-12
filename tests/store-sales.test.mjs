import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import vm from 'node:vm';import {createRequire} from 'node:module';import {JSDOM} from 'jsdom';import React,{act} from 'react';
const compile=async path=>(await build({entryPoints:[path],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'},plugins:[{name:'mock',setup(b){b.onResolve({filter:/^server-only$/},()=>({path:'server-only',namespace:'mock'}));b.onResolve({filter:/chatgpt-auth|supabase-rest|permission-management/},a=>({path:a.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='server-only'?'':a.path.includes('chatgpt-auth')?'export const getChatGPTUser=()=>globalThis.auth();':a.path.includes('permission-management')?'export const effectivePermissionModules=(m,t,u)=>m.role==="superadmin"?["overview_store_sales"]:m.module_access_mode==="custom"&&t.every(x=>x.module_id!=="overview"||x.enabled)&&u.some(x=>x.module_id==="overview"&&x.enabled)&&u.some(x=>x.module_id==="overview_store_sales"&&x.enabled)?["overview_store_sales"]:[];':'export const supabaseRest=q=>globalThis.query(q);',loader:'js'}));}}]})).outputFiles[0].text;
const mod={module:{exports:{}},exports:{},Date,Set,Number};vm.runInNewContext(await compile('app/store-sales-model.ts'),mod);const summarize=mod.module.exports.summarizeStoreSales;
const row=(day,gross='100.10')=>({report_date:`2026-10-${day}`,marketplace:'Shopee',currency:'MYR',gross_revenue:gross,canceled_orders:1,canceled_sales:'10.10',synced_at:'2026-10-29T00:00:00Z'});
test('source sales preserved, exact cents, cancellation separate and missing days not fabricated',()=>{const s=summarize([row('01'),row('03','0.29')],'2026-10');assert.equal(s.days.length,2);assert.equal(s.days[1].mtdCents,10039);assert.equal(s.totals.salesCents,10039);assert.equal(s.totals.canceledCents,2020);assert.equal(s.complete,false);assert.equal(s.coveredDays,2);assert.equal(s.elapsedDays,3);});
test('reject duplicate canonical days, currencies, invalid money/date/counters',()=>{assert.throws(()=>summarize([row('01'),row('01')],'2026-10'));for(const patch of [{currency:'SGD'},{report_date:'2026-09-30'},{gross_revenue:null},{gross_revenue:'1.234'},{canceled_orders:-1},{report_date:'2026-10-99'},{synced_at:'bad'}])assert.throws(()=>summarize([{...row('01'),...patch}],'2026-10'));});
let actor={email:'owner@example.com'},member={id:1,tenant_id:'tenant-a',active:true,role:'superadmin',module_access_mode:'custom',store_access_mode:'all'},storeAllowed=true,assigned=true,modules=['overview','overview_store_sales'],queries=[],projectFixture=null,marketQueries=[],source=[row('01'),row('03')];
const ctx={module:{exports:{}},exports:{},require:createRequire(import.meta.url),Date,Number,Set,Response,URL,Promise,encodeURIComponent,auth:async()=>actor,query:async q=>{if(q.startsWith('customer_users'))return [member];if(q.startsWith('user_module_permissions'))return modules.map(module_id=>({module_id,enabled:true}));if(q.startsWith('tenant_module_permissions'))return [];if(q==='rpc/permission_effective_stores')return assigned?(projectFixture?.authorized??['store-a']):[];if(q==='rpc/read_store_projects')return {projects:projectFixture?.projects??[]};if(q.startsWith('tenants'))return [{active:true}];if(q.startsWith('stores?'))return storeAllowed?[{id:'store-a',name:'Store A',display_name:null,project_id:projectFixture?'project-a':null}]:[];if(q.includes('store_id=in.')){marketQueries.push(decodeURIComponent(q));return projectFixture.rows.filter(r=>decodeURIComponent(q).includes(JSON.stringify(r.store_id)));}queries.push(q);return q.includes('select=report_date&')?[{report_date:'2026-10-03'}]:source;}};
vm.runInNewContext(await compile('app/api/overview/store-sales/route.ts'),ctx);const GET=ctx.module.exports.GET;const req=q=>new Request('https://local.test/api/overview/store-sales?'+q);
test('store API denies unauthenticated, ungranted ordinary and cross-tenant store before sales reads',async()=>{queries=[];actor=null;assert.equal((await GET(req('storeId=store-a'))).status,401);actor={email:'owner@example.com'};member.role='customer';modules=['overview'];assert.equal((await GET(req('storeId=store-a'))).status,403);modules=['overview','overview_store_sales'];member.role='superadmin';storeAllowed=false;assert.equal((await GET(req('storeId=store-a'))).status,403);assert.equal(queries.length,0);storeAllowed=true;});
test('ordinary Store Daily Sales grant is immediate and remains restricted to assigned stores',async()=>{member.role='customer';member.store_access_mode='selected';modules=['overview','overview_store_sales'];assigned=true;assert.equal((await GET(req('storeId=store-a'))).status,200);assigned=false;assert.equal((await GET(req('storeId=store-a'))).status,403);assigned=true;modules=['overview'];assert.equal((await GET(req('storeId=store-a'))).status,403);modules=['overview','overview_store_sales'];member.role='superadmin';member.store_access_mode='all';});
test('store API uses canonical tenant store and own latest month; excludes company totals and raw source',async()=>{queries=[];const r=await GET(req('storeId=store-a&tenant_id=wrong'));assert.equal(r.status,200);const b=await r.json();assert.equal(b.store.id,'store-a');assert.equal(b.month,'2026-10');assert.equal(b.days.length,2);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.ok(queries.every(q=>q.includes('tenant_id=eq.tenant-a&store_id=eq.store-a')));assert.match(queries[1],/report_date=gte.2026-10-01&report_date=lt.2026-11-01&report_date=lte./);assert.doesNotMatch(queries.join(' '),/sales_overview_daily|sales_monthly_targets|bigseller_store_name|source|wrong/);assert.equal((await GET(req('storeId=all'))).status,400);assert.equal((await GET(req('storeId=store-a&month=2099-01'))).status,400);source=[row('01'),row('01')];assert.equal((await GET(req('storeId=store-a'))).status,503);source=[];const empty=await (await GET(req('storeId=store-a'))).json();assert.equal(empty.days.length,0);source=[row('01'),row('03')];});
test('store UI selected-store stale response abort, locked no-fetch, gaps, Daily/Monthly and errors',async()=>{
 const dom=new JSDOM('<div id="root"></div>');for(const k of ['window','document','navigator','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,k,{configurable:true,value:dom.window[k]});globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const m={exports:{}};vm.runInNewContext(await compile('app/overview-store-sales.tsx'),{module:m,exports:m.exports,require:createRequire(import.meta.url),Date,Intl,AbortController,fetch:(...a)=>globalThis.fetch(...a),console});const C=m.exports.OverviewStoreSales,{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));let resolveOld,reads=0;
 const result=id=>({store:{id,name:id},month:'2026-10',currency:'MYR',...summarize([row('01'),row('03','0')],'2026-10')});
 globalThis.fetch=()=>{reads++;return new Promise(r=>resolveOld=r);};await act(async()=>root.render(React.createElement(C,{storeId:'store-a',canView:true})));assert.match(document.body.textContent,/Loading store sales/);
 globalThis.fetch=async()=>({ok:true,json:async()=>result('store-b')});await act(async()=>root.render(React.createElement(C,{storeId:'store-b',canView:true})));assert.match(document.body.textContent,/Recorded Sales/);assert.match(document.body.textContent,/2\/3 days updated/);assert.equal(document.querySelectorAll('.sales-day').length,3);assert.equal(document.querySelectorAll('.sales-day:disabled').length,1);assert.match(document.querySelector('.sales-day:disabled').getAttribute('aria-label'),/No data/);await act(async()=>resolveOld({ok:true,json:async()=>result('store-a')}));assert.match(document.body.textContent,/2\/3 days updated/);await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Monthly').click());assert.match(document.body.textContent,/Cumulative gross sales/);
 const count=reads;await act(async()=>root.render(React.createElement(C,{storeId:'store-b',canView:false})));assert.equal(reads,count);assert.equal(document.querySelectorAll('[aria-label="Locked"]').length,1);assert.doesNotMatch(document.body.textContent,/100.10/);
 globalThis.fetch=async()=>({ok:false,json:async()=>({error:'Unable to load store sales.'})});await act(async()=>root.render(React.createElement(C,{storeId:'store-b',canView:true})));assert.match(document.querySelector('[role="alert"]').textContent,/Retry/);await act(async()=>root.unmount());dom.window.close();
});

test('decimal cents remain exact near safe integer limit and reject overflow',()=>{assert.equal(summarize([row('01','90071992547400.01')],'2026-10').totals.salesCents,9007199254740001);assert.throws(()=>summarize([row('01','90071992547409.92')],'2026-10'));assert.throws(()=>summarize([row('01','90071992547400.01'),row('02','100')],'2026-10'));});


test('Market Breakdown reads only enabled active authorized siblings and keeps no report distinct from zero',async()=>{
 const store=(id,serviceStatus='active')=>({id,name:id,serviceStatus});
 const country=(market,stores,enabled=true)=>({market,stores,enabled});
 projectFixture={
  authorized:['store-a','store-sg','store-th','store-ended','store-disabled'],
  projects:[{id:'project-a',markets:[
   country('MY',[store('store-a'),store('store-private')]),
   country('SG',[store('store-sg'),store('store-ended','ended')]),
   country('TH',[store('store-th')]),
   country('PH',[store('store-disabled')],false),
  ]}],
  rows:[{...row('01','0'),store_id:'store-a'},{...row('03','8.50'),store_id:'store-sg'}],
 };
 marketQueries=[];
 try{
  const response=await GET(req('storeId=store-a'));
  assert.equal(response.status,200);
  const data=await response.json();
  assert.deepEqual(data.marketBreakdown.map(({market,salesCents,status,storeCount})=>({market,salesCents,status,storeCount})),[
   {market:'MY',salesCents:0,status:'ready',storeCount:1},
   {market:'SG',salesCents:850,status:'ready',storeCount:1},
   {market:'TH',salesCents:null,status:'missing',storeCount:1},
  ]);
  assert.equal(data.marketBreakdown[0].storeDays,1);
  assert.equal(data.marketBreakdown[0].expectedStoreDays,31);
  assert.ok(marketQueries.every(query=>query.includes('tenant_id=eq.tenant-a')));
  assert.doesNotMatch(marketQueries.join(' '),/store-private|store-ended|store-disabled/);

  projectFixture.rows.push({...row('03','9.00'),store_id:'store-sg'});
  const duplicate=await (await GET(req('storeId=store-a'))).json();
  assert.equal(duplicate.marketBreakdown[1].status,'needs-review');
  assert.equal(duplicate.marketBreakdown[1].salesCents,null);

  projectFixture.authorized=['store-a'];
  marketQueries=[];
  const single=await (await GET(req('storeId=store-a'))).json();
  assert.equal(single.marketBreakdown,undefined);
  assert.equal(marketQueries.length,0);
 }finally{projectFixture=null;}
});


test('region shares use recorded sales and omit unknown or invalid denominators',()=>{
 const shares=mod.module.exports.recordedMarketShares;
 const market=(market,salesCents,status='ready')=>({market,salesCents,status});
 assert.deepEqual(Object.fromEntries(shares([
  market('MY',3),market('SG',1),market('TH',null,'missing'),market('PH',0),
 ])),{MY:75,SG:25,PH:0});
 assert.equal(shares([market('MY',0),market('SG',null,'needs-review')]).size,0);
 assert.equal(shares([market('MY',100),market('SG',-1)]).size,0);
 assert.equal(shares([market('MY',Number.MAX_SAFE_INTEGER),market('SG',1)]).size,0);
});
