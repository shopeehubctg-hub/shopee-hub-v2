import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';

const {JSDOM}=await import(process.env.BD_DOM_TEST_JSDOM??'jsdom');
const source=`import React,{act} from 'react';import {createRoot} from 'react-dom/client';
import {AccountSecurityProvider} from './app/account-security-context';import {FeePlansProvider} from './app/fee-plan-context';import {PermissionSettings} from './app/permission-settings';
export {React,act,createRoot};export const App=()=> <AccountSecurityProvider enabled={false}><FeePlansProvider><PermissionSettings accountSetupPreview={true} initialEnabledModules={[]}/></FeePlansProvider></AccountSecurityProvider>;`;
const compiled=execFileSync('node_modules/.bin/esbuild',['--bundle','--format=esm','--platform=node','--target=node22','--loader=tsx','--loader:.css=empty','--jsx=automatic'],{input:source,maxBuffer:10*1024*1024});
const {React,act,createRoot,App}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

const user=(overrides={})=>({id:2,email:'customer@example.test',displayName:'Customer',role:'customer',active:true,moduleAccessMode:'custom',storeAccessMode:'selected',enabledModules:['overview'],storeIds:['shopee-one'],createdAt:'2026-10-01',canManagePermissions:false,editable:true,permissionsVersion:1,...overrides});
const data=(superAdmin,overrides={})=>({users:[user()],stores:[{id:'shopee-one',name:'One',platform:'Shopee MY'}],clientDefaults:[],accountSettingsAvailable:false,
  access:{isSuperAdmin:superAdmin,canManageStores:superAdmin,canManageDefaults:superAdmin,grantableModules:['overview'],...overrides}});

async function withApp(fetchMock,run){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://portal.test/'});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 dom.window.HTMLElement.prototype.attachEvent=function(){};dom.window.HTMLElement.prototype.detachEvent=function(){};
 const keys=['window','document','navigator','HTMLElement','Event','MouseEvent','MessageChannel','requestAnimationFrame','IS_REACT_ACT_ENVIRONMENT'];
 const saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const NativeChannel=globalThis.MessageChannel;const channels=[];
 const previousFetch=globalThis.fetch;
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='requestAnimationFrame'?callback=>callback():key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 globalThis.MessageChannel=class extends NativeChannel{constructor(){super();channels.push(this);}};
 globalThis.fetch=fetchMock;
 const root=createRoot(document.querySelector('#root'));
 const click=async element=>act(async()=>{element.dispatchEvent(new MouseEvent('click',{bubbles:true}));await Promise.resolve();});
 const change=async(element,value)=>act(()=>{if(element.type==='checkbox')element.checked=value;else element.value=value;element.dispatchEvent(new Event('change',{bubbles:true}));});
 try{await act(()=>root.render(React.createElement(App)));await act(async()=>{});await run({click,change});}
 finally{await act(()=>root.unmount());for(const channel of channels){channel.port1.close();channel.port2.close();}globalThis.fetch=previousFetch;for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);}dom.window.close();}
}

test('Super Admin can independently grant Permission Settings; default is off',async()=>{
 const response=data(true);let posted=null;
 await withApp(async(url,init={})=>{
  if(url==='/api/admin/users'&&init.method==='PATCH'){posted=JSON.parse(init.body);return Response.json({...response,users:[user({canManagePermissions:true})]});}
  if(url==='/api/admin/users')return Response.json(response);
  throw Error(`Unexpected fetch ${url}`);
 },async({click,change})=>{
  assert.ok([...document.querySelectorAll('.access-tabs button')].some(button=>button.textContent.trim()==='Stores'));
  await click(document.querySelector('.user-access-row .edit-access'));
  const toggle=[...document.querySelectorAll('.access-modal label')].find(label=>label.textContent.includes('Permission Settings'))?.querySelector('input');
  assert.ok(toggle);assert.equal(toggle.checked,false);
  const section = [...document.querySelectorAll('.access-check-grid.modules label')]
    .find(label => label.textContent.trim() === 'Payment Insights')?.querySelector('input');
  assert.ok(section);
  assert.equal(section.checked,false);
  await click(toggle);
  assert.equal(toggle.checked,true);
  await click([...document.querySelectorAll('.access-modal button')].find(button=>button.textContent.trim()==='Save user access'));
  await act(async()=>{});
  assert.equal(posted.canManagePermissions,true);
  assert.equal(posted.expectedVersion,1);
  assert.match(posted.requestId,/^[0-9a-f-]{36}$/);
  assert.equal(posted.moduleAccessMode,'custom');
  assert.equal(posted.enabledModules.includes('permission_settings'),false);
  assert.equal(posted.enabledModules.includes('overview_payment_gateway'),false);
 });
});

