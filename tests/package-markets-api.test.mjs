import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const schema=`const table=name=>new Proxy({_name:name},{get:(t,k)=>k==='_name'?t[k]:{table:name,key:k}});export const storeProjects=table('storeProjects');export const customerUsers=table('members'),packages=table('packages'),packageVersions=table('versions'),packagePrices=table('prices'),packagePlatformSkus=table('skus'),packageAuditLog=table('audit'),stores=table('stores'),userStoreAccess=table('access');`;
const routeBuild={entryPoints:['app/api/packages/route.ts'],bundle:true,write:false,platform:'node',format:'esm',packages:'external',plugins:[{name:'route-fixtures',setup(b){
 b.onResolve({filter:/\/store-access$/},()=>({path:'store-scope',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/image-drive$/},()=>({path:'image-drive',namespace:'fixture'}));
 b.onResolve({filter:/\.\/compact-read$/},()=>({path:'compact',namespace:'fixture'}));
 b.onResolve({filter:/\/deployment-isolation$/},()=>({path:"isolation",namespace:"fixture"}));b.onResolve({filter:/\/db\/schema$/},()=>({path:'schema',namespace:'fixture'}));b.onResolve({filter:/\/db$/},()=>({path:'db',namespace:'fixture'}));b.onResolve({filter:/^drizzle-orm$/},()=>({path:'drizzle',namespace:'fixture'}));b.onResolve({filter:/\/chatgpt-auth$/},()=>({path:'auth',namespace:'fixture'}));b.onResolve({filter:/\/module-access$/},()=>({path:'access',namespace:'fixture'}));b.onResolve({filter:/\.\/history-sync$/},()=>({path:'sync',namespace:'fixture'}));b.onResolve({filter:/\.\/version-change-summary$/},()=>({path:'summary',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:({'image-drive':`export const packageDriveTenant=()=>null;export const packageDriveUploadsEnabled=()=>false;`,'store-scope':`export async function dbStoreAccessIds(db,m){return new Set(globalThis.marketFixture.stores.filter(s=>s.tenantId===m.tenantId).map(s=>s.id));}`,compact:`export async function readCompactPackageRows(db,ids){const s=globalThis.marketFixture;const selected=new Set();for(const id of ids){const v=s.versions.filter(v=>v.packageId===id).toSorted((a,b)=>b.version-a.version);for(const row of [v[0],v.find(v=>v.sheetSyncStatus==='synced'),v[0]?.calculatorSettings?._packageEnded===true?v[1]:null])if(row)selected.add(row.id);}return [s.versions.filter(v=>ids.includes(v.packageId)&&selected.has(v.id)).toSorted((a,b)=>b.version-a.version),s.prices.filter(p=>ids.includes(p.packageId)&&selected.has(p.versionId)).toSorted((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))),s.skus.filter(p=>ids.includes(p.packageId)&&selected.has(p.versionId))];}`,isolation:`export const deploymentTarget=()=>globalThis.marketFixture?.environment??"local";`,schema,db:`export const getDb=async()=>globalThis.marketFixture.db;`,auth:`export const getChatGPTUser=async()=>globalThis.marketFixture.actor;`,access:`export const canAccessModule=async(db,m)=>m.active&&globalThis.marketFixture.moduleAllowed;export const canAccessStore=async(db,m,id)=>m.active&&globalThis.marketFixture.stores.some(s=>s.id===id&&s.tenantId===m.tenantId);`,drizzle:`export const sql=(chunks,...values)=>({chunks:[...chunks],values});sql.join=(values)=>({values});export const eq=(c,v)=>r=>r[c.key]===v;export const lt=(c,v)=>r=>r[c.key]<v;export const isNull=c=>r=>r[c.key]==null;export const and=(...f)=>r=>f.every(x=>x(r));export const inArray=(c,v)=>r=>v.includes(r[c.key]);export const desc=c=>({column:c,direction:-1});`,sync:`export async function syncHistoryToGoogleSheet(payload){const s=globalThis.marketFixture;s.deliveries.push(payload);const delivery=s.deliveries.length;if(s.syncGate)await s.syncGate;return (s.syncFailure===true||s.syncFailure===delivery)?{status:'failed',reason:'Test outage'}:{status:'synced'};}`,summary:`export const versionChangeSummary=async()=> 'Package update';`})[path]}));
}}]};
const built=await build(routeBuild);
const inventoryBuilt=await build({...routeBuild,entryPoints:['app/api/inventory-skus/route.ts']});
const {GET:inventoryGET,PATCH:inventoryPATCH}=await import(`data:text/javascript;base64,${Buffer.from(inventoryBuilt.outputFiles[0].text).toString('base64')}`);
const {POST,GET,PATCH,DELETE}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const routeModule=async path=>{const b=await build({...routeBuild,entryPoints:[path]});return import(`data:text/javascript;base64,${Buffer.from(b.outputFiles[0].text).toString('base64')}`);};
const {POST:exportPOST}=await routeModule('app/api/calculator-exports/route.ts');
const {POST:reviewPOST}=await routeModule('app/api/package-batch-review/route.ts');
function fixture(market='TH'){
 const state={actor:{email:'admin@example.test'},moduleAllowed:true,members:[{id:1,email:'admin@example.test',tenantId:'tenant',role:'superadmin',active:true,storeAccessMode:'all',moduleAccessMode:'role_default'}],stores:[{id:'store',tenantId:'tenant',name:'Test store',displayName:'Test store',platform:`Shopee ${market}`}],packages:[],versions:[],prices:[],skus:[],audit:[],access:[],deliveries:[],inventory:[],exports:[],catalogChanges:[]};
 let queue=Promise.resolve();
 const db={async execute(query){const text=query.chunks?.join('')??'',v=query.values;if(text.includes('pg_advisory_xact_lock'))return [];if(text.startsWith('insert into public.calculator_export_snapshots')){const [id,tenant_id,store_id,actor,request_id,payload_hash,payload]=v;if(!state.exports.some(e=>e.tenant_id===tenant_id&&e.request_id===request_id))state.exports.push({id,tenant_id,store_id,actor,request_id,payload_hash,payload:JSON.parse(payload),created_at:new Date().toISOString()});return [];}
if(text.includes('from public.calculator_export_snapshots'))return state.exports.filter(e=>text.includes('where id=')?e.id===v[0]&&e.tenant_id===v[1]&&e.store_id===v[2]:e.tenant_id===v[0]&&e.request_id===v[1]);
if(text.startsWith('select actor,payload_hash,after_value'))return state.catalogChanges.filter(e=>e.tenant_id===v[0]&&e.request_id===v[1]);
if(text.startsWith('select id from public.inventory_skus'))return state.inventory.filter(e=>e.tenant_id===v[0]&&e.store_id===v[1]&&e.sku.trim().toLowerCase()===v[2]&&e.id!==v[3]);
if(text.startsWith('select id,sku,name')&&text.includes('for update'))return state.inventory.filter(e=>e.id===v[0]&&e.tenant_id===v[1]&&e.store_id===v[2]&&e.active).map(e=>structuredClone(e));
if(text.startsWith('update public.inventory_skus')){state.inventory.filter(e=>e.id===v[2]&&e.tenant_id===v[3]&&e.store_id===v[4]).forEach(e=>Object.assign(e,{sku:v[0],name:v[1]}));return [];}
if(text.startsWith('insert into public.inventory_sku_changes')){if(state.failAudit)throw Error('Simulated audit failure');const [id,tenant_id,store_id,catalog_id,actor,request_id,payload_hash,before,after]=v;state.catalogChanges.push({id,tenant_id,store_id,catalog_id,actor,request_id,payload_hash,before_value:JSON.parse(before),after_value:JSON.parse(after)});return [];}
if(text.startsWith('select sku,name,store_id')){const keys=v[2].values.map(x=>x.values[0]);return state.inventory.filter(p=>p.tenant_id===v[0]&&p.store_id===v[1]&&keys.includes(p.sku.trim().toLowerCase()));}if(text.startsWith('insert into public.inventory_skus')){const [id,tenant_id,store_id,sku,name,source]=v;state.inventory.push({id,tenant_id,store_id,sku,name,source,active:true});return [];}if(text.startsWith('select store_id,id,sku,name from')){const stores=v[1].values.map(x=>x.values[0]);return state.inventory.filter(p=>p.tenant_id===v[0]&&stores.includes(p.store_id)&&p.active);}if(text.startsWith('select id,sku,name from')||text.startsWith('select sku,name from')){return state.inventory.filter(p=>p.tenant_id===v[0]&&p.store_id===v[1]&&p.active).map(({sku,name})=>({sku,name}));}throw Error('Unexpected SQL in fixture');},select(){let table,filter=()=>true,limit=Infinity,orders=[];const q={from(t){table=t._name;return q;},where(f){filter=f;return q;},innerJoin(){return q;},leftJoin(){return q;},orderBy(...o){orders=o;return q;},for(){return q;},limit(n){limit=n;return q;},then(resolve,reject){let rows=state[table].filter(filter);for(const order of orders.toReversed())rows=rows.toSorted((a,b)=>((a[order.column.key]??'')>(b[order.column.key]??'')?1:(a[order.column.key]??'')<(b[order.column.key]??'')?-1:0)*order.direction);const result=rows.slice(0,limit);if(table==='packages'&&state.afterPackageLookup){const hook=state.afterPackageLookup;state.afterPackageLookup=null;hook();}return Promise.resolve(result).then(resolve,reject);}};return q;},insert(t){if(t._name==='versions'&&state.failVersion)throw Error('Simulated version write failure');return {values(values){const rows=(Array.isArray(values)?values:[values]).map(row=>({createdAt:new Date().toISOString(),...(t._name==='packages'?{deletedAt:null}:{}),...structuredClone(row)}));let applied=false;const apply=()=>{if(!applied){state[t._name].push(...rows);applied=true;}return rows;};return {returning:()=>Promise.resolve(apply()),then:(yes,no)=>Promise.resolve(apply()).then(yes,no)};}};},update(t){return {set(values){return {where(filter){state[t._name].filter(filter).forEach(row=>Object.assign(row,structuredClone(values)));return Promise.resolve([]);}};}};},async transaction(fn){const wait=queue;let release;queue=new Promise(r=>release=r);await wait;const before=structuredClone({...state,db:undefined,syncGate:undefined});try{return await fn(db);}catch(error){Object.assign(state,before);state.db=db;throw error;}finally{release();}}};state.db=db;globalThis.marketFixture=state;return state;
}
const payload=(markets=['TH'])=>({mode:'draft',storeId:'store',name:'TH/PH test',markets,platforms:[{platform:'Shopee',packageSku:'TEST-SKU'}],components:[{inventorySku:'ITEM',name:'Item',quantity:1,kind:'product'}],priceSchedules:markets.flatMap(market=>['non_campaign','campaign'].map(priceType=>({market,priceType,promotionType:'custom',originalPrice:'123.45',sellingPrice:'99.99',effectiveFrom:'2026-01-01',effectiveTo:'2030-12-31'})))});
const request=body=>new Request('https://test.local/api/packages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const read=async()=>{const response=await GET(new Request('https://test.local/api/packages?storeId=store'));assert.equal(response.status,200);return (await response.json()).packages;};
const patch=body=>PATCH(request(body));
process.env.GOOGLE_SHEETS_HISTORY_WEBHOOK_URL='https://history.test';process.env.GOOGLE_SHEETS_HISTORY_SECRET='test';

test('Bulk restore is scoped, atomic, and replay-safe for Managers and Super Admins',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-01T02:00:00Z')});
 const state=fixture('MY');
 state.environment='staging';
 state.stores.push({...state.stores[0],id:'second-store'});
 const base=payload(['MY']);
 const ids=[];
 for (const [index,storeId] of ['store','second-store'].entries()) {
  const created=await POST(request({...base,mode:'publish',storeId,platforms:[{platform:'Shopee',packageSku:'SKU-'+index}],
   priceSchedules:base.priceSchedules.map(row=>({...row,effectiveFrom:'2027-01-01',effectiveTo:'2027-01-31'}))}));
  assert.equal(created.status,201,await created.clone().text());
  ids.push((await created.json()).packageId);
 }
 const [first,last]=[...ids].sort();
 const targets=[last,first].map(packageId=>({packageId,expectedVersion:1}));
 const body={action:'restore-batch',targets};
 const original=structuredClone({versions:state.versions,prices:state.prices,skus:state.skus,audit:state.audit});
 const deliveryCount=state.deliveries.length;
 state.members[0].role='customer';
 assert.equal((await patch(body)).status,403);
 state.members[0].role='manager';
 state.moduleAllowed=false;
 assert.equal((await patch(body)).status,403);
 state.moduleAllowed=true;
 assert.equal((await patch({...body,targets:[targets[0],targets[0]]})).status,400);
 const inaccessible=state.stores.find(store=>store.id===state.packages.find(row=>row.id===last).storeId);
 inaccessible.tenantId='unauthorized-tenant';
 assert.equal((await patch(body)).status,404);
 state.stores.find(store=>store.id===inaccessible.id).tenantId='tenant';
 const stale=await patch({...body,targets:[{packageId:last,expectedVersion:2},targets[1]]});
 assert.equal(stale.status,409);
 assert.equal((await stale.json()).failedPackageId,last);
 assert.deepEqual({versions:state.versions,prices:state.prices,skus:state.skus,audit:state.audit},original);
 const manager=await patch(body);
 assert.equal(manager.status,200,await manager.clone().text());
 assert.equal((await manager.json()).packageCount,2);
 assert.ok(state.packages.every(row=>row.status==='draft'));
 assert.ok(state.versions.filter(row=>row.version===2).every(row=>row.sheetSyncStatus==='not_sent'));
 assert.deepEqual(state.versions.slice(0,2),original.versions);
 assert.deepEqual(state.prices.slice(0,original.prices.length),original.prices);
 assert.deepEqual(state.skus.slice(0,original.skus.length),original.skus);
 state.members[0].role='superadmin';
 assert.equal((await patch({...body,targets:[...targets].reverse()})).status,200);
 assert.equal(state.versions.length,4);
 assert.equal(state.audit.filter(row=>row.action==='restored_draft').length,2);
 assert.equal(state.deliveries.length,deliveryCount);
});

test('Moved drafts return to their original editing mode with their price, SKU and image source lineage',async()=>{
 const state=fixture('MY');
 state.environment='staging';
 const base=payload(['MY']);
 const plain=await POST(request(base));
 const {packageId:ordinaryId}=await plain.json();
 const published=await POST(request({...base,mode:'publish',platforms:[{platform:'Shopee',packageSku:'ENDING'}]}));
 const {packageId:restoredId}=await published.json();
 assert.equal((await patch({packageId:restoredId,action:'end',expectedVersion:1})).status,200);
 assert.equal((await patch({packageId:restoredId,action:'restore',expectedVersion:2})).status,200);
 const before=structuredClone(state.versions);
 const deliveries=state.deliveries.length;
 const targets=[{packageId:ordinaryId,expectedVersion:1},{packageId:restoredId,expectedVersion:3}];
 state.members[0].role='manager';
 const move={action:'expire-drafts',targets};
 const moved=await patch(move);
 assert.equal(moved.status,200,await moved.clone().text());
 assert.equal((await patch(move)).status,200);
 const marked=await read();
 assert.ok(marked.every(item=>item.status==='expired'&&item.draftMovedToExpired&&item.sheetSyncStatus==='not_sent'));
 assert.equal((await patch({action:'publish',packageId:ordinaryId})).status,409);
 const calculator=await GET(new Request('https://test.local/api/packages?storeId=store&compact=1&purpose=calculator-reprice'));
 assert.deepEqual((await calculator.json()).packages,[]);
 const restore={action:'restore-batch',targets:marked.map(item=>({packageId:item.id,expectedVersion:item.version}))};
 assert.equal((await patch(restore)).status,200);
 assert.equal((await patch(restore)).status,200);
 const reopened=await read();
 assert.ok(reopened.every(item=>item.status==='draft'&&!item.draftMovedToExpired));
 assert.equal(reopened.find(item=>item.id===ordinaryId).restoreDraft,undefined);
 assert.deepEqual(reopened.find(item=>item.id===restoredId).restoreDraft,{expiredVersion:2,sourceVersion:1,datesSet:false});
 for(const item of reopened){
  const latest=state.versions.find(version=>version.packageId===item.id&&version.version===item.version);
  const original=before.filter(version=>version.packageId===item.id).at(-1);
  assert.ok(latest.calculatorSettings._packageDraftImageVersions.includes(original.id));
  assert.deepEqual(latest.components,original.components);
  assert.equal(item.priceSchedules[0].sellingPrice,99.99);
 }
 assert.equal(state.versions.length,before.length+4);
 assert.deepEqual(state.versions.slice(0,before.length),before);
 assert.equal(state.deliveries.length,deliveries);
});

test('Clients can confirm ordinary draft expiry within their store scope and staff alone can restore it',async()=>{
 const state=fixture('MY');
 state.environment='staging';
 state.stores.push({...state.stores[0],id:'outside-store'});
 const base=payload(['MY']);
 const ordinaryId='10000000-0000-4000-8000-000000000001';
 const publishedId='20000000-0000-4000-8000-000000000002';
 const outsideId='30000000-0000-4000-8000-000000000003';
 assert.equal((await POST(request({...base,clientRequestId:ordinaryId}))).status,201);
 assert.equal((await POST(request({...base,clientRequestId:publishedId,mode:'publish',platforms:[{platform:'Shopee',packageSku:'RESTORE-MODE'}]}))).status,201);
 assert.equal((await POST(request({...base,clientRequestId:outsideId,storeId:'outside-store'}))).status,201);
 assert.equal((await patch({action:'end',packageId:publishedId,expectedVersion:1})).status,200);
 assert.equal((await patch({action:'restore',packageId:publishedId,expectedVersion:2})).status,200);
 state.stores.find(s=>s.id==='outside-store').tenantId='outside-tenant';
 state.members[0].role='customer';
 const list=await GET(new Request('https://test.local/api/packages?storeId=store&compact=1'));
 assert.deepEqual(await list.json().then(data=>[data.canExpireDrafts,data.canRestore,data.canExportKits]),[true,false,false]);
 const original={versions:state.versions.length,audit:state.audit.length,deliveries:state.deliveries.length};
 const ordinaryTarget={packageId:ordinaryId,expectedVersion:1};
 const action={action:'expire-drafts',targets:[ordinaryTarget]};
 for(const confirmed of [undefined,false,'true']){
  assert.equal((await patch({...action,confirmed})).status,400);
 }
 state.moduleAllowed=false;
 assert.equal((await patch({...action,confirmed:true})).status,403);
 state.moduleAllowed=true;
 const restricted=await patch({...action,confirmed:true,targets:[ordinaryTarget,{packageId:publishedId,expectedVersion:3}]});
 assert.equal(restricted.status,403);
 assert.equal((await restricted.json()).failedPackageId,publishedId);
 const outOfScope=await patch({...action,confirmed:true,targets:[ordinaryTarget,{packageId:outsideId,expectedVersion:1}]});
 assert.equal(outOfScope.status,404);
 assert.equal(state.versions.length,original.versions);
 assert.equal(state.audit.length,original.audit);
 assert.ok(state.packages.every(item=>item.status==='draft'));
 const result=await patch({...action,confirmed:true});
 assert.equal(result.status,200,await result.clone().text());
 assert.equal((await patch({...action,confirmed:true})).status,200);
 const moved=(await read()).find(item=>item.id===ordinaryId);
 assert.equal(moved.status,'expired');
 assert.equal(moved.draftMovedToExpired,true);
 assert.equal(state.versions.length,original.versions+1);
 assert.equal(state.deliveries.length,original.deliveries);
 assert.equal((await patch({action:'restore',packageId:ordinaryId,expectedVersion:2})).status,403);
 assert.equal((await patch({action:'restore-batch',targets:[{packageId:ordinaryId,expectedVersion:2}]})).status,403);
 state.members[0].role='manager';
 assert.equal((await patch({action:'restore-batch',targets:[{packageId:ordinaryId,expectedVersion:2}]})).status,200);
 assert.equal((await read()).find(item=>item.id===ordinaryId).status,'draft');
});

test('An ordinary Draft cannot be edited or moved to Expired while its Sheet write is in flight',async()=>{
 const state=fixture('MY');
 const base=payload(['MY']);
 const created=await POST(request(base));
 const {packageId}=await created.json();
 let finish;
 state.syncGate=new Promise(resolve=>{finish=resolve;});
 const pending=patch({packageId,action:'publish',expectedVersion:1});
 try {
  for(let i=0;i<20&&!state.deliveries.length;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.deliveries.length,1);
  assert.equal((await patch({action:'expire-drafts',targets:[{packageId,expectedVersion:1}]})).status,409);
  assert.equal((await patch({packageId,action:'publish',expectedVersion:1})).status,409);
  assert.equal((await POST(request({...base,packageId,expectedVersion:1}))).status,409);
  assert.equal((await DELETE(request({packageId}))).status,409);
  assert.equal(state.versions.length,1);
 } finally {
  finish();
 }
 assert.equal((await pending).status,200);
 assert.equal(state.deliveries.length,1);
 assert.equal(state.versions[0].sheetSyncStatus,'synced');
});

test('Manager restores a naturally expired package in place, locks its details and publishes only after new dates are saved',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2020-02-01T02:00:00Z')});
 const state=fixture('MY');
 state.environment='staging';
 const initial={...payload(['MY']),mode:'publish',priceSchedules:payload(['MY']).priceSchedules.map(row=>({
  ...row,effectiveFrom:'2020-01-01',effectiveTo:'2020-01-31',
 }))};
 const created=await POST(request(initial));
 assert.equal(created.status,201);
 const {packageId}=await created.json();
 state.packages[0].status='active';
 const original=structuredClone({version:state.versions[0],prices:state.prices,skus:state.skus});
 state.members[0].role='customer';
 const restore={packageId,action:'restore',expectedVersion:1};
 assert.equal((await patch(restore)).status,403);
 assert.equal(state.versions.length,1);
 state.members[0].role='manager';
 const readList=await GET(new Request('https://test.local/api/packages?storeId=store&compact=1'));
 assert.equal((await readList.json()).canRestore,true);
 const [first,duplicate]=await Promise.all([patch(restore),patch(restore)]);
 assert.equal(first.status,200,await first.clone().text());
 assert.equal(duplicate.status,200,await duplicate.clone().text());
 assert.equal((await duplicate.json()).duplicate,true);
 assert.equal(state.packages.length,1);
 assert.equal(state.packages[0].status,'draft');
 assert.equal(state.versions.length,2);
 assert.equal(state.versions[1].sheetSyncStatus,'not_sent');
 assert.deepEqual(state.versions[1].components,original.version.components);
 assert.equal(state.skus.at(-1).packageSku,original.skus[0].packageSku);
 assert.equal(state.deliveries.length,0);
 const [draft]=await read();
 assert.deepEqual(draft.restoreDraft,{expiredVersion:1,sourceVersion:1,datesSet:false});
 assert.equal((await patch({packageId,action:'publish',expectedVersion:2})).status,409);
 assert.equal((await POST(request({...payload(['MY']),packageId,expectedVersion:2,name:'Unauthorized change'}))).status,409);
 state.members[0].role='superadmin';
 assert.equal((await DELETE(request({packageId}))).status,409);
 state.members[0].role='manager';
 const dateBody={packageId,action:'restore-dates',expectedVersion:2,dates:draft.priceSchedules.map(row=>({
  id:row.id,effectiveFrom:row.effectiveFrom,effectiveTo:row.priceType==='non_campaign'?'2020-02-28':row.effectiveTo,
  sellingPrice:1,packageSku:'NEW-SKU',
 }))};
 const locked=await patch({...dateBody,dates:dateBody.dates.map(row=>row.id===draft.priceSchedules.find(p=>p.priceType==='non_campaign').id
  ? {...row,effectiveFrom:'2020-02-01'} : row)});
 assert.equal(locked.status,400);
 assert.match((await locked.json()).error,/original Normal start date/);
 assert.equal((await patch({...dateBody,dates:dateBody.dates.map(row=>({...row,effectiveTo:'2020-02-30'}))})).status,400);
 state.failVersion=true;
 assert.equal((await patch(dateBody)).status,500);
 assert.equal(state.versions.length,2);
 assert.equal(state.packages[0].status,'draft');
 state.failVersion=false;
 const dateSave=await patch(dateBody);
 assert.equal(dateSave.status,200,await dateSave.clone().text());
 assert.equal((await patch(dateBody)).status,409);
 assert.equal(state.deliveries.length,0);
 assert.equal((await read())[0].restoreDraft.datesSet,true);
 assert.equal(state.versions[2].effectiveFrom,original.version.effectiveFrom);
 assert.deepEqual(state.versions[0],original.version);
 assert.deepEqual(state.prices.slice(0,original.prices.length),original.prices);
 assert.deepEqual(state.prices.filter(p=>p.versionId===state.versions[2].id).map(p=>[p.originalPrice,p.sellingPrice]),[[12345,9999],[12345,9999]]);
 assert.equal(state.skus.at(-1).packageSku,'TEST-SKU');
 state.members[0].role='customer';
 assert.equal((await patch({packageId,action:'publish',expectedVersion:3})).status,403);
 state.members[0].role='manager';
 const published=await patch({packageId,action:'publish',expectedVersion:3});
 assert.equal(published.status,200,await published.clone().text());
 assert.equal(state.packages[0].status,'active');
 assert.equal(state.versions[2].sheetSyncStatus,'synced');
 assert.equal(state.deliveries.length,1);
 assert.equal(state.deliveries[0].changeId,packageId+'-v3');
 assert.equal((await read())[0].restoreDraft,undefined);
});

