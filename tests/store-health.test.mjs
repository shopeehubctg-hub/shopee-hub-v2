import test,{beforeEach} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {createHash} from 'node:crypto';
async function load(file,plugins=[]){const result=await build({entryPoints:[file],bundle:true,write:false,platform:'node',format:'esm',plugins});return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));}
const {buildStoreHealth,healthMetricText}=await load('app/store-health-model.ts');
const registry=[{id:'one',tenant_id:'j-packaging',name:'Current store',display_name:'Selector label',bigseller_name:'source name',platform:'Shopee MY'}];const resolver=name=>name==='source name'?registry[0]:null;const metricRow=(patch={})=>({check_date:'2026-10-29',store_name:'source name',platform:'Shopee',created_at:'2026-10-29T12:00:00Z',penalty_points:0,nfr:'0',lsr:0,fhr:'100',response_rate:100,rating:'4.95',failing:[],...patch});
test('latest check uses validated actual metrics and current Store Selector label; workflow status never means healthy',()=>{const data=buildStoreHealth([metricRow({check_date:'2026-10-28',rating:3}),metricRow({status:'sent',target_group_names:['private-group'],status_note:'private-note',sent_at:'private'})],resolver,new Set(['one']),'2026-10-30');assert.equal(data.stores.length,1);assert.equal(data.latestCheckDate,'2026-10-29');assert.equal(data.stores[0].storeName,'Selector label');assert.equal(data.stores[0].metrics.rating,4.95);assert.equal(data.stores[0].state,'no_flags');assert.doesNotMatch(JSON.stringify(data),/sent|private|target_group|status_note|store_name/);assert.equal(healthMetricText(null,'nfr'),'—');});
test('known failing keys drive attention, never raw lines; null/invalid/incomplete is never healthy',()=>{const row=buildStoreHealth([metricRow({penalty_points:7,fhr:null,failing:[{key:'penalty_points',line:'DO NOT RETURN private phone'},{key:'fhr',line:'<script>bad</script>'},{key:'penalty_points'}],status:'notRequired'})],resolver,new Set(['one']),'2026-10-30').stores[0];assert.equal(row.state,'attention');assert.deepEqual(row.flags,['penalty_points','fhr']);assert.equal(row.metrics.fhr,null);assert.doesNotMatch(JSON.stringify(row),/line|script|private|notRequired/);
 for(const patch of [{nfr:null},{lsr:'N/A'},{fhr:101},{response_rate:-1},{rating:6},{penalty_points:0.5},{nfr:''},{failing:null},{failing:[{key:'unknown-private-field',line:'secret'}]}]){const value=buildStoreHealth([metricRow(patch)],resolver,new Set(['one']),'2026-10-30').stores[0];assert.equal(value.state,'incomplete');assert.notEqual(value.state,'no_flags');}
});
test('unknown/ambiguous names, unauthorized stores, invalid/future dates and conflicting latest snapshots fail closed',()=>{assert.equal(buildStoreHealth([metricRow()],()=>null,new Set(['one']),'2026-10-30').stores.length,0);assert.equal(buildStoreHealth([metricRow()],resolver,new Set(), '2026-10-30').stores.length,0);assert.equal(buildStoreHealth([metricRow({check_date:'2026-11-01'}),metricRow({check_date:'2026-02-30'})],resolver,new Set(['one']),'2026-10-30').stores.length,0);const conflict=buildStoreHealth([metricRow(),metricRow({rating:1})],resolver,new Set(['one']),'2026-10-30').stores[0];assert.equal(conflict.state,'incomplete');assert.ok(Object.values(conflict.metrics).every(value=>value===null));});
const api=await load('app/api/store-health/route.ts',[{name:'health-adapters',setup(b){b.onResolve({filter:/^(server-only|.*\/(chatgpt-auth|supabase-rest))$/},args=>({path:args.path.split('/').at(-1),namespace:'health-test'}));b.onLoad({filter:/.*/,namespace:'health-test'},({path})=>({contents:path==='server-only'?'':path==='chatgpt-auth'?'export const getChatGPTUser=async()=>globalThis.healthFixture.actor;':'export const supabaseRest=async(path,init)=>globalThis.healthFixture.rest(path,init);'}));}}]);
let state;beforeEach(()=>{process.env.VERCEL_ENV='preview';process.env.DASHBOARD_ENVIRONMENT='staging';process.env.SUPABASE_URL='https://ubjfuveoqbvouryldqfu.supabase.co';process.env.SUPABASE_SECRET_KEY='synthetic-health-test-secret';process.env.STAGING_SUPABASE_SECRET_SHA256=createHash('sha256').update(process.env.SUPABASE_SECRET_KEY).digest('hex');delete process.env.DATABASE_URL;state={actor:{email:'admin@example.invalid'},member:{id:1,tenant_id:'j-packaging',active:true,role:'superadmin'},tenantActive:true,reads:[],registry:[...registry],health:[metricRow({failing:[{key:'response_rate',line:'secret raw notification'}],status:'sent',target_group_names:['secret-group']})]};state.rest=async(path,init)=>{state.reads.push(path);if(path==='rpc/permission_effective_stores')return state.allowedIds??['one'];if(path==='rpc/permission_effective_modules'){
 assert.deepEqual(JSON.parse(init.body),{p_tenant:state.member.tenant_id,p_user_id:state.member.id});
 return [...(state.healthGranted?['health']:[]),...(state.overviewGranted?['overview']:[])];
}assert.equal(init,undefined);if(path.startsWith('customer_users?'))return [state.member];if(path.startsWith('tenants?'))return [{active:state.tenantActive}];if(path.startsWith('stores?'))return state.registry;if(path.startsWith('link_directory_stores?'))return [];if(path.startsWith('store_health_snapshots?')){assert.doesNotMatch(path,/target_group_names|status_note|sent_at/);const params=new URL(path,'https://rest.test').searchParams;if(params.get('select')==='check_date')return state.health.filter(row=>row.check_date<=params.get('check_date').slice(4)).sort((a,b)=>b.check_date.localeCompare(a.check_date)).slice(0,1).map(row=>({check_date:row.check_date}));return state.health.filter(row=>row.check_date===params.get('check_date').slice(3));}throw Error('Unexpected '+path);};globalThis.healthFixture=state;});
const request=(id='all')=>new Request('https://stage.test/api/store-health?storeId='+id);
test('API guards isolated deployment, active owner membership, feature grant and active tenant before reading unscoped health source',async()=>{for(const update of [()=>state.actor=null,()=>state.member.active=false,()=>state.member.role='manager',()=>state.member.tenant_id='test-staging',()=>state.tenantActive=false]){update();const response=await api.GET(request());assert.ok([401,403].includes(response.status));assert.ok(!state.reads.some(path=>path.startsWith('store_health_snapshots?')));state.actor={email:'admin@example.invalid'};state.member={id:1,tenant_id:'j-packaging',active:true,role:'superadmin'};state.tenantActive=true;state.reads=[];}
 process.env.VERCEL_ENV='production';process.env.DASHBOARD_ENVIRONMENT='production';process.env.SUPABASE_URL='https://zwnmonnbmqncwoytdigd.supabase.co';assert.equal((await api.GET(request())).status,200);assert.ok(state.reads.some(path=>path.startsWith('store_health_snapshots?')));
});
test('API returns mapped health metrics only, applies selected-store permission, and rejects global name ambiguity',async()=>{let response=await api.GET(request('one'));assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/private.*no-store/);let data=await response.json();assert.equal(data.stores[0].storeName,'Selector label');assert.equal(data.stores[0].state,'attention');assert.doesNotMatch(JSON.stringify(data),/secret|line|target_group|sent/);state.reads=[];assert.equal((await api.GET(request('foreign'))).status,403);assert.ok(!state.reads.some(path=>path.startsWith('store_health_snapshots?')));
 state.registry.push({id:'foreign',tenant_id:'test-staging',name:'source name',platform:'Shopee MY'});response=await api.GET(request());data=await response.json();assert.equal(data.stores.length,0);
});

