import test, {beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['app/api/admin/users/route.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'permission-test-adapters',setup(build){
  build.onResolve({filter:/^server-only$/},()=>({path:'empty',namespace:'permissions-test'}));
  build.onResolve({filter:/\/(chatgpt-auth|supabase-rest|store-directory|account-security-server)$/},args=>({path:args.path.split('/').at(-1),namespace:'permissions-test'}));
  build.onLoad({filter:/.*/,namespace:'permissions-test'},args=>({loader:'js',contents:args.path==='account-security-server'?'export async function accountSecurityGate(){return null;} export async function accountAccessGranted(){return true;}':args.path==='chatgpt-auth'?'export async function getChatGPTUser(){return globalThis.__permissionActor;}':args.path==='supabase-rest'?'export async function supabaseRest(path,options){return globalThis.__permissionRest(path,options);} export function supabaseConfig(){return {url:"https://auth.test",secret:"server-test-key"};}':args.path==='store-directory'?'export async function storeDirectory(){return [];} export function storeDetails(){return {};}':'export {};'}));
}}]});
const {GET,PATCH,POST}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
let state;
const request=(body,extra={})=>new Request('https://portal.test/api/admin/users',{method:'PATCH',headers:{origin:'https://portal.test','Content-Type':'application/json',...extra},body:JSON.stringify(body)});
beforeEach(()=>{
  const base={tenant_id:'tenant-a',active:true,module_access_mode:'custom',store_access_mode:'selected',display_name:null,created_at:'2026-10-28',permissions_version:0};
  state={tenantActive:true,reads:[],writes:[],users:[{...base,id:1,email:'owner@test.local',role:'superadmin',can_manage_permissions:false},{...base,id:2,email:'delegate@test.local',role:'manager',can_manage_permissions:true},{...base,id:3,email:'client@test.local',role:'customer',can_manage_permissions:false},{...base,id:4,email:'other@test.local',role:'customer',can_manage_permissions:false}],modules:['calculator','packages','advertising','actions'],stores:[{id:'store-a',name:'A',platform:'Shopee MY'},{id:'store-b',name:'B',platform:'Shopee MY'}],assignments:[{user_id:2,store_id:'store-a'},{user_id:3,store_id:'store-a'},{user_id:4,store_id:'store-b'}]};
  globalThis.__permissionActor={email:'owner@test.local'};
  globalThis.__permissionRest=async(path,options)=>{
    if(path==='rpc/permission_effective_stores'){const b=JSON.parse(options.body),u=state.users.find(user=>user.id===b.p_user_id);return state.tenantActive&&u?.active?state.stores.filter(store=>u.role==='superadmin'||u.store_access_mode==='all'||state.assignments.some(a=>a.user_id===u.id&&a.store_id===store.id)).map(store=>store.id):[];}
    if(path==='rpc/deferred_billing_store_ids')return [];
    if(options?.method==='POST'&&['rpc/save_user_access','rpc/save_user_access_with_overview_sections'].includes(path)){state.writes.push({path,body:JSON.parse(options.body)});if(state.rpcError)throw Error(state.rpcError);return {saved:true};}
    if(options?.method==='POST'&&path==='customer_users'){state.writes.push({path,body:JSON.parse(options.body)});return;}
    assert.equal(options?.method===undefined||['rpc/account_store_setup_v2_available','rpc/account_registered_names_available'].includes(path),true,`Unexpected mutation: ${path}`);
    state.reads.push(path);
    const params = new URLSearchParams(path.split("?")[1]);
    const page = rows => {
      if (!params.has("limit")) return rows;
      const cursor = params.get("id")?.slice(3);
      if (cursor && state.failLaterPage && path.startsWith("user_module_permissions?")) throw Error("later page failed");
      return rows.filter(row => !cursor || (typeof row.id === "number" ? row.id > Number(cursor) : String(row.id) > cursor))
        .slice(0, Math.min(Number(params.get("limit")), state.restCap ?? 500));
    };
    const requestedUserIds = params.get("user_id")?.match(/^in\.\((.*)\)$/)?.[1].split(",").map(Number);
    if(path.startsWith('customer_users?')){const email=path.match(/&email=eq\.([^&]+)/)?.[1];return email?state.users.filter(u=>u.email===decodeURIComponent(email)):page(state.users);}
    if(path.startsWith('tenants?'))return [{active:state.tenantActive,voucher_performance_default:state.voucherDefault===true}];
    if(path.startsWith('tenant_module_permissions?'))return ['overview','design','calculator','packages','advertising','orders','health','protection','actions','live_calendar'].map(module_id=>({module_id,enabled:state.modules.includes(module_id)}));
    if(path.startsWith('user_module_permissions?')){
      const id=Number(path.match(/&user_id=eq\.(\d+)/)?.[1]);
      return page(state.users.flatMap(u=>state.modules.map((module_id,index)=>({id:u.id*100+index,user_id:u.id,module_id,enabled:true})))
        .filter(row=>requestedUserIds ? requestedUserIds.includes(row.user_id) : !id||row.user_id===id));
    }
    if(path.startsWith('stores?'))return page(state.stores);
    if(path.startsWith('user_store_access?')){
      assert.match(path,/enabled=eq.true/);
      const id=Number(path.match(/&user_id=eq\.(\d+)/)?.[1]);
      return page(state.assignments.map((row,index)=>({...row,id:index+1})).filter(row=>requestedUserIds ? requestedUserIds.includes(row.user_id) : !id||row.user_id===id));
    }
    if(path.startsWith('account_billing_unit_versions?'))return [];
    if(path==='rpc/account_store_setup_v2_available')return true;if(path==='rpc/account_registered_names_available')return true;
    throw Error(`Unexpected path ${path}`);
  };
});

