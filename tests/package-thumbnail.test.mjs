import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {createRequire} from "node:module";
import {build} from "esbuild";
import {PgDialect} from "drizzle-orm/pg-core";

const mocks = {
  "server-only": "",
  "../../../../db": "export const getDb=()=>globalThis.fixture.db;",
  "../../../module-access": "export const canAccessModule=()=>globalThis.fixture.module;export const canAccessStore=()=>globalThis.fixture.store;",
  "../image-drive": "export const packageDriveUploadsEnabled=()=>true;export const packageDriveTenant='tenant';export const packageImageDriveToken=()=>{globalThis.fixture.tokens++;return 'mock';};",
  "../../../package-image-destination": "export const packageImageDestination=(name, market, project)=>project==='Other' ? null : 'allowed-folder';",
};
const bundled=await build({
  entryPoints:["app/api/packages/images/package-thumbnail.ts"], bundle:true, write:false, format:"cjs", platform:"node", packages:"external",
  plugins:[{name:"db-boundaries",setup(loader){
    loader.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"mock"}:undefined);
    loader.onLoad({filter:/.*/,namespace:"mock"},args=>({contents:mocks[args.path],loader:"js"}));
  }}],
});
const receipt={folder_id:"allowed-folder",project_name:"",drive_file_id:"file-1",mime_type:"image/png",byte_size:68};
const pixel=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");

function fixture(options={}){
  const f={module:true,store:true,tokens:0,assets:0,reads:0,...options};
  const results=[
    [{active:true,tenantId:"tenant",role:"superadmin",canOpenDashboardUpload:false,...f.member}],
    [{storeId:"store",name:"Store",status:"active"}],
    [f.latest??{id:"published",version:2,sync:"synced",settings:{}}],
    [{id:"published",version:2}],
  ];
  f.db={
    select:()=>({from:()=>{const chain={innerJoin:()=>chain,where:()=>chain,orderBy:()=>chain,limit:async()=>results[f.reads++]};return chain;}}),
    selectDistinct:()=>({from:()=>({where:async()=>f.prices??[{market:"MY",currency:"MYR"}]})}),
    execute:async query=>{
      f.imageQuery=new PgDialect().sqlToQuery(query);
      return f.receipts??[receipt];
    },
  };
  const context={fixture:f,module:{exports:{}},exports:{},require:createRequire(import.meta.url),
    Blob,Headers,Request,Response,URLSearchParams,AbortSignal,
    fetch:async()=>{f.assets++;return new Response(f.bytes??pixel,{headers:{"Content-Type":"image/png"}});},
  };
  vm.runInNewContext(bundled.outputFiles[0].text,context);
  return {f,load:(version="2",market="MY",email="user@example.test",open="",kind="package")=>{
    f.reads=0;
    return context.module.exports.packageThumbnail(
      new Request("https://stage.example.test"),email,"package-id",new URLSearchParams({version,market,open,kind}),
    );
  }};
}

test("only current, authorized, single-destination package images get a Drive read",async()=>{
  for(const [options,version,market] of [
    [{module:false},"2","MY"],[{store:false},"2","MY"],[{},"1","MY"],[{},"2","SG"],
    [{receipts:[receipt,{...receipt,project_name:"Other"}]},"2","MY"],
    [{receipts:[{...receipt,folder_id:"unrelated"}]},"2","MY"],
  ]){
    const {f,load}=fixture(options);
    assert.equal((await load(version,market)).status,404);
    assert.equal(f.tokens,0);
  }
  const {f,load}=fixture();
  const result=await load();
  assert.equal(result.status,200);
  assert.equal(result.headers.get("cache-control"),"private, no-store");
  assert.equal(result.headers.get("x-content-type-options"),"nosniff");
  assert.deepEqual(Buffer.from(await result.arrayBuffer()),pixel);
  assert.equal(f.tokens,1);
  assert.equal(f.assets,1);
});

test("photo lookup scopes fallback to the displayed version, selected market and kind", async () => {
  const {f,load}=fixture({
    latest:{id:"pending",version:3,sync:"pending",settings:{}},
    prices:[{market:"SG",currency:"SGD"}],
  });
  assert.equal((await load("3","SG")).status,404);
  assert.equal((await load("2","SG",undefined,"","other")).status,404);
  assert.equal((await load("2","SG",undefined,"drive","main")).status,404);
  assert.equal(f.imageQuery,undefined);
  assert.equal((await load("2","SG",undefined,"","main")).status,200);
  assert.deepEqual(f.imageQuery.params,["package-id",2,"published","SG","main","SG","main"]);
  assert.match(f.imageQuery.sql,/v\.version <= \$2/);
  assert.match(f.imageQuery.sql,/v\.sheet_sync_status = 'synced'/);
  assert.match(f.imageQuery.sql,/r\.uploaded_at is not null\s*\)\s*order by v\.version desc\s*limit 1/);
});

test("proxy rejects incorrect image bytes and streamed downloads at the size limit",async()=>{
  for(const bytes of [Buffer.from("<html>"),Buffer.alloc(2_000_000)]){
    const {load}=fixture({bytes});
    assert.equal((await load()).status,404);
  }
});

test("the Drive shortcut redirects to the authorized upload folder for the displayed photo", async () => {
  for (const [options, version, market, email] of [
    [{}, "2", "MY", null],
    [{member:{active:false}}, "2", "MY"],
    [{member:{role:"customer",canOpenDashboardUpload:true}}, "2", "MY"],
    [{member:{role:"manager",canOpenDashboardUpload:false}}, "2", "MY"],
    [{module:false}, "2", "MY"],
    [{store:false}, "2", "MY"],
    [{}, "1", "MY"],
    [{}, "2", "SG"],
    [{receipts:[]}, "2", "MY"],
    [{receipts:[receipt, {...receipt, project_name:"Other"}]}, "2", "MY"],
    [{receipts:[{...receipt, folder_id:"other-folder"}]}, "2", "MY"],
    [{receipts:[{...receipt, drive_file_id:"../invalid"}]}, "2", "MY"],
  ]) {
    const {f,load}=fixture(options);
    const response=await load(version,market,email,"drive");
    assert.equal(response.status,404);
    assert.equal(response.headers.get("location"),null);
    assert.equal(f.tokens,0);
  }

  for (const member of [{role:"superadmin"}, {role:"manager",canOpenDashboardUpload:true}]) {
    const {f,load}=fixture({member});
    const response=await load("2","MY","user@example.test","drive");
    assert.equal(response.status,302);
    assert.equal(response.headers.get("location"),"https://drive.google.com/drive/folders/allowed-folder");
    assert.equal(response.headers.get("cache-control"),"private, no-store");
    assert.equal(response.headers.get("referrer-policy"),"no-referrer");
    assert.equal(f.tokens,0);
    assert.equal(f.assets,0);
  }

  const {load}=fixture({member:{role:"customer"}});
  assert.equal((await load()).status,200);
});