test('manual End keeps its historical version and restore uses the preceding published schedule',async()=>{
 const state=fixture('MY');
 state.environment='staging';
 const created=await POST(request({...payload(['MY']),mode:'publish'}));
 assert.equal(created.status,201);
 const {packageId}=await created.json();
 assert.equal((await patch({packageId,action:'restore',expectedVersion:1})).status,409);
 assert.equal((await patch({packageId,action:'end',expectedVersion:1})).status,200);
 const ended=structuredClone(state.versions[1]);
 assert.equal(ended.calculatorSettings._packageEnded,true);
 const count=state.deliveries.length;
 const restored=await patch({packageId,action:'restore',expectedVersion:2});
 assert.equal(restored.status,200,await restored.clone().text());
 assert.deepEqual(state.versions[1],ended);
 assert.equal(state.deliveries.length,count);
 assert.equal(state.versions[2].effectiveTo,'2030-12-31');
 assert.deepEqual(state.versions[2].calculatorSettings._packageRestore,{expiredVersion:2,sourceVersion:1,datesSet:false});
 assert.ok(state.prices.filter(row=>row.versionId===state.versions[2].id).every(row=>row.effectiveTo==='2030-12-31'));
});

test('restored shared calendars stay aligned and an expired failed publish can get a new draft version',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-01-01T02:00:00Z')});
 const state=fixture('MY');
 state.environment='staging';
 const initial=payload(['MY','SG']);
 const created=await POST(request({...initial,mode:'publish',priceSchedules:initial.priceSchedules.map(row=>({
  ...row,effectiveFrom:'2026-12-01',effectiveTo:'2026-12-31',
 }))}));
 assert.equal(created.status,201);
 const {packageId}=await created.json();
 const restore=await patch({packageId,action:'restore',expectedVersion:1});
 assert.equal(restore.status,200,await restore.clone().text());
 const [draft]=await read();
 const dates=draft.priceSchedules.map(row=>({
  id:row.id,effectiveFrom:row.priceType==='non_campaign'?row.effectiveFrom:'2027-01-02',effectiveTo:'2027-01-05',
 }));
 const wrong=dates.map(row=>row.id===draft.priceSchedules.find(row=>row.market==='SG'&&row.priceType==='non_campaign').id
  ? {...row,effectiveTo:'2027-01-03'} : row);
 const rejected=await patch({packageId,action:'restore-dates',expectedVersion:2,dates:wrong});
 assert.equal(rejected.status,400);
 assert.match((await rejected.json()).error,/shared selling dates/);
 assert.equal(state.versions.length,2);
 assert.equal((await patch({packageId,action:'restore-dates',expectedVersion:2,dates})).status,200);
 const failed=state.versions[2];
 failed.sheetSyncStatus='pending';
 failed.calculatorSettings._packageRestore.publishingAt=new Date().toISOString();
 assert.equal((await patch({packageId,action:'publish',expectedVersion:3})).status,409);
 assert.equal(state.deliveries.length,0);
 failed.sheetSyncStatus='failed';
 assert.equal((await read())[0].restoreDatesEditable,false);
 t.mock.timers.setTime(Date.parse('2027-01-06T02:00:00Z'));
 const [latest]=await read();
 assert.equal(latest.restoreDatesEditable,true);
 const newDates=latest.priceSchedules.map(row=>({
  id:row.id,effectiveFrom:row.priceType==='non_campaign'?row.effectiveFrom:'2027-01-07',effectiveTo:'2027-01-10',
 }));
 assert.equal((await patch({packageId,action:'restore-dates',expectedVersion:3,dates:newDates})).status,200);
 assert.equal(state.versions[2].sheetSyncStatus,'failed');
 assert.equal(state.versions[3].sheetSyncStatus,'not_sent');
 assert.equal((await patch({packageId,action:'publish',expectedVersion:4})).status,200);
 assert.equal(state.deliveries[0].changeId,packageId+'-v4');
});