for (const mode of ['role_default', 'custom']) {
 test(`Super Admin can grant and revoke Store Health in Manage with ${mode} access`, async () => {
  const member = user({moduleAccessMode:mode, enabledModules:['overview', 'packages']});
  const response = {...data(true), users:[member]};
  const writes = [];
  await withApp(async (url, init={}) => {
   assert.equal(url, '/api/admin/users');
   if (init.method === 'PATCH') {
    const payload = JSON.parse(init.body);
    writes.push(payload);
    member.enabledModules = payload.storeHealthAccess ? ['overview', 'packages', 'health'] : ['overview', 'packages'];
    member.hasExplicitStoreHealth = payload.storeHealthAccess;
    member.permissionsVersion++;
   }
   return Response.json(response);
  }, async ({click}) => {
   const manage = () => document.querySelector('.user-access-row .edit-access');
   const checkbox = () => [...document.querySelectorAll('.access-modal label')]
    .find(label => label.textContent.trim() === 'Store Health')?.querySelector('input');
   const save = () => [...document.querySelectorAll('.access-modal button')]
    .find(button => button.textContent.trim() === 'Save user access');
   await click(manage());
   assert.ok(checkbox());
   assert.equal(checkbox().disabled, false);
   assert.equal(checkbox().checked, false);
   await click(checkbox());
   assert.equal(checkbox().checked, true);
   assert.equal(writes.length, 0);
   await click(save());
   assert.equal(writes[0].storeHealthAccess, true);
   assert.equal(writes[0].moduleAccessMode, mode);
   assert.deepEqual(writes[0].storeIds, ['shopee-one']);
   await click(manage());
   assert.equal(checkbox().checked, true);
   await click(checkbox());
   await click(save());
   assert.equal(writes[1].storeHealthAccess, false);
   assert.equal(writes[1].expectedVersion, 2);
   assert.deepEqual(writes[1].enabledModules, ['overview', 'packages']);
  });
 });
}

test('Client defaults show Store Health as individually managed and cannot save it as a default', async () => {
 const response=data(true);
 const writes=[];
 await withApp(async (url, init={}) => {
  if (url==='/api/admin/permissions' && init.method==='PATCH') {
   const payload=JSON.parse(init.body);
   writes.push(payload.enabledModules);
   response.clientDefaults=payload.enabledModules;
   return Response.json(payload);
  }
  assert.equal(url,'/api/admin/users');
  return Response.json(response);
 }, async ({click}) => {
  const button=label=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===label);
  await click(button('Client module defaults'));
  const health=document.querySelector('[role="switch"][aria-label="Store Health"]');
  assert.equal(health,null);
  assert.match(document.querySelector('.permission-list').textContent,/Managed separately.*Store Health/s);
  await click(button('Enable all'));
  await click(button('Save defaults'));
  assert.equal(writes[0].length,9);
  assert(!writes[0].includes('health'));
 });
});

test('delegate sees only assigned people and grantable modules, with restricted role and scope controls',async()=>{
 const response=data(false);response.users.push(user({id:3,email:'protected@example.test',editable:false}));
 let posted=null;
 await withApp(async(url,init={})=>{
  if(url==='/api/admin/users'&&init.method==='PATCH'){posted=JSON.parse(init.body);return Response.json(response);}
  return url==='/api/admin/users'?Response.json(response):Promise.reject(Error(`Unexpected fetch ${url}`));
 },async({click})=>{
  const tabs=[...document.querySelectorAll('.access-tabs button')].map(button=>button.textContent.trim());
  assert.deepEqual(tabs,['Users & roles']);
  assert.equal(document.querySelectorAll('.user-access-row .edit-access')[1].disabled,true);
  await click(document.querySelector('.user-access-row .edit-access'));
  const modal=document.querySelector('.access-modal');
  assert.equal(modal.textContent.includes('Permission Settings'),false);
  assert.equal([...modal.querySelectorAll('label')].some(label=>label.textContent.trim()==='Role'),false);
  assert.equal(modal.textContent.includes('Role defaults'),false);
  assert.equal(modal.textContent.includes('All stores'),false);
  assert.equal(modal.querySelectorAll('.access-check-grid.modules label').length,1);
  await click([...modal.querySelectorAll('button')].find(button=>button.textContent.trim()==='Save user access'));
  assert.equal(posted.moduleAccessMode,'custom');assert.equal(posted.storeAccessMode,'selected');
  assert.deepEqual(posted.enabledModules,['overview']);
  assert.equal('role' in posted,false);assert.equal('canManagePermissions' in posted,false);
  await click([...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='+ Add user'));
  assert.equal([...document.querySelectorAll('.access-modal label')].some(label=>label.textContent.trim()==='Role'),false);
 });
});