test('Super Admin can see the independent switch without adding a default client module',async()=>{
  const response=await GET();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
  const data=await response.json();assert.equal(data.access.isSuperAdmin,true);assert.equal(data.users.find(u=>u.id===2).canManagePermissions,true);assert.equal(data.users.find(u=>u.id===3).canManagePermissions,false);
  assert.deepEqual(data.clientDefaults,state.modules);assert.equal(data.clientDefaults.includes('permission_settings'),false);assert.equal(data.users.find(u=>u.id===3).permissionsVersion,0);
});

test('Voucher Performance uses the canonical tenant default and the atomic per-user Overview RPC in Production', async () => {
  const prior = process.env.DASHBOARD_ENVIRONMENT;
  process.env.DASHBOARD_ENVIRONMENT = 'production';
  try {
    state.users.forEach(user => { user.can_view_voucher_performance = false; user.voucher_performance_override = null; });
    state.modules.push('overview');
    const payload = {id:3, displayName:'Client', role:'customer', active:true, moduleAccessMode:'custom',
      enabledModules:['overview'], storeAccessMode:'selected', storeIds:['store-a'], canManagePermissions:false,
      expectedVersion:0, requestId:'e6454d2d-fcc2-4ce5-9de2-01e815d2a0ee'};
    const settings = await (await GET()).json();
    assert.equal(settings.access.canConfigureVoucherPerformance, true);
    assert.equal(settings.clientDefaults.includes('overview_voucher_performance'), false);
    assert.equal(settings.users.find(user=>user.id===3).enabledModules.includes('overview_voucher_performance'), false);
    state.voucherDefault=true;
    const inheritedSettings=await (await GET()).json();
    assert.equal(inheritedSettings.clientDefaults.includes('overview_voucher_performance'),true);
    assert.equal(inheritedSettings.users.find(user=>user.id===3).enabledModules.includes('overview_voucher_performance'),false);
    assert.equal((await PATCH(request({...payload, overviewSections:{voucherPerformance:'true'}}))).status, 400);
    globalThis.__permissionActor={email:'delegate@test.local'};
    assert.equal((await PATCH(request({...payload, overviewSections:{voucherPerformance:true}}))).status, 403);
    globalThis.__permissionActor={email:'owner@test.local'};
    assert.equal((await PATCH(request({...payload, overviewSections:{voucherPerformance:true}}))).status, 200);
    assert.equal(state.writes.length,1);
    assert.equal(state.writes[0].path,'rpc/save_user_access_with_overview_sections');
    assert.deepEqual(state.writes[0].body.p_sections,{voucherPerformance:true});
    assert.deepEqual(state.writes[0].body.p_payload.enabledModules,['overview']);
    process.env.DASHBOARD_ENVIRONMENT = 'local';
    assert.equal((await PATCH(request({...payload, overviewSections:{voucherPerformance:true}}))).status, 400);
  } finally {
    if (prior === undefined) delete process.env.DASHBOARD_ENVIRONMENT;
    else process.env.DASHBOARD_ENVIRONMENT = prior;
  }
});
test('Explicit delegate sees only manageable customer accounts and authorized stores',async()=>{
  globalThis.__permissionActor={email:'delegate@test.local'};const response=await GET();assert.equal(response.status,200);const data=await response.json();
  assert.deepEqual(data.users.map(u=>u.id),[3]);assert.deepEqual(data.stores.map(s=>s.id),['store-a']);assert.equal(data.access.isSuperAdmin,false);assert.equal(data.access.canManageDefaults,false);
  state.users[2].can_manage_permissions=true;assert.deepEqual((await (await GET()).json()).users,[]);
});
test('Grant is deny-by-default for every non-Super Admin, including manager role defaults',async()=>{
  globalThis.__permissionActor={email:'delegate@test.local'};state.users[1].can_manage_permissions=false;state.users[1].module_access_mode='role_default';
  assert.equal((await GET()).status,403);state.users[1].can_manage_permissions=true;state.users[1].active=false;assert.equal((await GET()).status,403);
  state.users[1].active=true;state.tenantActive=false;assert.equal((await GET()).status,403);globalThis.__permissionActor=null;assert.equal((await GET()).status,401);assert.equal(state.writes.length,0);
});
test('User save uses one atomic RPC and authenticated scope; client cannot inject tenant or actor',async()=>{
  const response=await PATCH(request({id:3,displayName:'Client',role:'customer',active:true,moduleAccessMode:'custom',enabledModules:state.modules,storeAccessMode:'selected',storeIds:['store-a'],canManagePermissions:true,expectedVersion:0,requestId:'e6454d2d-fcc2-4ce5-9de2-01e815d2a0ee',tenant:'evil',actor:'evil',email:'evil@test.local'}));
  assert.equal(response.status,200);assert.equal(state.writes.length,1);const write=state.writes[0];assert.equal(write.path,'rpc/save_user_access');assert.equal(write.body.p_tenant,'tenant-a');assert.equal(write.body.p_actor,'owner@test.local');assert.equal(write.body.p_target_id,3);assert.equal(write.body.p_payload.canManagePermissions,true);assert.equal('tenant' in write.body.p_payload,false);assert.equal('email' in write.body.p_payload,false);
});
test('Store Health passes through the atomic save only for a Super Admin with a boolean choice', async () => {
 const payload = {id:3, displayName:'Client', role:'customer', active:true,
  moduleAccessMode:'role_default', enabledModules:['packages'], storeAccessMode:'selected', storeIds:['store-a'],
  canManagePermissions:false, expectedVersion:0, requestId:'e6454d2d-fcc2-4ce5-9de2-01e815d2a0ee'};
 assert.equal((await PATCH(request({...payload, storeHealthAccess:'true'}))).status, 400);
 assert.equal((await PATCH(request({...payload, storeHealthAccess:true, role:'superadmin'}))).status, 400);
 globalThis.__permissionActor = {email:'delegate@test.local'};
 assert.equal((await PATCH(request({...payload, storeHealthAccess:true}))).status, 403);
 assert.equal(state.writes.length, 0);
 globalThis.__permissionActor = {email:'owner@test.local'};
 assert.equal((await PATCH(request({...payload, storeHealthAccess:true}))).status, 200);
 assert.equal(state.writes.length, 1);
 assert.equal(state.writes[0].path, 'rpc/save_user_access');
 assert.equal(state.writes[0].body.p_payload.storeHealthAccess, true);
 assert.deepEqual(state.writes[0].body.p_payload.enabledModules, ['packages']);
});