test('Monthly restore keeps its original start and extends through month boundaries or becomes Long Term',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-01T02:00:00Z')});
 const state=fixture('MY');
 state.environment='staging';
 const template=payload(['MY','SG']);
 const initial={...template,mode:'publish',priceSchedules:template.priceSchedules.flatMap(row=>row.priceType==='non_campaign'?[
  {...row,promotionType:'monthly',effectiveFrom:'2026-12-01',effectiveTo:'2026-12-31',sellingPrice:'98.99'},
  {...row,promotionType:'monthly',effectiveFrom:'2027-01-01',effectiveTo:'2027-01-31'},
 ]:[{...row,effectiveFrom:'2027-01-24',effectiveTo:'2027-01-25',sellingPrice:'89.99'}])};
 const created=await POST(request(initial));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const source=structuredClone(state.prices);
 assert.equal((await patch({packageId,action:'restore',expectedVersion:1})).status,200);
 const [draft]=await read();
 const dates=draft.priceSchedules.map(row=>({id:row.id,effectiveFrom:row.effectiveFrom,
  effectiveTo:row.effectiveFrom==='2027-01-01'?'2027-03-15':row.effectiveTo}));
 const extended=await patch({packageId,action:'restore-dates',expectedVersion:2,dates});
 assert.equal(extended.status,200,await extended.clone().text());
 const [extension]=await read();
 assert.deepEqual(extension.priceSchedules.filter(row=>row.market==='MY'&&row.priceType==='non_campaign').map(row=>[
  row.effectiveFrom,row.effectiveTo,row.sellingPrice,
 ]),[['2026-12-01','2026-12-31',98.99],['2027-01-01','2027-01-31',99.99],['2027-02-01','2027-02-28',99.99],['2027-03-01','2027-03-15',99.99]]);
 assert.equal(extension.restoreDateSchedules.length,6);
 const shorten=extension.restoreDateSchedules.map(({id,effectiveFrom,effectiveTo})=>({
  id,effectiveFrom,effectiveTo:effectiveFrom==='2027-01-01'?'2027-02-15':effectiveTo,
 }));
 assert.equal((await patch({packageId,action:'restore-dates',expectedVersion:3,dates:shorten})).status,200);
 const [shortened]=await read();
 assert.equal(shortened.effectiveTo,'2027-02-15');
 const convertDates=shortened.restoreDateSchedules.map(({id,effectiveFrom,effectiveTo})=>({
  id,effectiveFrom,effectiveTo:effectiveFrom==='2027-01-01'?null:effectiveTo,
 }));
 const convert={packageId,action:'restore-dates',expectedVersion:4,dates:convertDates};
 assert.equal((await patch(convert)).status,400);
 assert.equal((await patch({...convert,setLongTerm:true,dates:convertDates.map(row=>
  row.effectiveFrom==='2027-01-24'?{...row,effectiveTo:null}:row)})).status,400);
 const converted=await patch({...convert,setLongTerm:true});
 assert.equal(converted.status,200,await converted.clone().text());
 const [ongoing]=await read();
 assert.equal(ongoing.durationType,'long_term');
 assert.equal(ongoing.effectiveFrom,state.versions[0].effectiveFrom);
 assert.equal(ongoing.effectiveTo,null);
 assert.equal(ongoing.promotionType,'custom');
 assert.equal(state.versions.at(-1).calculatorSettings._longTermLifecycle,true);
 assert.deepEqual(ongoing.priceSchedules.filter(row=>row.market==='SG').map(row=>[row.priceType,row.effectiveFrom,row.effectiveTo,row.sellingPrice]),[
  ['non_campaign','2026-12-01','2026-12-31',98.99],
  ['non_campaign','2027-01-01',null,99.99],
  ['campaign','2027-01-24','2027-01-25',89.99],
 ]);
 assert.deepEqual(state.prices.slice(0,source.length),source);
 assert.equal(state.skus.at(-1).packageSku,'TEST-SKU');
 assert.equal(state.deliveries.length,0);
 assert.equal((await patch({packageId,action:'publish',expectedVersion:5})).status,200);
 t.mock.timers.setTime(Date.parse('2028-08-01T02:00:00Z'));
 const [published]=await read();
 assert.equal(published.status,'active');
 const edit=await POST(request({...initial,packageId,expectedVersion:5,longTerm:true,priceSchedules:published.priceSchedules
  .filter(row=>row.priceType==='campaign'||row.effectiveTo===null)}));
 assert.equal(edit.status,201,await edit.clone().text());
 const [edited]=await read();
 const periods=rows=>rows.map(row=>[row.market,row.priceType,row.effectiveFrom,row.effectiveTo,row.originalPrice,row.sellingPrice].join('|')).sort();
 assert.deepEqual(periods(edited.priceSchedules),periods(published.priceSchedules));
 assert.equal(edited.effectiveFrom,published.effectiveFrom);
});

