import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
async function load(file,assignment=false){
 let source=readFileSync(file,'utf8');if(assignment)source=source.replace("import {GET as getAccount} from '../route';",'const getAccount=async(request:Request)=>globalThis.__accountSnapshot(request);');
 const directory=mkdtempSync(join(tmpdir(),'account-persistence-api-'));const outfile=join(directory,'api.mjs');
 await build({stdin:{contents:source,resolveDir:resolve(file,'..'),loader:'ts'},outfile,bundle:true,format:'esm',platform:'node',logLevel:'silent',plugins:[{name:'server-fixtures',setup(b){b.onLoad({filter:/account-security-server\.ts$/},()=>({contents:'export const accountSecurityGate=async()=>null;',loader:'ts'}));b.onLoad({filter:/chatgpt-auth\.ts$/},()=>({contents:'export const getChatGPTUser=async()=>globalThis.__actor;',loader:'ts'}));b.onLoad({filter:/supabase-rest\.ts$/},()=>({contents:'export async function supabaseRest(path,init){return globalThis.__rest(path,init);}',loader:'ts'}));b.onResolve({filter:/^server-only$/},()=>({path:'server-only',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:''}));}}]});
 return import(pathToFileURL(outfile));
}
const catalog=await load('app/api/admin/account/rate-cards/route.ts');const assignments=await load('app/api/admin/account/rate-assignments/route.ts',true);
const requestId='10000000-0000-4000-8000-000000000001';const rule={type:'percent',currency:'MYR',basis:'merchandise_subtotal',percent:'3'};
const card={id:'internal-3',name:'Internal 3%',clientType:'Internal',currency:'MYR',effectiveMonth:'2099-10',rule};
let paths=[],writes=[],rows=[];
function setup({role='superadmin',active=true,tenant='j-packaging',error=''}={}){paths=[];writes=[];rows=[{card_id:card.id,name:card.name,client_type:card.clientType,currency:'MYR',version:'1',effective_month:'2026-10-01',fee_rule:rule,archived_at:null}];globalThis.__actor={email:'Admin@Example.test'};globalThis.__rest=async(path,init)=>{paths.push(path);if(path.startsWith('customer_users?'))return [{tenant_id:tenant,role,active}];if(path.startsWith('tenants?'))return [{active}];if(['stores?','user_module_permissions?','tenant_module_permissions?','user_store_access?'].some(prefix=>path.startsWith(prefix)))return [];if(path.startsWith('account_rate_card_versions?'))return rows;if(path.startsWith('rpc/')){writes.push({path,body:JSON.parse(init.body)});if(error)throw Error(error);return {versions:{'store:thai':'1'}};}throw Error('Unexpected '+path);};globalThis.__accountSnapshot=async()=>Response.json({settingsAvailable:true,stores:[{id:'store:thai',rosterKey:'store:thai',storeId:'thai',project:'Thai shop',entity:'Thai company',currency:'THB',market:'TH',salesCurrency:'THB',previewMarketFxEligible:true,latestSettingsVersion:'0'}]});}
function request(body={},method='POST',origin='https://example.test'){return new Request('https://example.test/api/admin/account/rate-cards',{method,headers:{origin,'content-type':'application/json'},body:JSON.stringify({requestId,...body})});}
test('catalog enforces Super Admin active tenant and exact origin before writes',async()=>{for(const options of [{role:'customer'},{role:'manager'},{active:false}]){setup(options);assert.equal((await catalog.POST(request({card,expectedVersion:0}))).status,403);assert.equal(writes.length,0);}setup();globalThis.__actor=null;assert.equal((await catalog.GET()).status,401);setup();assert.equal((await catalog.POST(request({card,expectedVersion:0},'POST','https://foreign.test'))).status,403);assert.equal(writes.length,0);});
test('catalog load tenant scopes all versions and archive marks previous versions unavailable without deleting',async()=>{setup();rows.push({...rows[0],version:'2',archived_at:'2026-10-28T00:00:00Z'});const response=await catalog.GET();assert.equal(response.status,200);const result=await response.json();assert.equal(result.plans.length,2);assert.ok(result.plans.every(plan=>plan.archivedAt));assert.ok(paths.some(path=>path.includes('tenant_id=eq.j-packaging')));assert.equal(writes.length,0);});
test('catalog persists a validated card through one authoritative version RPC with server identity',async()=>{setup();const response=await catalog.POST(request({card,expectedVersion:1,tenantId:'other',actor:'spoof'}));assert.equal(response.status,200);assert.equal(writes.length,1);assert.equal(writes[0].path,'rpc/account_save_rate_card');assert.equal(writes[0].body.p_tenant,'j-packaging');assert.equal(writes[0].body.p_actor,'admin@example.test');assert.equal(writes[0].body.p_request_id,requestId);assert.equal(writes[0].body.p_expected_version,1);setup();assert.equal((await catalog.POST(request({card:{...card,rule:{...rule,percent:'200'}},expectedVersion:1}))).status,400);assert.equal(writes.length,0);});
test('catalog conflicts and archive return explicit results, preserve repeatable request ID',async()=>{setup({error:'ACCOUNT_VERSION_CONFLICT'});assert.equal((await catalog.POST(request({card,expectedVersion:1}))).status,409);setup();assert.equal((await catalog.DELETE(request({id:card.id,expectedVersion:1},'DELETE'))).status,200);assert.equal(writes[0].path,'rpc/account_archive_rate_card');assert.equal(writes[0].body.p_request_id,requestId);});
const assignment={unitKeys:['store:thai'],expectedVersions:{'store:thai':'0'},planId:'internal-3',planVersion:1,effectiveMonth:'2099-10'};
test('assignment sends only server-resolved tenant units and one atomic batch, no invoice or payment writes',async()=>{setup();const response=await assignments.PUT(request({...assignment,units:[{storeId:'foreign'}],tenantId:'other'},'PUT'));assert.equal(response.status,200);assert.equal(writes.length,1);const payload=writes[0].body;assert.equal(writes[0].path,'rpc/account_assign_rate_card');assert.equal(payload.p_units[0].storeId,'thai');assert.equal(payload.p_units[0].market,'TH');assert.equal(payload.p_units[0].inputCurrency,'THB');assert.equal(payload.p_units[0].fxPolicy,'bnm-service-average');assert.equal(payload.p_units[0].expectedVersion,'0');assert.equal(payload.p_effective_month,'2099-10-01');assert.ok(paths.every(path=>!/^account_(invoices|receipts)/.test(path)));});
test('unknown, duplicate and partially invalid batches never call a write RPC',async()=>{for(const unitKeys of [['store:thai','unknown'],['store:thai','store:thai'],[]]){setup();assert.equal((await assignments.PUT(request({...assignment,unitKeys},'PUT'))).status,400);assert.equal(writes.length,0);}setup({error:'ACCOUNT_REQUEST_CONFLICT'});assert.equal((await assignments.PUT(request(assignment,'PUT'))).status,409);});