test('load and save errors stay visible and keep the editor usable',async()=>{
 let loadCount=0;let saveCount=0;const requestIds=[];
 await withApp(async(url,init={})=>{
  if(url==='/api/admin/users'&&init.method==='PATCH'){
   requestIds.push(JSON.parse(init.body).requestId);
   saveCount++;if(saveCount===1)return Response.json({error:'Access changed. Refresh first.'},{status:409});
   throw Error('Network unavailable');
  }
  if(url==='/api/admin/users'){
   loadCount++;return loadCount===1?Response.json({error:'Unable to load users'},{status:503}):Response.json(data(true));
  }
  throw Error(`Unexpected fetch ${url}`);
 },async({click})=>{
  assert.match(document.querySelector('[role="alert"]').textContent,/Unable to load users/);
  await click([...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Retry'));
  await act(async()=>{});
  assert.equal(document.querySelector('.permission-page>.access-error'),null);
  await click(document.querySelector('.user-access-row .edit-access'));
  const save=()=>[...document.querySelectorAll('.access-modal button')].find(button=>button.textContent.trim()==='Save user access');
  await click(save());await act(async()=>{});
  assert.match(document.querySelector('.access-modal [role="alert"]').textContent,/Access changed/);
  assert.ok(document.querySelector('.access-modal'));assert.equal(save().disabled,false);
  await click(save());await act(async()=>{});
  assert.match(document.querySelector('.access-modal [role="alert"]').textContent,/try again/);
  assert.ok(document.querySelector('.access-modal'));assert.equal(save().disabled,false);
  assert.equal(requestIds[0],requestIds[1]);
 });
});

test('initial permissions request shows loading instead of zero users or premature actions',async()=>{
 let resolveRequest;
 await withApp(()=>new Promise(resolve=>{resolveRequest=resolve;}),async()=>{
  assert.match(document.body.textContent,/Loading permissions/);
  assert.doesNotMatch(document.body.textContent,/0 portal users|Add user/);
  await act(async()=>resolveRequest(Response.json(data(true))));
  assert.doesNotMatch(document.body.textContent,/Loading permissions/);
  assert.match(document.body.textContent,/1 portal users/);
 });
});

test('Edit Store shows separate registered names and capability-gates billing input',async()=>{
 const response=data(true);response.accountSettingsAvailable=true;response.accountRegisteredNamesAvailable=true;response.stores[0].accountUnit={rosterKey:'r1',legalEntity:'Platform Legal Co',billingEntity:'Billing Legal Co',latestVersion:'7'};
 await withApp(async(url)=>{if(url==='/api/admin/users')return Response.json(response);throw Error('Unexpected '+url);},async({click})=>{
 await click([...document.querySelectorAll('.access-tabs button')].find(button=>button.textContent.trim()==='Stores'));
 await click(document.querySelector('.directory-menu summary'));await click([...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Edit details'));
 const field=label=>[...document.querySelectorAll('.access-modal label')].find(node=>node.textContent.startsWith(label))?.querySelector('input');
 assert.equal(field('Registered Name (Platform)').value,'Platform Legal Co');assert.equal(field('Registered Name (Billing)').value,'Billing Legal Co');assert.equal(field('Registered Name (Billing)').disabled,false);
 });
 response.accountRegisteredNamesAvailable=false;await withApp(async()=>Response.json(response),async({click})=>{await click([...document.querySelectorAll('.access-tabs button')].find(button=>button.textContent.trim()==='Stores'));await click(document.querySelector('.directory-menu summary'));await click([...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Edit details'));const billing=[...document.querySelectorAll('.access-modal label')].find(node=>node.textContent.startsWith('Registered Name (Billing)')).querySelector('input');assert.equal(billing.disabled,true);assert.equal(billing.value,'Billing Legal Co');});
});

test('store directory filters country and service status without changing stores',async()=>{
 const response=data(true);response.stores=[{id:'shopee-my',name:'Alpha MY',platform:'Shopee MY',serviceStatus:'active'},{id:'shopee-sg',name:'Alpha SG',platform:'Shopee SG',serviceStatus:'active'},{id:'shopee-ended',name:'Beta MY',platform:'Shopee MY',serviceStatus:'ended'}];let writes=0;
 await withApp(async(_url,init={})=>{if(init.method)writes++;return Response.json(response);},async({click,change})=>{
 await click([...document.querySelectorAll('.access-tabs button')].find(button=>button.textContent.trim()==='Stores'));
 const rows=()=>[...document.querySelectorAll('table[aria-label="Store directory"] tbody tr')];assert.equal(rows().length,3);
 await change(document.querySelector('[aria-label="Filter stores by country"]'),'SG');assert.equal(rows().length,1);assert.match(rows()[0].textContent,/Alpha SG/);
 await change(document.querySelector('[aria-label="Filter stores by country"]'),'all');await change(document.querySelector('[aria-label="Filter stores by service status"]'),'ended');assert.equal(rows().length,1);assert.match(rows()[0].textContent,/Beta MY/);assert.equal(writes,0);const summary=document.querySelector('.directory-menu summary');await click(summary);assert.equal(summary.parentElement.open,true);assert.equal(document.querySelector('.directory-menu-item').getAttribute('aria-label'),'Edit details for Beta MY');await act(()=>summary.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(summary.parentElement.open,false);assert.equal(document.activeElement,summary);
 });
});

test('access filters find deviations and standard preset saves the four modules for a manager', async () => {
  const standard = ['calculator', 'packages', 'advertising', 'actions'];
  const response = data(true);
  response.users = [
    user({displayName: 'Standard customer', enabledModules: standard}),
    user({id: 3, displayName: 'Manager with extra access', role: 'manager', enabledModules: [...standard, 'overview']}),
    user({id: 4, displayName: 'Customer missing access', enabledModules: standard.slice(0, 3)}),
  ];
  let posted;
  await withApp(async (url, init = {}) => {
    assert.equal(url, '/api/admin/users');
    if (init.method === 'PATCH') {
      posted = JSON.parse(init.body);
      response.users[1] = {...response.users[1], enabledModules: posted.enabledModules};
    }
    return Response.json(response);
  }, async ({click, change}) => {
    const filter = document.querySelector('.access-module-filter select');
    const visible = () => [...document.querySelectorAll('.user-access-row h3')].map(node => node.textContent);
    await change(filter, 'missing_standard');
    assert.deepEqual(visible(), ['Customer missing access']);
    await change(filter, 'outside_standard');
    assert.deepEqual(visible(), ['Manager with extra access']);
    await click(document.querySelector('.user-access-row .edit-access'));
    const button = text => [...document.querySelectorAll('.access-modal button')].find(node => node.textContent.trim() === text);
    await click(button('Set four standard modules'));
    await click(button('Save user access'));
    assert.deepEqual(new Set(posted.enabledModules), new Set(standard));
    assert.deepEqual(posted.storeIds, ['shopee-one']);
    assert.deepEqual(visible(), []);
  });
});


for (const feature of ['health', 'overview_payment_gateway', 'overview_leaderboard', 'overview_store_sales', 'overview_voucher_performance']) {
test(`Bulk grant for ${feature} checks selected users’ Overview access when the default is off`, async () => {
  const response = data(true, {canConfigureVoucherPerformance:feature === 'overview_voucher_performance'});
  response.users = [user(), user({id: 3, enabledModules: ['packages']})];
  const writes = [];
  await withApp(async (url, init = {}) => {
    if (url === '/api/admin/users') return Response.json(response);
    assert.equal(url, '/api/admin/feature-release');
    writes.push(JSON.parse(init.body));
    return Response.json({changed: 1, unchanged: 0, skipped: 1});
  }, async ({click, change}) => {
    const button = text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text);
    const boxes = [...document.querySelectorAll('.user-access-row input[type="checkbox"]')];
    await click(boxes[1]);
    await change(document.querySelector('[aria-label="Feature to update"]'), feature);
    assert.equal(button('Grant access').disabled, true);
    await click(boxes[0]);
    assert.equal(button('Grant access').disabled, false);
    assert.match(document.querySelector('.feature-release-bar [role="status"]').textContent, /1 selected user needs Overview access/);
    await click(button('Grant access'));
    const confirm = [...document.querySelectorAll('[role="dialog"] button')].find(node => node.textContent.trim() === 'Confirm');
    await click(confirm);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].moduleId, feature);
    assert.equal(writes[0].action, 'grant');
    assert.deepEqual(writes[0].users.map(({id}) => id).sort(), [2, 3]);
    assert.match(document.body.textContent, /1 updated · 0 already set · 1 ineligible/);
  });
});
}

test('Overview sections are selectable for a Manager without changing role defaults', async () => {
 const member=user({role:'manager',moduleAccessMode:'role_default',enabledModules:['overview','packages'],canViewNotificationCenter:true});
 const response={...data(true),users:[member],clientDefaults:['overview','packages']};
 const writes=[];
 await withApp(async (url,init={}) => {
  assert.equal(url,'/api/admin/users');
  if(init.method==='PATCH') writes.push(JSON.parse(init.body));
  return Response.json(response);
 },async ({click}) => {
  await click(document.querySelector('.user-access-row .edit-access'));
  const section=document.querySelector('.overview-access-sections');
  const check=label=>[...section.querySelectorAll('label')].find(node=>node.textContent.trim()===label)?.querySelector('input');
  for(const label of ['Store Daily Sales','Leaderboard','Payment Insights','Store Health','Notification Center']) assert.ok(check(label),label);
  await click(check('Leaderboard'));
  await click(check('Notification Center'));
  await click([...document.querySelectorAll('.access-modal button')].find(button=>button.textContent.trim()==='Save user access'));
  assert.equal(writes.length,1);
  assert.equal(writes[0].moduleAccessMode,'role_default');
  assert.deepEqual(writes[0].overviewSections,{overview_leaderboard:true,notificationCenter:false});
  assert.deepEqual(writes[0].enabledModules,['overview','packages']);
  assert.deepEqual(response.clientDefaults,['overview','packages']);
 });
});

for (const mode of ['role_default', 'custom']) {
 test(`Voucher Performance can be granted and revoked per user in ${mode} mode`, async () => {
  const id = 'overview_voucher_performance';
  const member = user({moduleAccessMode:mode, enabledModules:['overview', 'packages']});
  const response = {...data(true, {canConfigureVoucherPerformance:true}), users:[member]};
  const writes = [];
  await withApp(async (url, init={}) => {
   assert.equal(url, '/api/admin/users');
   if (init.method === 'PATCH') {
    const payload = JSON.parse(init.body);
    writes.push(payload);
    member.voucherPerformanceOverride = payload.overviewSections.voucherPerformance;
    member.enabledModules = payload.overviewSections.voucherPerformance ? ['overview','packages',id] : ['overview','packages'];
    member.permissionsVersion += 2;
   }
   return Response.json(response);
  }, async ({click}) => {
   const manage = () => document.querySelector('.user-access-row .edit-access');
   const checkbox = () => [...document.querySelectorAll('.overview-access-sections label')]
    .find(label => label.textContent.trim() === 'Voucher Performance')?.querySelector('input');
   const save = () => [...document.querySelectorAll('.access-modal button')].find(button => button.textContent.trim() === 'Save user access');
   await click(manage());
   assert.equal(checkbox()?.checked, false);
   await click(checkbox());
   await click(save());
   assert.deepEqual(writes[0].overviewSections, {voucherPerformance:true});
   assert.ok(!writes[0].enabledModules.includes(id));
   await click(manage());
   assert.equal(checkbox()?.checked, true);
   await click(checkbox());
   await click(save());
   assert.deepEqual(writes[1].overviewSections, {voucherPerformance:false});
   assert.equal(writes[1].expectedVersion, 3);
  });
 });
}

test('Client Module Defaults can enable and disable Voucher and list it for release', async () => {
 const id='overview_voucher_performance';
 const response=data(true,{canConfigureVoucherPerformance:true});
 const writes=[];
 await withApp(async (url, init={}) => {
  if (url==='/api/admin/users') return Response.json(response);
  assert.equal(url,'/api/admin/permissions');
  const body=JSON.parse(init.body);
  writes.push(body);
  response.clientDefaults=[...body.enabledModules,...(body.voucherPerformanceDefault?[id]:[])];
  return Response.json({enabledModules:response.clientDefaults});
 }, async ({click}) => {
  const button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text);
  await click(button('Client module defaults'));
  const toggle=document.querySelector('[role="switch"][aria-label="Voucher Performance"]');
  assert.equal(toggle?.getAttribute('aria-checked'),'false');
  await click(toggle);
  await click(button('Save defaults'));
  assert.equal(writes[0].voucherPerformanceDefault,true);
  await click(toggle);
  await click(button('Save defaults'));
  assert.equal(writes[1].voucherPerformanceDefault,false);
  assert.ok([...document.querySelector('[aria-label="Feature to release"]').options].some(option=>option.value===id));
 });
});

test('saving new Overview access leaves every subsection off until a later edit', async () => {
 const member=user({role:'manager',enabledModules:['packages'],canViewNotificationCenter:true,hasExplicitStoreHealth:true});
 const response={...data(true),users:[member]};
 const writes=[];
 await withApp(async (url,init={}) => {
  assert.equal(url,'/api/admin/users');
  if(init.method==='PATCH'){
   writes.push(JSON.parse(init.body));
   member.enabledModules=['packages','overview'];
   member.hasExplicitStoreHealth=false;
   member.canViewNotificationCenter=false;
   member.permissionsVersion++;
  }
  return Response.json(response);
 },async ({click}) => {
  const manage=()=>document.querySelector('.user-access-row .edit-access');
  const section=()=>document.querySelector('.overview-access-sections');
  const button=label=>[...document.querySelectorAll('.access-modal button')].find(node=>node.textContent.trim()===label);
  await click(manage());
  const overview=[...document.querySelectorAll('.access-modal label')].find(node=>node.textContent.trim()==='Overview').querySelector('input');
  await click(overview);
  assert.equal(overview.checked,true);
  assert.match(section().textContent,/Save Overview access first/);
  assert.deepEqual([...section().querySelectorAll('input')].map(input=>[input.checked,input.disabled]),Array(5).fill([false,true]));
  await click(button('Save user access'));
  assert.deepEqual(writes[0].enabledModules,['packages','overview']);
  assert.equal(writes[0].overviewSections,undefined);
  assert.equal(writes[0].storeHealthAccess,undefined);
  await click(manage());
  assert.deepEqual([...section().querySelectorAll('input')].map(input=>[input.checked,input.disabled]),Array(5).fill([false,false]));
 });
});


test('the Super Admin can find pending billing in one filter and open its billing setup directly',async()=>{
 const response=data(true);
 response.stores.push({id:'shopee-sg',name:'Two Singapore',platform:'Shopee SG',billingSetupPending:true});
 const billingLoads=[];
 await withApp(async(url)=>{
  if(url==='/api/admin/users')return Response.json(response);
  billingLoads.push(url);
  return Response.json({company:{name:'Shared Company',market:'SG',projectVersion:'2',accountVersion:'0'}});
 },async({click,change})=>{
  await click([...document.querySelectorAll('.access-tabs button')].find(button=>button.textContent.trim()==='Stores'));
  const filter=document.querySelector('.directory-billing-filter');
  assert.equal(filter.textContent,'Billing pending (1)');
  await change(document.querySelector('[aria-label="Filter stores by country"]'),'MY');
  await click(filter);
  const rows=document.querySelectorAll('.store-directory-table tbody tr');
  assert.equal(rows.length,1);
  assert.match(rows[0].textContent,/Two Singapore.*Billing pending/);
  assert.equal(filter.getAttribute('aria-pressed'),'true');
  await click(rows[0].querySelector('[aria-label="Set up billing for Two Singapore"]'));
  assert.deepEqual(billingLoads,['/api/admin/storefronts/billing?storeId=shopee-sg']);
  assert.match(document.querySelector('dialog[open]').textContent,/Set up billing/);
 });
 response.access.isSuperAdmin=false;
 response.access.canManageStores=true;
 await withApp(async()=>Response.json(response),async({click})=>{
  await click([...document.querySelectorAll('.access-tabs button')].find(button=>button.textContent.trim()==='Stores'));
  assert.equal(document.querySelector('.directory-billing-filter'),null);
  assert.equal(document.querySelector('.directory-billing-action'),null);
 });
});