test('Restored Campaign checkboxes extend preset dates with saved prices and keep old and custom periods',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-01T02:00:00Z')});
 const state=fixture('MY');
 state.environment='staging';
 const base=payload(['MY','SG']);
 const initial={...base,mode:'publish',priceSchedules:base.priceSchedules.flatMap(row=>row.priceType==='non_campaign'?
  [{...row,promotionType:'monthly',effectiveFrom:'2027-01-01',effectiveTo:'2027-01-31'}]:[
   {...row,effectiveFrom:'2027-01-24',effectiveTo:'2027-01-25',sellingPrice:row.market==='MY'?'89':'88'},
   {...row,effectiveFrom:'2027-01-27',effectiveTo:'2027-01-27',sellingPrice:'87'},
  ])};
 const created=await POST(request(initial));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 assert.equal((await patch({packageId,action:'restore',expectedVersion:1})).status,200);
 const draft=(await read())[0];
 const dates=draft.priceSchedules.map(row=>({id:row.id,effectiveFrom:row.effectiveFrom,effectiveTo:
  row.priceType==='non_campaign'?'2027-02-28':row.effectiveTo}));
 const input={packageId,action:'restore-dates',expectedVersion:2,dates};
 assert.equal((await patch({...input,campaignChoices:[{month:'2027-02',event:'mid_month',selected:true}]})).status,400);
 const relabelled=dates.map(row=>row.effectiveFrom==='2027-01-27'?
  {...row,effectiveFrom:'2027-02-14',effectiveTo:'2027-02-15'}:row);
 assert.equal((await patch({...input,dates:relabelled,campaignChoices:[{month:'2027-02',event:'mid_month',selected:false}]})).status,400);
 const saved=await patch({...input,campaignChoices:[{month:'2027-02',event:'payday',selected:true}]});
 assert.equal(saved.status,200,await saved.clone().text());
 const extended=(await read())[0];
 assert.deepEqual(extended.priceSchedules.filter(row=>row.effectiveFrom==='2027-02-24').map(row=>[row.market,row.effectiveTo,row.sellingPrice]),[
  ['MY','2027-02-25',89],['SG','2027-02-25',88],
 ]);
 assert.equal(extended.priceSchedules.filter(row=>row.effectiveFrom==='2027-01-27').length,2);
 const removed=await patch({...input,expectedVersion:3,dates:extended.restoreDateSchedules,campaignChoices:[{month:'2027-02',event:'payday',selected:false}]});
 assert.equal(removed.status,200,await removed.clone().text());
 const latest=(await read())[0];
 assert.equal(latest.priceSchedules.filter(row=>row.priceType==='campaign').length,4);
 assert.equal(extended.priceSchedules.filter(row=>row.priceType==='campaign').length,6);
 assert.equal(state.deliveries.length,0);
});

test('TH/PH save cents, read and edit immutable versions; draft emits no Sheet, publish and End remain idempotent',async()=>{
 for(const [market,currency] of [['TH','THB'],['PH','PHP']]){
  const state=fixture(market);let response=await POST(request(payload([market])));assert.equal(response.status,201,JSON.stringify(await response.clone().json()));let created=await response.json();assert.equal(state.deliveries.length,0);assert.equal(state.prices[0].currency,currency);assert.equal(state.prices[0].originalPrice,12345);assert.equal(state.prices[0].sellingPrice,9999);
  let rows=await read();assert.equal(rows[0].priceSchedules[0].market,market);assert.equal(rows[0].priceSchedules[0].sellingPrice,99.99);
  response=await POST(request({...payload([market]),packageId:created.packageId,expectedVersion:1,name:'Edited',priceSchedules:payload([market]).priceSchedules.map(price=>({...price,sellingPrice:'88.88'}))}));assert.equal(response.status,201);assert.equal(state.versions.length,2);assert.equal(state.prices.find(price=>price.versionId===state.versions[0].id).sellingPrice,9999);assert.equal(state.deliveries.length,0);
  response=await patch({action:'publish',packageId:created.packageId});assert.equal(response.status,200,JSON.stringify(await response.clone().json()));assert.equal(state.deliveries.length,1);assert.match(state.deliveries[0].promotionType,new RegExp(market+' Campaign'));assert.equal(state.deliveries[0].changeId,created.packageId+'-v2');
  rows=await read();assert.equal(rows[0].history.length,2);assert.equal(rows[0].history[0].priceSchedules[0].market,market);assert.equal(rows[0].priceSchedules[0].sellingPrice,88.88);
  response=await patch({action:'end',packageId:created.packageId,expectedVersion:2});assert.equal(response.status,200,JSON.stringify(await response.clone().json()));assert.equal(state.versions.length,3);assert.equal(state.deliveries.at(-1).action,'Package Ended');assert.match(state.versions.at(-1).changeNote,new RegExp(market==='TH'?'Thailand':'Philippines'));
  assert.equal((await patch({action:'end',packageId:created.packageId,expectedVersion:2})).status,200);assert.equal(state.versions.length,3);assert.equal(state.deliveries.length,2);
 }
});
test('mixed MY SG TH PH preserve currencies and shared dates; invalid or divergent markets cannot mutate',async()=>{
 const state=fixture();const body=payload(['MY','SG','TH','PH']);assert.equal((await POST(request(body))).status,201);assert.deepEqual([...new Set(state.prices.map(price=>price.currency))].sort(),['MYR','PHP','SGD','THB']);assert.deepEqual([...new Set((await read())[0].priceSchedules.map(price=>price.market))].sort(),['MY','PH','SG','TH']);
 for(const invalid of [payload(['VN']),{...payload(['MY','SG','TH','PH']),priceSchedules:body.priceSchedules.map(price=>price.market==='PH'?{...price,effectiveTo:'2030-12-30'}:price)}]){const before=state.prices.length;const response=await POST(request(invalid));assert.equal(response.status,400);assert.equal(state.prices.length,before);}
});
test('currency remains authoritative for historical TH/PH rows, and tenant/module access checks still apply',async()=>{
 const state=fixture();assert.equal((await POST(request(payload(['TH','PH'])))).status,201);state.prices.forEach(price=>price.market='MY');const rows=await read();assert.deepEqual([...new Set(rows[0].priceSchedules.map(price=>price.market))].sort(),['PH','TH']);assert.deepEqual([...new Set(rows[0].history[0].priceSchedules.map(price=>price.market))].sort(),['PH','TH']);
 state.stores[0].tenantId='other';assert.equal((await POST(request(payload()))).status,403);state.stores[0].tenantId='tenant';state.moduleAllowed=false;assert.equal((await POST(request(payload()))).status,403);state.actor=null;assert.equal((await POST(request(payload()))).status,401);
});
test('store timezone determines lifecycle and End day, even for a shared four-market package',async()=>{
 const RealDate=globalThis.Date;globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-10-28T16:30:00Z']));}static now(){return new RealDate('2026-10-28T16:30:00Z').getTime();}};
 try{for(const [market,status] of [['TH','active'],['PH','expired']]){const state=fixture(market);const body={...payload(['MY','SG','TH','PH']),mode:'publish'};body.priceSchedules=body.priceSchedules.map(price=>({...price,effectiveFrom:'2026-10-28',effectiveTo:'2026-10-28'}));const response=await POST(request(body));assert.equal(response.status,201,JSON.stringify(await response.clone().json()));assert.equal(state.packages[0].status,status);assert.equal((await read())[0].status,status);if(market==='TH'){const ended=await patch({action:'end',packageId:state.packages[0].id,expectedVersion:1});assert.equal(ended.status,200);assert.equal((await ended.json()).endedDate,'2026-10-28');}}}finally{globalThis.Date=RealDate;}
});


test('compact list retains current pricing and lifecycle but loads one authorized history on demand',async()=>{
 const state=fixture('MY');await POST(request(payload(['MY'])));const id=state.packages[0].id;
 const full=await (await GET(new Request('https://portal.test/api/packages?storeId=store'))).json();
 const compact=await (await GET(new Request('https://portal.test/api/packages?storeId=store&compact=1'))).json();
 assert.equal(full.packages[0].history.length,1);assert.equal(compact.packages[0].history,undefined);assert.equal(compact.packages[0].historyLoaded,false);
 for(const key of ['status','version','durationType','priceSchedules','components','pendingVersion'])assert.deepEqual(compact.packages[0][key],full.packages[0][key]);
 assert.ok(JSON.stringify(compact).length<JSON.stringify(full).length);
 const historyResponse=await GET(new Request(`https://portal.test/api/packages?storeId=store&packageId=${id}&history=1`));assert.equal(historyResponse.status,200);const history=await historyResponse.json();assert.equal(history.packageId,id);assert.deepEqual(history.history,full.packages[0].history);
 state.packages[0].deletedAt=new Date().toISOString();assert.equal((await GET(new Request(`https://portal.test/api/packages?storeId=store&packageId=${id}&history=1`))).status,404);
 state.packages[0].deletedAt=null;state.packages[0].tenantId='other';assert.equal((await GET(new Request(`https://portal.test/api/packages?storeId=store&packageId=${id}&history=1`))).status,404);
 state.moduleAllowed=false;assert.equal((await GET(new Request(`https://portal.test/api/packages?storeId=store&packageId=${id}&history=1`))).status,403);
});
test('Staging empty packages do not use Production migration samples, and history rejects missing scope',async()=>{
 const state=fixture('MY');state.environment='staging';assert.deepEqual((await (await GET(new Request('https://portal.test/api/packages?storeId=store'))).json()).packages,[]);
 assert.equal((await GET(new Request('https://portal.test/api/packages?storeId=store&history=1'))).status,400);
 assert.equal((await GET(new Request('https://portal.test/api/packages?packageId=unknown&history=1'))).status,400);
 assert.equal((await GET(new Request('https://portal.test/api/packages?storeId=other&packageId=unknown&history=1'))).status,403);
});

 test('bounded compact reads preserve published, pending, ended and draft behavior',async()=>{
 for(const status of ['active','scheduled','expired','draft','review'])for(const sync of ['pending','failed','not_sent','synced'])for(const ended of [false,true])for(const hasPublished of [false,true]){
 const state=fixture('MY');await POST(request(payload(['MY'])));const base=state.versions[0],price=state.prices[0],sku=state.skus[0],pkg=state.packages[0];
 pkg.status=status;
 state.versions=Array.from({length:4},(_,i)=>({...base,id:'v'+(i+1),version:i+1,sheetSyncStatus:i===3?sync:i===1&&hasPublished?'synced':'not_sent',calculatorSettings:i===3&&ended?{_packageEnded:true}:null}));
 state.prices=state.versions.map(v=>({...price,id:'p'+v.id,versionId:v.id,sellingPrice:v.version*1000,priceType:'non_campaign',effectiveTo:v.version===3?null:price.effectiveTo}));
 state.skus=state.versions.map(v=>({...sku,id:'s'+v.id,versionId:v.id,packageSku:'sku-'+v.id}));
 const full=(await(await GET(new Request('https://test.local/api/packages?storeId=store'))).json()).packages[0];
 const compact=(await(await GET(new Request('https://test.local/api/packages?storeId=store&compact=1'))).json()).packages[0];
 for(const key of ['status','version','durationType','priceSchedules','components','pendingVersion','platforms','calculatorSettings'])assert.deepEqual(compact[key],full[key],JSON.stringify({status,sync,ended,key}));
 if(ended)assert.equal(compact.durationType,'long_term');
 }
 });