test('daily API never revives an older store snapshot when the newest check day has no mapped data',async()=>{state.health=[metricRow({check_date:'2026-10-28'}),metricRow({check_date:'2026-10-29',store_name:'unmapped new check'})];const response=await api.GET(request('one'));assert.equal(response.status,200);assert.deepEqual((await response.json()).stores,[]);assert.ok(state.reads.some(path=>path.includes('select=check_date&platform=eq.Shopee&check_date=lte.')));assert.ok(state.reads.some(path=>path.includes('check_date=eq.2026-10-29')));});

test('platform dimension never maps Shopee source metrics to Lazada/TikTok or non-Shopee source rows',()=>{for(const platform of ['Lazada','TikTok Shop','ShopeeHub'])assert.equal(buildStoreHealth([metricRow()],()=>({...registry[0],platform}),new Set(['one']),'2026-10-30').stores.length,0);assert.equal(buildStoreHealth([metricRow({platform:'Lazada'})],resolver,new Set(['one']),'2026-10-30').stores.length,0);assert.equal(buildStoreHealth([metricRow()],()=>({...registry[0],platform:'Shopee SG'}),new Set(['one']),'2026-10-30').stores.length,1);});

test('ordinary members need the feature and see only currently authorized stores',async()=>{
 state.member.role='manager';
 assert.equal((await api.GET(request())).status,403);
 state.healthGranted=true;
 assert.equal((await api.GET(request())).status,403);
 state.overviewGranted=true;
 state.registry.push({id:'other',tenant_id:'j-packaging',name:'other source',platform:'Shopee MY'});
 state.health.push(metricRow({store_name:'other source'}));
 const result=await api.GET(request());
 assert.equal(result.status,200);
 assert.deepEqual((await result.json()).stores.map(store=>store.storeId),['one']);
 assert.equal((await api.GET(request('other'))).status,403);
 state.allowedIds=[];
 assert.deepEqual((await (await api.GET(request())).json()).stores,[]);
});