test('assignment enforces server-known client type and billing currency before RPC, even with forged clientType',async()=>{setup();globalThis.__accountSnapshot=async()=>Response.json({settingsAvailable:true,stores:[{id:'store:thai',rosterKey:'store:thai',storeId:'thai',project:'Thai shop',entity:'Thai company',currency:'THB',market:'TH',salesCurrency:'THB',previewMarketFxEligible:true,clientType:'External',latestSettingsVersion:'0'}]});assert.equal((await assignments.PUT(request({...assignment,clientType:'Internal'},'PUT'))).status,400);assert.equal(writes.length,0);setup();rows[0].currency='SGD';rows[0].fee_rule={...rule,currency:'SGD'};assert.equal((await assignments.PUT(request(assignment,'PUT'))).status,400);assert.equal(writes.length,0);});

test('bulk rate assignment keeps SG sales currency and audited fixed FX on a MYR ledger',async()=>{
 setup();
 const sg='roster-2026-10-sg-9';
 const sgRow={id:sg,rosterKey:sg,project:'MFORMULA SG',entity:'Company SG',market:'SG',currency:'MYR',salesCurrency:'SGD',
  previewRateDefaultsEligible:true,storeId:null,latestSettingsVersion:'1'};
 globalThis.__accountSnapshot=async()=>Response.json({settingsAvailable:true,stores:[
  sgRow,
  {id:'roster-2026-10-my-32',rosterKey:'roster-2026-10-my-32',project:'MFORMULA',entity:'Company MY',market:'MY',
   currency:'MYR',salesCurrency:'MYR',previewRateDefaultsEligible:true,storeId:'shopee-mformula-official',latestSettingsVersion:'3'},
 ]});
 const batch={...assignment,unitKeys:['roster-2026-10-my-32',sg],
  expectedVersions:{'roster-2026-10-my-32':'3',[sg]:'1'}};
 const result=await assignments.PUT(request(batch,'PUT'));
 assert.equal(result.status,200);
 assert.equal(writes.length,1);
 const units=writes[0].body.p_units;
 assert.equal(units[0].inputCurrency,'MYR');
 assert.equal(units[0].fxPolicy,'none');
 assert.equal(units[1].currency,'MYR');
 assert.equal(units[1].inputCurrency,'SGD');
 assert.equal(units[1].fxPolicy,'fixed');
 assert.equal(units[1].fxRate,'3.2');
 assert.equal(units[1].storeId,null);

 sgRow.fxPolicy='none';
 assert.equal((await assignments.PUT(request(batch,'PUT'))).status,400);
 assert.equal(writes.length,1);
 sgRow.fxPolicy='bnm-service-average';
 assert.equal((await assignments.PUT(request(batch,'PUT'))).status,200);
 assert.equal(writes[1].body.p_units[1].fxPolicy,'bnm-service-average');
 assert.equal(writes[1].body.p_units[1].fxRate,undefined);
});

test('invalid market setup returns an actionable validation error for the atomic batch',async()=>{
 setup({error:'STORE_SETUP_INVALID'});
 const response=await assignments.PUT(request(assignment,'PUT'));
 assert.equal(response.status,400);
 assert.match((await response.json()).error,/market currency and exchange rate.*No rates were saved/);
});