const catalogStore='shopee-berlanco-beauty-official';
const catalogFixture=()=>{const state=fixture('MY');state.environment='staging';state.stores[0].id=catalogStore;return state;};
const catalogPayload=()=>({...payload(['MY']),captureInventory:true,storeId:catalogStore,clientRequestId:'11111111-1111-4111-8111-111111111111',components:[{inventorySku:'fillerday',name:'Day Cream',quantity:2,kind:'product'}]});
test('Berlanco capture atomically saves a new SKU and keeps immutable package provenance; exact replay is idempotent',async()=>{const s=catalogFixture(),body=catalogPayload();assert.equal((await POST(request(body))).status,201);assert.equal(s.inventory.length,1);assert.equal(s.inventory[0].store_id,catalogStore);assert.equal(s.inventory[0].source,'package-version:'+s.versions[0].id);assert.equal(s.versions[0].components[0].name,'Day Cream');assert.equal((await POST(request(body))).status,200);assert.equal(s.inventory.length,1);assert.equal(s.packages.length,1);const changed=await POST(request({...body,components:[{...body.components[0],name:'Changed Name'}]}));assert.equal(changed.status,409);assert.equal(s.inventory[0].name,'Day Cream');});
test('capture rejects inactive, case-variant and renamed catalog entries without package writes',async()=>{for(const change of [{active:false},{sku:'FILLERDAY'},{name:'Saved Name'}]){const s=catalogFixture();s.inventory.push({tenant_id:'tenant',store_id:catalogStore,sku:'fillerday',name:'Day Cream',active:true,...change});assert.equal((await POST(request(catalogPayload()))).status,409,JSON.stringify(change));assert.equal(s.packages.length,0);assert.equal(s.versions.length,0);assert.equal(s.inventory.length,1);}});
test('capture rejects duplicate components and rolls catalog back when a later package write fails',async()=>{let s=catalogFixture(),body=catalogPayload();body.components.push({...body.components[0],inventorySku:' FILLERDAY '});assert.equal((await POST(request(body))).status,400);assert.equal(s.inventory.length,0);s=catalogFixture();s.failVersion=true;assert.equal((await POST(request(catalogPayload()))).status,500);assert.equal(s.inventory.length,0);assert.equal(s.packages.length,0);});
test('simultaneous identical capture requests result in one package and one catalog item',async()=>{const s=catalogFixture(),body=catalogPayload();const r=await Promise.all([POST(request(body)),POST(request(body))]);assert(r.every(x=>x.status===200||x.status===201));assert.equal(s.packages.length,1);assert.equal(s.inventory.length,1);});
test('capture publish completes the Staging local receipt in the same commit',async()=>{const s=catalogFixture();const r=await POST(request({...catalogPayload(),mode:'publish'}));assert.equal(r.status,201);assert.equal(s.versions[0].sheetSyncStatus,'synced');assert.equal(s.packages[0].status,'active');assert.equal(s.inventory.length,1);assert.equal(s.deliveries.length,0);});
test('catalog reads require session, active membership, module and project access in Production and Staging',async()=>{let s=catalogFixture();const url='https://test.local/api/inventory-skus?storeId='+catalogStore;s.inventory.push({tenant_id:'tenant',store_id:catalogStore,sku:'fillerday',name:'Day Cream',active:true},{tenant_id:'other',store_id:catalogStore,sku:'SECRET',name:'Other Tenant',active:true},{tenant_id:'tenant',store_id:'other',sku:'OTHER',name:'Other Store',active:true});let r=await inventoryGET(new Request(url));assert.equal(r.status,200);assert.deepEqual((await r.json()).products,[{sku:'fillerday',name:'Day Cream'}]);assert.equal(r.headers.get('cache-control'),'private, no-store');s.actor=null;assert.equal((await inventoryGET(new Request(url))).status,401);s=catalogFixture();s.moduleAllowed=false;assert.equal((await inventoryGET(new Request(url))).status,403);s=catalogFixture();s.stores[0].tenantId='other';assert.equal((await inventoryGET(new Request(url))).status,403);s=catalogFixture();s.environment='production';assert.equal((await inventoryGET(new Request(url))).status,200);assert.equal((await POST(request(catalogPayload()))).status,201);s=catalogFixture();assert.equal((await POST(request({...catalogPayload(),batchUpload:true}))).status,201);assert.equal((await POST(request({...catalogPayload(),packageId:'existing'}))).status,409);});

test('capture replay compares its initial immutable fingerprint after later edits',async()=>{const s=catalogFixture(),body=catalogPayload();assert.equal((await POST(request(body))).status,201);s.versions.push({...s.versions[0],id:'later-version',version:2,calculatorSettings:{_packageMetadata:{name:'Later Edit'}}});const r=await POST(request(body));assert.equal(r.status,200);assert.equal((await r.json()).version,2);assert.equal(s.inventory.length,1);assert.equal(s.packages.length,1);});

test('capture replay succeeds when the first request commits between lookup and listing conflict checks',async()=>{const saved=catalogFixture(),body=catalogPayload();assert.equal((await POST(request(body))).status,201);const snapshot=structuredClone({packages:saved.packages,versions:saved.versions,prices:saved.prices,skus:saved.skus,inventory:saved.inventory});const s=catalogFixture();s.afterPackageLookup=()=>Object.assign(s,snapshot);assert.equal((await POST(request(body))).status,200);assert.equal(s.packages.length,1);assert.equal(s.inventory.length,1);});

const snapshot=(serviceScenario='Non-Campaign Day')=>({source:'Shopee Pricing Calculator',packageName:'Audit Test',category:'Beauty',cashbackProgramme:true,customCommission:null,commissionRate:16.2,transactionRate:3.78,serviceScenario,pricingGoal:'sameCustomerPrice',discountUnit:'rm',discountValue:0,serviceRate:5.94,serviceCap:108,preorderListing:false,preorderRate:2.16,platformSupportFee:.54,shopeeVoucherRate:6,sellerVoucher:0,cofundVoucher:22,autoTopUpRate:5,sellerShipping:0,facebookShipping:10,extraProfit:0,facebookPrice:100,mainProductQuantity:0,facebookPricePerUnit:null,customerPricePerUnit:null,suggestedShopeePrice:99.99,customerVoucherPrice:94,markupRate:0,markupAmount:0,markupCustomized:false,systemSuggestedMarkupRate:0,systemSuggestedShopeePrice:99.99,targetPayout:90,actualPayout:80});
const exportBody=()=>({storeId:catalogStore,rows:[{requestId:crypto.randomUUID(),name:'Audit Test',scenarios:[snapshot(),snapshot('Campaign Day')]}]});
test('complete Calculator export persists before packages; exact replay, incomplete payload and project scope',async()=>{const s=catalogFixture(),body=exportBody();let r=await exportPOST(request(body));assert.equal(r.status,200,await r.clone().text());const saved=(await r.json()).rows[0];assert.equal(s.packages.length,0);assert.equal(s.exports.length,1);assert.equal((await exportPOST(request(body))).status,200);assert.equal(s.exports.length,1);body.rows[0].scenarios[0].cofundVoucher=100;assert.equal((await exportPOST(request(body))).status,409);assert.equal(s.exports.length,1);const incomplete=exportBody();delete incomplete.rows[0].scenarios[0].preorderRate;assert.equal((await exportPOST(request(incomplete))).status,409);assert.equal(s.exports.length,1);const row={id:'row',fileStoreId:catalogStore,name:'Test',prices:{MY:{original:'120',normal:'99.99',campaign:'99.99'}},skus:{Shopee:'00001',Lazada:'',TikTok:''},items:[{sku:'fillerday',name:'fillerday',quantity:'1'}],dates:null,exportId:saved.id,exportSnapshot:{actor:'forged'}};s.inventory.push({id:'cat',tenant_id:'tenant',store_id:catalogStore,sku:'fillerday',name:'Day Cream',active:true});r=await reviewPOST(request({storeId:catalogStore,rows:[row]}));assert.equal(r.status,200);const result=(await r.json()).rows[0];assert.equal(result.items[0].name,'Day Cream');assert.equal(result.exportSnapshot.actor,'admin@example.test');s.exports[0].store_id='other';assert.equal((await reviewPOST(request({storeId:catalogStore,rows:[row]}))).status,409);});
test('Calculator grid creation accepts adjusted prices without a reason and records both prices',async()=>{
 const s=catalogFixture();
 const exp=(await (await exportPOST(request(exportBody()))).json()).rows[0];
 const body={...catalogPayload(),batchUpload:true,exportId:exp.id,calculatorEntryId:exp.requestId};
 body.priceSchedules=body.priceSchedules.map(p=>({...p,sellingPrice:'88.88'}));
 const invalid=await POST(request({...body,calculatorEntryId:crypto.randomUUID()}));
 assert.equal(invalid.status,409);
 assert.equal(s.packages.length,0);
 const result=await POST(request(body));
 assert.equal(result.status,201,await result.clone().text());
 const evidence=s.versions[0].calculatorSettings._pricingEvidence;
 assert.equal(evidence.adjustmentReason,'');
 assert.equal(evidence.exportId,exp.id);
 assert.equal(evidence.originalPrices.MY.normal,exp.normal);
 assert.equal(evidence.finalPrices[0].sellingPrice,88.88);
 assert.equal((await POST(request(body))).status,200);
 assert.equal(s.packages.length,1);
});
test('batch create binds trusted settings and requires price-change reason; manual upload cannot forge audit metadata',async()=>{let s=catalogFixture();let r=await exportPOST(request(exportBody()));const exp=(await r.json()).rows[0];const body={...catalogPayload(),batchUpload:true,exportId:exp.id,calculatorSettings:{_pricingEvidence:{source:'Calculator',recordedBy:'forged'}}};r=await POST(request(body));assert.equal(r.status,201,await r.clone().text());const ev=s.versions[0].calculatorSettings._pricingEvidence;assert.equal(ev.exportId,exp.id);assert.equal(ev.scenarios.length,2);assert.equal(ev.recordedBy,'admin@example.test');assert.equal(ev.originalPrices.MY.normal,99.99);const changed={...body,clientRequestId:crypto.randomUUID(),platforms:[{platform:'Shopee',packageSku:'NEW'}],priceSchedules:body.priceSchedules.map(p=>({...p,sellingPrice:'88.88'}))};assert.equal((await POST(request(changed))).status,409);assert.equal(s.packages.length,1);changed.priceAdjustmentReason='Customer changed selling price';assert.equal((await POST(request(changed))).status,201);assert.equal(s.versions[1].calculatorSettings._pricingEvidence.adjustmentReason,changed.priceAdjustmentReason);assert.equal(s.versions[0].calculatorSettings._pricingEvidence.finalPrices[0].sellingPrice,99.99);
s=catalogFixture();const forged={...catalogPayload(),calculatorSettings:{_pricingEvidence:{source:'Calculator',recordedBy:'forged'},_inventoryCaptureFingerprint:'forged'}};assert.equal((await POST(request(forged))).status,201);assert.equal(s.versions[0].calculatorSettings._pricingEvidence,undefined);assert.notEqual(s.versions[0].calculatorSettings._inventoryCaptureFingerprint,'forged');s=catalogFixture();assert.equal((await POST(request({...catalogPayload(),batchUpload:true,calculatorSettings:{scenarios:[snapshot(),snapshot('Campaign Day')]}}))).status,201);assert.equal(s.versions[0].calculatorSettings._pricingEvidence.source,'Manual Excel Upload');});
test('catalog edit has permission, stale and changed replay guards with atomic before/after audit',async()=>{let s=catalogFixture();s.inventory.push({id:'catalog-id',tenant_id:'tenant',store_id:catalogStore,sku:'fillerday',name:'Day Cream',active:true});const b={storeId:catalogStore,id:'catalog-id',expected:{sku:'fillerday',name:'Day Cream'},sku:'fillerday',name:'Day Cream Updated',requestId:crypto.randomUUID()};let r=await inventoryPATCH(request(b));assert.equal(r.status,200,await r.clone().text());assert.equal(s.catalogChanges.length,1);assert.equal(s.catalogChanges[0].before_value.name,'Day Cream');assert.equal((await inventoryPATCH(request(b))).status,200);assert.equal(s.catalogChanges.length,1);assert.equal((await inventoryPATCH(request({...b,name:'Changed'}))).status,409);assert.equal((await inventoryPATCH(request({...b,requestId:crypto.randomUUID()}))).status,409);s.members[0].role='customer';assert.equal((await inventoryPATCH(request(b))).status,403);s.members[0].role='superadmin';s.failAudit=true;assert.equal((await inventoryPATCH(request({...b,expected:{sku:'fillerday',name:'Day Cream Updated'},name:'Must Roll Back',requestId:crypto.randomUUID()}))).status,409);assert.equal(s.inventory[0].name,'Day Cream Updated');assert.equal(s.catalogChanges.length,1);});