test('Forged requests and malformed identifiers never mutate; RPC errors stay visible and private',async()=>{
  assert.equal((await PATCH(request({id:3},{origin:'https://evil.test'}))).status,403);assert.equal((await PATCH(request({id:'3'}))).status,400);assert.equal(state.writes.length,0);
  state.rpcError='PERMISSION_SCOPE: hidden database details';const response=await PATCH(request({id:3}));assert.equal(response.status,403);assert.doesNotMatch(JSON.stringify(await response.json()),/hidden database/);
});
test('Delegate cannot create a privileged role; duplicate login does not touch existing users',async()=>{
  globalThis.__permissionActor={email:'delegate@test.local'};
  assert.equal((await POST(request({email:'new@test.local',role:'superadmin'}))).status,403);
  assert.equal((await POST(request({email:'client@test.local',role:'customer'}))).status,409);assert.equal(state.writes.length,0);
});

test('Store metadata exposes distinct saved Platform and Billing names without replacing either',async()=>{
 const original=globalThis.__permissionRest;globalThis.__permissionRest=async(path,options)=>path.startsWith('account_billing_unit_versions?')?[{roster_key:'store:store-a',legal_entity:'Platform Company',billing_registered_name:'Billing Company',change_action:'company',version:'2',store_id:'store-a',effective_month:'2026-10-01'}]:original(path,options);
 const response=await GET();assert.equal(response.status,200);const data=await response.json();assert.equal(data.accountRegisteredNamesAvailable,true);const unit=data.stores.find(store=>store.id==='store-a').accountUnit;assert.equal(unit.legalEntity,'Platform Company');assert.equal(unit.billingEntity,'Billing Company');
});