test('Overview health checks both modules and includes only active authorized Shopee stores in coverage', async () => {
 const req=(storeId='all')=>new Request('https://stage.test/api/store-health?view=overview&storeId='+storeId);
 state.member.role='manager';
 state.healthGranted=true;
 assert.equal((await api.GET(req())).status,403);
 assert.ok(!state.reads.some(path=>path.startsWith('store_health_snapshots?')));
 state.overviewGranted=true;
 const registered=(id,platform='Shopee MY',service_status='active')=>({
   id,tenant_id:'j-packaging',name:id,platform,service_status,
 });
 state.registry=[{...registry[0],service_status:'active'},registered('incomplete'),registered('missing'),
   registered('ended','Shopee MY','ended'),registered('foreign'),registered('lazada','Lazada MY')];
 state.allowedIds=['one','incomplete','missing','ended','lazada'];
 state.health.push(metricRow({store_name:'incomplete',nfr:null}),metricRow({store_name:'ended'}),metricRow({store_name:'foreign'}));
 const response=await api.GET(req());
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/private.*no-store/);
 const summary=await response.json();
 assert.equal(summary.eligibleStores,3);
 assert.equal(summary.reportedStores,2);
 assert.equal(summary.metricsAvailable,11);
 assert.equal(summary.expectedMetrics,18);
 assert.deepEqual(summary.counts,{attention:1,incomplete:1,missing:1,noFlags:0});
 assert.deepEqual(summary.flaggedStores.map(store=>store.id),['one']);
 assert.equal(summary.stores,undefined);
 assert.equal((await api.GET(req('foreign'))).status,403);
 const single=await (await api.GET(req('one'))).json();
 assert.equal(single.eligibleStores,1);
 assert.equal(single.selectedStore.state,'attention');
 assert.deepEqual(single.selectedStore.flags,[{key:'response_rate',value:100}]);
 const missing=await (await api.GET(req('missing'))).json();
 assert.equal(missing.reportedStores,0);
 assert.equal(missing.counts.noFlags,0);
 assert.equal(missing.latestCheckDate,null);
});

test('full Overview health denies Health-only access and returns six scoped metrics or an explicit missing check', async () => {
 const req=(storeId='all')=>new Request('https://stage.test/api/store-health?view=overview&details=1&storeId='+storeId);
 state.member.role='manager';
 state.overviewGranted=true;
 assert.equal((await api.GET(req())).status,403);
 assert.ok(!state.reads.some(path=>path.startsWith('store_health_snapshots?')));
 state.healthGranted=true;
 state.overviewGranted=false;
 assert.equal((await api.GET(req())).status,403);
 assert.ok(!state.reads.some(path=>path.startsWith('store_health_snapshots?')));
 state.overviewGranted=true;
 state.registry=[{...registry[0],service_status:'active'},...['missing','foreign'].map(id=>({
   id,tenant_id:'j-packaging',name:id,platform:'Shopee MY',service_status:'active',
 }))];
 state.allowedIds=['one','missing'];
 state.health.push(metricRow({store_name:'foreign',rating:1}));
 const response=await api.GET(req());
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/private.*no-store/);
 const result=await response.json();
 assert.deepEqual(result.storeChecks.map(row=>row.storeId),['one','missing']);
 assert.deepEqual(result.storeChecks[0].check.metrics,{
   penalty_points:0,nfr:0,lsr:0,fhr:100,response_rate:100,rating:4.95,
 });
 assert.deepEqual(result.storeChecks[0].check.flags,['response_rate']);
 assert.equal(result.storeChecks[1].check,null);
 assert.doesNotMatch(JSON.stringify(result),/foreign|secret|target_group/);
 assert.equal((await api.GET(req('foreign'))).status,403);
 const selected=await (await api.GET(req('one'))).json();
 assert.deepEqual(selected.storeChecks.map(row=>row.storeId),['one']);
 state.allowedIds=[];
 assert.deepEqual((await (await api.GET(req())).json()).storeChecks,[]);
});