test('current package names resolve catalog placeholders without changing immutable version evidence',async()=>{const s=catalogFixture();const b=catalogPayload();b.components[0].name='fillerday';assert.equal((await POST(request(b))).status,201);assert.equal(s.versions[0].components[0].name,'fillerday');s.inventory[0].name='Day Cream';const r=await GET(new Request('https://test.local/api/packages?storeId='+catalogStore));assert.equal(r.status,200);const p=(await r.json()).packages[0];assert.equal(p.components[0].name,'Day Cream');assert.equal(p.history[0].components[0].name,'fillerday');assert.equal(s.versions[0].components[0].name,'fillerday');});

test('Production batch captures project products and retains the real Sheet publication path; shared SKUs stay isolated',async()=>{
 const s=fixture('MY');s.environment='production';s.stores.push({id:'second',tenantId:'tenant',name:'Second',platform:'Shopee MY'});
 const body={...payload(['MY']),batchUpload:true,mode:'publish',clientRequestId:crypto.randomUUID()};
 let r=await POST(request(body));assert.equal(r.status,201,await r.clone().text());assert.equal(s.deliveries.length,1);assert.equal(s.versions[0].sheetSyncStatus,'synced');assert.equal(s.inventory.length,1);
 r=await POST(request({...body,storeId:'second',clientRequestId:crypto.randomUUID(),components:[{inventorySku:'ITEM',name:'Other Project Product',quantity:1,kind:'product'}]}));assert.equal(r.status,201,await r.clone().text());assert.equal(s.deliveries.length,2);assert.equal(s.inventory.length,2);assert.deepEqual(s.inventory.map(p=>[p.store_id,p.name]),[['store','Item'],['second','Other Project Product']]);
 assert.equal((await POST(request(body))).status,200);assert.equal(s.deliveries.length,2);assert.equal(s.packages.length,2);
});

test('Unchanged legacy duplicates and names survive an unrelated edit without importing old mappings; new duplicates fail',async()=>{
 const s=fixture('MY');s.environment='production';const body=payload(['MY']);let r=await POST(request(body));assert.equal(r.status,201);const id=(await r.json()).packageId;
 const old=[{inventorySku:'legacy',name:'Old name',quantity:1,kind:'product'},{inventorySku:'LEGACY',name:'Different old gift',quantity:2,kind:'gift'}];s.versions[0].components=structuredClone(old);
 s.inventory.push({id:'canonical',tenant_id:'tenant',store_id:'store',sku:'legacy',name:'Current canonical name',active:true});const before=structuredClone(s.inventory);
 r=await POST(request({...body,packageId:id,expectedVersion:1,name:'Date or price edit',components:old}));assert.equal(r.status,201,await r.clone().text());assert.deepEqual(s.inventory,before);assert.deepEqual(s.versions[0].components,old);assert.deepEqual(s.versions[1].components,old);
 r=await POST(request({...body,packageId:id,expectedVersion:2,components:[...old,{inventorySku:' legacy ',name:'Added duplicate',quantity:1,kind:'product'}]}));assert.equal(r.status,400);assert.equal(s.versions.length,2);assert.deepEqual(s.inventory,before);
});

test('Concurrent Production publish never claims synced while the first real Sheet delivery is pending',async()=>{
 const s=fixture('MY');s.environment='production';let release;s.syncGate=new Promise(r=>release=r);
 const body={...payload(['MY']),captureInventory:true,mode:'publish',clientRequestId:crypto.randomUUID()};
 const first=POST(request(body)),second=POST(request(body));
 try{const r=await second;assert.equal(r.status,503);const data=await r.json();assert.equal(data.ok,false);assert.equal(data.savedAsDraft,true);assert.equal(data.sheetSyncStatus,'pending');}finally{release();}
 assert.equal((await first).status,201);assert.equal(s.packages.length,1);assert.equal(s.inventory.length,1);assert.equal(s.deliveries.length,1);assert.equal(s.versions[0].sheetSyncStatus,'synced');assert.equal((await POST(request(body))).status,200);
});

test('published Start Date guard is atomic, allows End Date edits, future/draft changes, and rejects stale edits after End',async()=>{
 const RealDate=globalThis.Date;
 globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-11-02T04:00:00Z']));}static now(){return new RealDate('2026-11-02T04:00:00Z').getTime();}};
 try{
  let s=fixture('MY');const body={...payload(['MY','SG','TH','PH']),mode:'publish'};
  assert.equal((await POST(request(body))).status,201);
  const id=s.packages[0].id,before=structuredClone([s.versions,s.prices,s.audit,s.inventory]);
  let response=await POST(request({...body,packageId:id,expectedVersion:1,priceSchedules:body.priceSchedules.map(p=>({...p,effectiveFrom:'2026-11-01'}))}));
  assert.equal(response.status,409,await response.clone().text());assert.equal((await response.json()).code,'PACKAGE_START_LOCKED');
  assert.deepEqual([s.versions,s.prices,s.audit,s.inventory],before);
  response=await POST(request({...body,packageId:id,expectedVersion:1,priceSchedules:body.priceSchedules.map(p=>({...p,effectiveTo:'2026-12-31'}))}));
  assert.equal(response.status,201,await response.clone().text());assert.equal(s.versions.length,2);assert.equal(s.prices[0].effectiveTo,'2030-12-31');
  response=await POST(request({...body,packageId:id,expectedVersion:1}));assert.equal(response.status,409);
  assert.equal((await patch({action:'end',packageId:id,expectedVersion:2})).status,200);
  assert.equal((await POST(request({...body,packageId:id,expectedVersion:2}))).status,409);assert.equal(s.versions.length,3);
  // Recheck latest inside the transaction, even when the client omitted expectedVersion.
  const transaction=s.db.transaction;s.db.transaction=async fn=>{s.versions.push({...s.versions.at(-1),id:'concurrent-version',version:4});return transaction(fn);};
  response=await POST(request({...body,packageId:id}));assert.equal(response.status,409);assert.equal((await response.json()).code,'PACKAGE_VERSION_STALE');assert.equal(s.versions.length,4);
  for(const mode of ['draft','publish']){
   s=fixture('MY');const future={...payload(['MY']),mode,priceSchedules:payload(['MY']).priceSchedules.map(p=>({...p,effectiveFrom:'2026-12-01'}))};
   assert.equal((await POST(request(future))).status,201);
   response=await POST(request({...future,packageId:s.packages[0].id,expectedVersion:1,priceSchedules:future.priceSchedules.map(p=>({...p,effectiveFrom:'2026-12-02'}))}));assert.equal(response.status,201,await response.clone().text());
  }
 }finally{globalThis.Date=RealDate;}
});

test('Start Date boundary uses the owning TH/PH store, not the first MY price card',async()=>{
 const RealDate=globalThis.Date;globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-11-01T16:30:00Z']));}static now(){return new RealDate('2026-11-01T16:30:00Z').getTime();}};
 try{for(const market of ['TH','PH']){const s=fixture(market);const body={...payload(['MY','SG']),mode:'publish',priceSchedules:payload(['MY','SG']).priceSchedules.map(p=>({...p,effectiveFrom:'2026-11-02'}))};assert.equal((await POST(request(body))).status,201);const response=await POST(request({...body,packageId:s.packages[0].id,expectedVersion:1,priceSchedules:body.priceSchedules.map(p=>({...p,effectiveFrom:'2026-11-03'}))}));assert.equal(response.status,market==='TH'?201:409,await response.clone().text());}}finally{globalThis.Date=RealDate;}
});

test('published packages keep Original Price while accepting a discount, inventory and end date update',async()=>{
 const s=fixture('MY');
 const body={...payload(['MY']),mode:'publish'};
 const created=await POST(request(body));
 assert.equal(created.status,201,await created.clone().text());
 const edit={...body,packageId:s.packages[0].id,expectedVersion:1};
 const before=structuredClone([s.versions,s.prices,s.audit,s.inventory]);
 const changed={...edit,priceSchedules:edit.priceSchedules.map(line=>({...line,originalPrice:Number(line.originalPrice)+1}))};
 const response=await POST(request(changed));
 assert.equal(response.status,409,await response.clone().text());
 assert.equal((await response.json()).code,'PACKAGE_ORIGINAL_PRICE_LOCKED');
 assert.deepEqual([s.versions,s.prices,s.audit,s.inventory],before);
 const valid=await POST(request({...edit,components:edit.components.map(item=>({...item,quantity:item.quantity+1})),
  priceSchedules:edit.priceSchedules.map(line=>({...line,sellingPrice:Number(line.sellingPrice)-1,effectiveTo:'2031-01-31'})),
 }));
 assert.equal(valid.status,201,await valid.clone().text());
 const newVersion=s.versions.at(-1);
 const updated=s.prices.filter(line=>line.versionId===newVersion.id);
 assert.equal(newVersion.components[0].quantity,body.components[0].quantity+1);
 assert.deepEqual(updated.map(line=>line.originalPrice),body.priceSchedules.map(line=>Math.round(Number(line.originalPrice)*100)));
 assert(updated.every(line=>line.effectiveTo==='2031-01-31'));
});