test('GET loads complete permissions even when the REST cap is below the requested page size', async () => {
  state.restCap = 250;
  const template = state.users[2];
  for (let id = 5; id <= 275; id++) {
    state.users.push({...template, id, email: `client-${id}@test.local`});
    state.assignments.push({user_id:id,store_id:'store-b'});
  }
  const response = await GET();
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.users.length, 275);
  assert.equal(data.users.filter(user => user.enabledModules.includes('actions')).length, 275);
  assert.deepEqual(data.users.find(user => user.id === 275).storeIds, ['store-b']);
  assert.deepEqual(data.clientDefaults, state.modules);
  assert.deepEqual(state.writes, []);
  state.failLaterPage = true;
  assert.equal((await GET()).status, 503);
});

test('explicit role-default sections and notification access use one authenticated atomic write', async () => {
 const payload = {
  id:2, displayName:'Manager', role:'manager', active:true, moduleAccessMode:'role_default',
  enabledModules:['overview','packages'], storeAccessMode:'selected', storeIds:['store-a'],
  canManagePermissions:false, expectedVersion:0, requestId:'c35a453c-ec91-4f42-87fa-d4a8ed90cb85',
  overviewSections:{overview_leaderboard:true,notificationCenter:false},
 };
 assert.equal((await PATCH(request({...payload,overviewSections:{custom:true}}))).status,400);
 globalThis.__permissionActor={email:'delegate@test.local'};
 assert.equal((await PATCH(request(payload))).status,403);
 assert.equal(state.writes.length,0);
 globalThis.__permissionActor={email:'owner@test.local'};
 assert.equal((await PATCH(request(payload))).status,200);
 assert.equal(state.writes.length,1);
 const [{path,body}]=state.writes;
 assert.equal(path,'rpc/save_user_access_with_overview_sections');
 assert.deepEqual(body.p_sections,payload.overviewSections);
 assert.deepEqual(body.p_payload.enabledModules,['overview','packages']);
 assert.equal(body.p_payload.moduleAccessMode,'role_default');
 assert.ok(!('overviewSections' in body.p_payload));
});