test('splitting a future Early Bird Campaign retains the started origin, each market price and historical version',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T04:00:00Z')});
 const s=fixture('MY');
 const original={...payload(['MY','SG']),mode:'publish',pricingMode:'normal_campaign',
  priceSchedules:payload(['MY','SG']).priceSchedules.map(line=>({...line,effectiveFrom:'2026-12-01',
   effectiveTo:line.priceType==='campaign'?'2027-01-15':'2027-01-20',
   originalPrice:line.market==='MY'?500:250,
   sellingPrice:line.priceType==='campaign'?(line.market==='MY'?205:130):(line.market==='MY'?180:140),
  })),
 };
 const created=await POST(request(original));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const before=structuredClone([s.versions[0],...s.prices]);
 const edit={...original,packageId,expectedVersion:1,priceSchedules:original.priceSchedules.flatMap(line=>
  line.priceType==='campaign'?[{...line,effectiveTo:'2026-12-23'},{...line,effectiveFrom:'2026-12-26'}]:[line])};
 const changedStart={...edit,priceSchedules:edit.priceSchedules.map(line=>line.priceType==='campaign'&&line.effectiveFrom==='2026-12-01'?
  {...line,effectiveFrom:'2026-12-02'}:line)};
 const rejected=await POST(request(changedStart));
 assert.equal(rejected.status,409);
 assert.equal((await rejected.json()).code,'PACKAGE_START_LOCKED');
 const updated=await POST(request(edit));
 assert.equal(updated.status,201,await updated.clone().text());
 assert.deepEqual([s.versions[0],...s.prices.filter(line=>line.versionId===s.versions[0].id)],before);
 const newRows=s.prices.filter(line=>line.versionId===s.versions[1].id&&line.priceType==='campaign');
 assert.deepEqual(newRows.map(line=>[line.market,line.originalPrice,line.sellingPrice,line.effectiveFrom,line.effectiveTo]),[
  ['MY',50000,20500,'2026-12-01','2026-12-23'],['MY',50000,20500,'2026-12-26','2027-01-15'],
  ['SG',25000,13000,'2026-12-01','2026-12-23'],['SG',25000,13000,'2026-12-26','2027-01-15'],
 ]);
});

test('a published split package can save one discounted price while keeping dates, originals and prior versions',async()=>{
 const s=fixture('MY');
 const body={...payload(['MY']),mode:'publish',pricingMode:'split_normal',
  priceSchedules:[
   {market:'MY',priceType:'non_campaign',promotionType:'monthly',effectiveFrom:'2030-01-01',effectiveTo:'2030-01-31',originalPrice:125,sellingPrice:100},
   {market:'MY',priceType:'campaign',promotionType:'custom',effectiveFrom:'2030-01-01',effectiveTo:'2030-01-01',originalPrice:120,sellingPrice:90},
  ],
  normalMonthlyRule:{schema:1,prices:{MY:{early:{originalPrice:125,sellingPrice:100},late:{originalPrice:125,sellingPrice:95}}}},
 };
 const created=await POST(request(body));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const prior=structuredClone([s.versions[0],...s.prices]);
 const edit={...body,packageId,expectedVersion:1,pricingMode:'uniform',samePricing:true,normalMonthlyRule:null,
  priceSchedules:body.priceSchedules.map(line=>({...line,sellingPrice:98,
   ...(line.priceType==='campaign'?{effectiveFrom:'2029-12-29'}:{}),
  })),monthlyDDayLeadIns:['2030-01'],
 };
 const invalid=await POST(request({...edit,priceSchedules:edit.priceSchedules.map(line=>({...line,originalPrice:125}))}));
 assert.equal(invalid.status,409,await invalid.clone().text());
 assert.equal((await invalid.json()).code,'PACKAGE_ORIGINAL_PRICE_LOCKED');
 const updated=await POST(request(edit));
 assert.equal(updated.status,201,await updated.clone().text());
 assert.deepEqual([s.versions[0],...s.prices.filter(line=>line.versionId===s.versions[0].id)],prior);
 assert.deepEqual(s.versions[1].calculatorSettings._monthlyDDayLeadIns,['2030-01']);
 assert.deepEqual(s.prices.filter(line=>line.versionId===s.versions[1].id).map(line=>[line.originalPrice,line.sellingPrice,line.effectiveFrom]),
  [[12500,9800,'2030-01-01'],[12000,9800,'2029-12-29']]);
 const read=await GET(new Request('https://test.local/api/packages?storeId=store&packageId='+packageId));
 const current=(await read.json()).packages[0];
 assert.equal(current.samePricing,true);
 assert.equal(current.calculatorSettings._pricingMode,'uniform');
 assert.equal(current.history[1].calculatorSettings._pricingMode,'split_normal');
 assert.equal((await POST(request(edit))).status,409,'a stale save cannot append another version');
});

test('a published package can add markets with local prices while keeping previously published markets locked',async()=>{
 const s=fixture('MY');
 const original={...payload(['MY']),mode:'publish'};
 const created=await POST(request(original));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const initial=structuredClone([s.versions[0],...s.prices]);
 const sg=original.priceSchedules.map(line=>({...line,market:'SG',originalPrice:'200.00',sellingPrice:'150.50'}));
 const edit={...original,packageId,expectedVersion:1,markets:['MY','SG'],priceSchedules:[...original.priceSchedules,...sg]};
 s.members[0].role='customer';
 s.moduleAllowed=false;
 assert.equal((await POST(request(edit))).status,403);
 s.moduleAllowed=true;
 const invalid=[
  [{...edit,markets:['SG'],priceSchedules:sg},409],
  [{...edit,priceSchedules:edit.priceSchedules.map(line=>line.market==='MY'?{...line,originalPrice:'250.00'}:line)},409],
  [{...edit,priceSchedules:edit.priceSchedules.map(line=>line.market==='SG'?{...line,sellingPrice:'200.01'}:line)},400],
  [{...edit,priceSchedules:edit.priceSchedules.filter(line=>line.market!=='SG'||line.priceType!=='campaign')},400],
 ];
 for(const [body,status] of invalid){
  const response=await POST(request(body));
  assert.equal(response.status,status,await response.clone().text());
  assert.deepEqual([s.versions[0],...s.prices],initial);
  assert.equal(s.versions.length,1);
 }
 const saved=await POST(request(edit));
 assert.equal(saved.status,201,await saved.clone().text());
 assert.equal((await saved.json()).version,2);
 assert.equal(s.packages[0].market,'MY,SG');
 assert.deepEqual(s.versions[0],initial[0]);
 assert.deepEqual(s.prices.filter(line=>line.versionId===s.versions[0].id),initial.slice(1));
 assert.deepEqual(s.prices.filter(line=>line.versionId===s.versions[1].id&&line.market==='SG').map(line=>[line.currency,line.originalPrice,line.sellingPrice]),[
  ['SGD',20000,15050],['SGD',20000,15050],
 ]);
 const read=await GET(new Request('https://test.local/api/packages?storeId=store&packageId='+packageId));
 const current=(await read.json()).packages[0];
 assert.equal(current.market,'MY,SG');
 assert.equal(current.version,2);
 assert.deepEqual(current.history.map(line=>line.market),['MY,SG','MY']);
 assert.equal((await POST(request(edit))).status,409);
 const changeSG={...edit,expectedVersion:2,priceSchedules:edit.priceSchedules.map(line=>line.market==='SG'?{...line,originalPrice:'201.00'}:line)};
 assert.equal((await POST(request(changeSG))).status,409);
 const discountSG={...edit,expectedVersion:2,priceSchedules:edit.priceSchedules.map(line=>line.market==='SG'?{...line,sellingPrice:'145.00'}:line)};
 assert.equal((await POST(request(discountSG))).status,201);
});

test('published three-period and recurring rules accept new market prices and protect saved originals',async()=>{
 const s=fixture('MY');
 const amount=(originalPrice,sellingPrice)=>({originalPrice,sellingPrice});
 const monthly=(originalPrice,early,late)=>({early:amount(originalPrice,early),late:amount(originalPrice,late)});
 const make=(markets)=>{
  const normal={MY:monthly(125,100,95),SG:monthly(210,180,175)};
  const campaign={MY:amount(125,90),SG:amount(210,170)};
  const startDate='2026-01-01';
  const endDate='2030-12-31';
  const only=(source)=>Object.fromEntries(markets.map(market=>[market,source[market]]));
  return {
   ...payload(markets),mode:'publish',pricingMode:'split_normal',campaignLongTerm:true,
   priceSchedules:markets.flatMap(market=>[
    {market,priceType:'non_campaign',promotionType:'custom',effectiveFrom:startDate,effectiveTo:endDate,...normal[market].early},
    {market,priceType:'campaign',promotionType:'custom',effectiveFrom:startDate,effectiveTo:endDate,...campaign[market]},
   ]),
   normalMonthlyRule:{schema:1,prices:only(normal)},
   recurringCampaign:{schema:1,startDate,endDate,events:[{id:'dday',startOffset:-2,endOffset:0,prices:only(campaign)}]},
  };
 };
 const created=await POST(request(make(['MY'])));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const edit={...make(['MY','SG']),packageId,expectedVersion:1};
 const saved=await POST(request(edit));
 assert.equal(saved.status,201,await saved.clone().text());
 assert.equal(s.versions[1].calculatorSettings._normalMonthlyRule.prices.SG.late.sellingPrice,175);
 assert.equal(s.versions[1].calculatorSettings._recurringCampaign.events[0].prices.SG.sellingPrice,170);

 const changed=structuredClone({...edit,expectedVersion:2});
 changed.recurringCampaign.events[0].prices.SG.originalPrice=211;
 changed.priceSchedules.find(line=>line.market==='SG'&&line.priceType==='campaign').originalPrice=211;
 const blocked=await POST(request(changed));
 assert.equal(blocked.status,409,await blocked.clone().text());
 assert.equal((await blocked.json()).code,'PACKAGE_ORIGINAL_PRICE_LOCKED');
 assert.equal(s.versions.length,2);
});

test('Calculator selection keeps expired records distinct from ongoing and upcoming packages', async()=>{
 const state=fixture('MY');
 state.environment='staging';
 const make=async(name,from,to)=>{
  const body={...payload(['MY']),name,mode:'publish',platforms:[{platform:'Shopee',packageSku:name}],
   priceSchedules:payload(['MY']).priceSchedules.map(p=>({...p,effectiveFrom:from,effectiveTo:to}))};
  const response=await POST(request(body));
  assert.equal(response.status,201,JSON.stringify(await response.clone().json()));
  return (await response.json()).packageId;
 };
 const ongoing=await make('Ongoing','2025-01-01','2090-01-01');
 const upcoming=await make('Upcoming','2090-02-01','2090-03-01');
 const naturallyExpired=await make('Expired','2024-01-01','2024-02-01');
 const administrativelyExpired=await make('Legacy expired','2025-01-01','2090-01-01');
 const manuallyEnded=await make('Ended','2025-01-01','2090-01-01');
 state.versions.find(version=>version.packageId===manuallyEnded).calculatorSettings._packageEnded=true;
 // Some legacy imports carry an expired package status without a manual-end marker.
 state.packages.find(p=>p.id===administrativelyExpired).status='expired';
 // Simulate a package whose periods elapsed after its last persisted status update.
 state.packages.find(p=>p.id===naturallyExpired).status='active';
 const list=async(purpose='')=>(await (await GET(new Request(
  'https://test.local/api/packages?compact=1&storeId=store'+purpose,
 ))).json()).packages;
 assert.equal((await list()).length,5);
 const targets=await list('&purpose=calculator-reprice');
 const byId=Object.fromEntries(targets.map(target=>[target.id,target]));
 assert.equal(byId[ongoing].status,'active');
 assert.equal(byId[upcoming].status,'scheduled');
 assert.equal(byId[naturallyExpired].status,'expired');
 assert.equal(byId[administrativelyExpired].status,'expired');
 assert.equal(byId[manuallyEnded].status,'expired');
 assert.equal(byId[manuallyEnded].ended,true);
});

test('an expired or ended package cannot be edited, republished, revived by retry, or removed', async()=>{
 const current=payload(['MY']).priceSchedules.map(p=>({...p,effectiveFrom:'2020-01-01',effectiveTo:'2099-12-31'}));
 const old=current.map(p=>({...p,effectiveTo:'2020-01-31'}));
 for(const scenario of ['dates elapsed','stored expired','ended']){
  const state=fixture('MY');
  state.environment='staging';
  const initial={...payload(['MY']),mode:'publish',priceSchedules:scenario==='dates elapsed'?old:current};
  const made=await POST(request(initial));
  assert.equal(made.status,201,JSON.stringify(await made.clone().json()));
  const packageId=(await made.json()).packageId;
  state.packages[0].status=scenario==='stored expired'?'expired':'active';
  if(scenario==='ended')state.versions[0].calculatorSettings._packageEnded=true;
  const retryPayload={...initial,packageId,expectedVersion:1,priceSchedules:current.map(p=>({...p,sellingPrice:80}))};
  const edit=await POST(request(retryPayload));
  assert.equal(edit.status,409);
  assert.equal((await edit.json()).code,'PACKAGE_EXPIRED');
  const patch=action=>PATCH(new Request('https://test.local/api/packages',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,packageId})}));
  assert.equal((await patch('publish')).status,409);
  assert.equal(state.versions.length,1);
  assert.equal(state.deliveries.length,0);

  if(scenario!=='ended'){
   state.versions.push({...state.versions[0],id:'pending',version:2,sheetSyncStatus:'failed'});
   state.prices.push(...state.prices.filter(p=>p.versionId!=='pending').map(p=>({...p,versionId:'pending',effectiveTo:'2099-12-31'})));
   const retry=await patch('retry');
   assert.equal(retry.status,409,scenario);
   assert.equal((await retry.json()).code,'PACKAGE_EXPIRED');
   assert.equal(state.versions.at(-1).sheetSyncStatus,'failed');
   assert.equal(state.deliveries.length,0);
  }

  const auditBeforeRemoval=state.audit.length;
  const removal=await DELETE(new Request('https://test.local/api/packages',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({packageId})}));
  assert.equal(removal.status,409,scenario);
  assert.equal((await removal.json()).code,'PACKAGE_EXPIRED');
  assert.equal(state.packages[0].deletedAt,null);
  assert.equal(state.audit.length,auditBeforeRemoval);

  const newBody={...initial,name:'New package',priceSchedules:current};
  assert.equal((await POST(request(newBody))).status,409);
  const create=await POST(request({...newBody,platforms:[{platform:'Shopee',packageSku:'NEW-TEST-SKU'}]}));
  assert.equal(create.status,201,JSON.stringify(await create.clone().json()));
  assert.equal((await create.json()).status,'active');
 }
});

test('normal-only monthly packages keep two Normal prices and have no Campaign period on reload',async()=>{
 const state=fixture('MY');
 const body=payload(['MY']);
 body.campaignDisabled=true;
 body.pricingMode='split_normal';
 const original=body.priceSchedules[0].originalPrice;
 const selling=body.priceSchedules[0].sellingPrice;
 body.normalMonthlyRule={schema:1,prices:{MY:{
  early:{originalPrice:Number(original),sellingPrice:Number(selling)},
  late:{originalPrice:Number(original),sellingPrice:Number(selling)-1},
 }}};
 let response=await POST(request(body));
 assert.equal(response.status,400,'an explicit opt-out must reject contradictory Campaign rows');
 assert.equal(state.packages.length,0);

 body.priceSchedules=body.priceSchedules.filter(line=>line.priceType==='non_campaign');
 response=await POST(request(body));
 assert.equal(response.status,201,await response.clone().text());
 assert.equal(state.prices.length,1);
 assert.equal(state.prices[0].priceType,'non_campaign');
 const [saved]=await read();
 assert.ok(saved.priceSchedules.every(line=>line.priceType==='non_campaign'));
 assert.equal(saved.calculatorSettings._normalMonthlyRule.prices.MY.late.sellingPrice,Number(selling)-1);
});

test('Edit / Modify saves Original Price in the same scoped version without a reason', async () => {
 const state=fixture('MY');
 const base={...payload(['MY','SG']),mode:'publish'};
 const created=await POST(request(base));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 const previous=structuredClone(state.versions[0]);
 const originalRows=structuredClone(state.prices);
 const originalListings=structuredClone(state.skus);
 const adjustment={...base,name:'Updated name',packageId,expectedVersion:1,originalPriceEdits:{SG:'134.27'}};
 const save=(changes={})=>POST(request({...adjustment,...changes}));
 const capability=async()=>GET(new Request('https://test.local/api/packages?storeId=store&compact=1')).then(r=>r.json()).then(r=>r.canAdjustOriginalPrice);
 assert.equal(await capability(),true);
 state.members[0].role='customer';
 assert.equal(await capability(),false);
 assert.equal((await save()).status,403);
 state.members[0].role='manager';
 assert.equal(await capability(),true);
 state.moduleAllowed=false;
 assert.equal((await save()).status,403);
 state.moduleAllowed=true;
 state.stores[0].tenantId='different-tenant';
 assert.equal((await save()).status,403);
 state.stores[0].tenantId='tenant';
 assert.equal((await save({originalPriceEdits:{PH:'134.27'}})).status,400);
 assert.equal((await save({expectedVersion:undefined})).status,409);
 const wrongStart=base.priceSchedules.map(row=>({...row,effectiveFrom:'2026-01-02'}));
 assert.equal((await save({priceSchedules:wrongStart})).status,409);
 const wrongMarket=base.priceSchedules.map(row=>row.market==='MY'?{...row,originalPrice:'150.00'}:row);
 assert.equal((await save({priceSchedules:wrongMarket})).status,409);
 for (const amount of ['99.98','134.275','0','1e4']) {
  assert.equal((await save({originalPriceEdits:{SG:amount}})).status,400);
 }
 assert.equal(state.versions.length,1);

 state.syncFailure=true;
 const pending=await save();
 assert.equal(pending.status,503,await pending.clone().text());
 assert.equal((await pending.json()).version,2);
 assert.equal((await read())[0].version,1);
 assert.equal((await read())[0].pendingVersion,2);
 assert.equal((await save()).status,409);
 state.syncFailure=false;
 const retried=await patch({action:'retry',packageId,expectedVersion:2});
 assert.equal(retried.status,200,await retried.clone().text());
 const updated=state.versions[1];
 assert.equal((await read())[0].version,2);
 assert.equal((await read())[0].name,'Updated name');
 assert.equal((await save()).status,409);
 assert.equal(state.versions.length,2);
 assert.deepEqual(state.versions[0],previous);
 assert.deepEqual(state.prices.slice(0,originalRows.length),originalRows);
 assert.deepEqual(state.skus.slice(0,originalListings.length),originalListings);
 assert.equal(updated.effectiveFrom,previous.effectiveFrom);
 assert.equal(updated.effectiveTo,previous.effectiveTo);
 assert.deepEqual(updated.components,previous.components);
 const priceShape=({id,versionId,createdAt,createdBy,...row})=>row;
 assert.deepEqual(state.prices.filter(row=>row.versionId===updated.id).map(priceShape),
  originalRows.map(row=>({...priceShape(row),originalPrice:row.market==='SG'?13427:row.originalPrice})));
 assert.deepEqual(state.skus.filter(row=>row.versionId===updated.id).map(priceShape),originalListings.map(priceShape));
 const edits=state.audit.filter(entry=>entry.action==='original_price_updated');
 assert.equal(edits.length,1);
 assert.equal(edits[0].actor,state.actor.email);
 assert.match(edits[0].detail,/SG Original Price.*123\.45.*134\.27/);
 assert.equal(state.deliveries[1].changeId,state.deliveries[2].changeId);
});

test('Edit / Modify reproduces split Normal and recurring Campaign prices with the new original', async () => {
 const state=fixture('MY');
 const from='2026-01-01', to='2030-12-31';
 const base=payload(['MY']);
 const source={...base,mode:'publish',pricingMode:'split_normal',campaignLongTerm:true,
  priceSchedules:base.priceSchedules.map(row=>({...row,originalPrice:200,sellingPrice:row.priceType==='campaign'?120:99.99})),
  normalMonthlyRule:{schema:1,prices:{MY:{early:{originalPrice:200,sellingPrice:99.99},late:{originalPrice:200,sellingPrice:140}}}},
  recurringCampaign:{schema:1,startDate:from,endDate:to,events:[{id:'dday',startOffset:0,endOffset:0,prices:{MY:{originalPrice:200,sellingPrice:120}}},{id:'payday',startDay:24,endDay:25,prices:{MY:{originalPrice:200,sellingPrice:120}}}]},
 };
 const created=await POST(request(source));
 assert.equal(created.status,201,await created.clone().text());
 const {packageId}=await created.json();
 // A previously stored recurring rule can have a different selling price for Payday.
 state.versions[0].calculatorSettings._recurringCampaign.events[1].prices.MY.sellingPrice=125;
 const before=structuredClone(state.versions[0].calculatorSettings);
 const body={...source,recurringCampaign:before._recurringCampaign,packageId,expectedVersion:1};
 const lowerLate=structuredClone(source.normalMonthlyRule);
 lowerLate.prices.MY.late.sellingPrice=130;
 const rejected=await POST(request({...body,originalPriceEdits:{MY:'139.99'},normalMonthlyRule:lowerLate}));
 assert.equal(rejected.status,400);
 assert.match((await rejected.json()).error,/RM 140\.00/);
 const result=await POST(request({...body,originalPriceEdits:{MY:'160'}}));
 assert.equal(result.status,201,await result.clone().text());
 const after=state.versions[1].calculatorSettings;
 assert.deepEqual(state.versions[0].calculatorSettings,before);
 assert.deepEqual(after._normalMonthlyRule.prices.MY,{
  early:{originalPrice:160,sellingPrice:99.99},late:{originalPrice:160,sellingPrice:140},
 });
 assert.deepEqual(after._recurringCampaign,{...before._recurringCampaign,events:before._recurringCampaign.events.map(event=>({
  ...event,prices:{MY:{...event.prices.MY,originalPrice:160}},
 }))});
});

test('An Original Price save already synced by Retry Sheet Sync stays published if its first History attempt fails', async () => {
 const state=fixture('MY');
 const base={...payload(['MY']),mode:'publish'};
 const created=await POST(request(base));
 assert.equal(created.status,201);
 const {packageId}=await created.json();
 const body={...base,packageId,expectedVersion:1,originalPriceEdits:{MY:'144'}};
 let release;
 state.syncGate=new Promise(resolve=>{release=resolve;});
 state.syncFailure=2;
 const first=POST(request(body));
 for(let step=0;step<20&&state.deliveries.length<2;step++)await new Promise(resolve=>setImmediate(resolve));
 try {
  assert.equal(state.deliveries.length,2);
  state.syncGate=null;
  assert.equal((await POST(request(body))).status,409);
  assert.equal((await patch({action:'retry',packageId,expectedVersion:2})).status,200);
 } finally {
  release();
 }
 assert.equal((await first).status,200);
 assert.equal(state.versions.length,2);
 assert.equal(state.versions[1].sheetSyncStatus,'synced');
 assert.equal(state.audit.filter(entry=>entry.action==='original_price_updated').length,1);
 assert.deepEqual(state.deliveries.slice(1).map(entry=>entry.changeId),[packageId+'-v2',packageId+'-v2']);
});
