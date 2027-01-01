import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
const dir=new URL('../node_modules/.package-list-test/',import.meta.url);
await mkdir(dir,{recursive:true});
await build({entryPoints:[new URL('../app/package-control.tsx',import.meta.url).pathname],outfile:new URL('ui.mjs',dir).pathname,bundle:true,format:'esm',platform:'browser',jsx:'automatic',packages:'external',logLevel:'silent'});
const {PackageControl}=await import(new URL('ui.mjs',dir));

test('Grid and spreadsheet List share filters, bounded rows, selection, history and action guards',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const schedule=(market,type,end)=>({market,priceType:type,originalPrice:100,sellingPrice:market==='MY'?90:30,promotionType:'custom',effectiveFrom:'2026-10-01',effectiveTo:end});
 const base=(id,extra={})=>({id,name:id,storeId:'store',storeName:'Test Store',packageSku:`SKU-${id}`,market:'MY',status:'active',version:1,promotionType:'custom',originalPrice:10000,sellingPrice:9000,effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31',components:[{inventorySku:'INV',name:'Product',quantity:2,kind:'product'}],platforms:[{platform:'Shopee',packageSku:`SKU-${id}`}],sheetSyncStatus:'synced',...extra});
 const packages=[base('Long',{priceSchedules:[schedule('MY','non_campaign',null),schedule('SG','non_campaign',null)],platforms:[{platform:'Shopee',packageSku:'SKU-Long'},{platform:'Lazada',packageSku:'LZ-LONG'},{platform:'TikTok Shop',packageSku:'TT-LONG'},{platform:'TikTok Shop',packageSku:'TT-LONG-2'}]}),base('Monthly',{priceSchedules:[schedule('SG','campaign',null),schedule('MY','campaign',null),schedule('PH','campaign',null),schedule('TH','campaign',null),schedule('PH','non_campaign','2026-10-31'),schedule('MY','non_campaign','2026-10-31'),schedule('TH','non_campaign','2026-10-31'),schedule('SG','non_campaign','2026-10-31')]}),base('Campaign only',{priceSchedules:[schedule('MY','campaign',null)]}),base('Legacy',{effectiveTo:null}),base('Unknown',{effectiveTo:undefined}),base('Pending',{pendingVersion:2}),base('Draft',{status:'draft'}),base('Scheduled',{status:'scheduled',priceSchedules:[
  {...schedule('MY','non_campaign','2027-01-31'),effectiveFrom:'2027-01-01'},
  {...schedule('MY','campaign','2027-01-01'),effectiveFrom:'2026-12-29',sellingPrice:65},
  {...schedule('MY','campaign','2027-01-25'),effectiveFrom:'2027-01-24',sellingPrice:65},
 ],calculatorSettings:{_pricingMode:'split_normal',_normalMonthlyRule:{schema:1,prices:{MY:{early:{originalPrice:100,sellingPrice:90},late:{originalPrice:100,sellingPrice:80}}}}}}),...Array.from({length:30},(_,i)=>base(`Extra ${i}`))];
 const writes=[];
 globalThis.fetch=async(url,options={})=>{if(options.method){writes.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({packageCount:1,rowCount:1,signature:'s'})};}const all=new URL(url,'https://local.test').searchParams.get('storeId')==='all';return {ok:true,json:async()=>({source:'database',environment:'staging',canExportKits:true,canDelete:true,canAdjustOriginalPrice:!all,packages:all?[
  base('s1',{name:'Shared Package',storeId:'first',storeName:'First Store',priceSchedules:[schedule('MY','non_campaign',null),schedule('MY','campaign',null),{...schedule('MY','campaign',null),sellingPrice:70}]}),
  base('s2',{name:'Shared Package',storeId:'second',storeName:'Second Store',status:'expired'}),
  base('s3',{name:'Another Package',storeId:'first',storeName:'First Store'}),
 ]:packages})};};
 dom.window.confirm=()=>false;
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root'));
 const doc=dom.window.document;
 const click=async(text)=>{const button=[...doc.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(button,`button ${text}`);await act(async()=>button.click());};
 const named=label=>doc.querySelector(`[aria-label="${label}"]`);
 const card=name=>[...doc.querySelectorAll('.package-card')].find(c=>c.querySelector('h3')?.textContent===name);
 try {
 await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store',staging:true})));
 assert.equal(doc.querySelectorAll('.package-card').length,30);
 assert.equal(card('Long').querySelector('.package-catalog-inventory li b').textContent,'INV');
 assert.match(card('Long').querySelector('.package-catalog-inventory li').textContent,/×2/);
 assert.equal(card('Long').querySelectorAll('[aria-label="Listing SKUs"] b').length,4);
 assert.equal(card('Long').querySelector('[aria-label="View details for Long"]'),null);
 assert.equal(card('Long').querySelector('.version-history'),null);
 await act(async()=>named('Edit original price for Long').click());
 const originalEditor=doc.querySelector('dialog[open]');
 assert.match(originalEditor.textContent,/Edit Original Price.*Current Original Price RM 100.00/);
 assert.equal(originalEditor.querySelectorAll('select option').length,2);
 assert.equal(originalEditor.querySelectorAll('input').length,1);
 assert.equal(originalEditor.querySelector('textarea'),null);
 await act(async()=>originalEditor.querySelector('[aria-label="Close"]').click());
 assert.equal(doc.querySelector('dialog[open]'),null);
 assert.equal(named('Edit original price for Pending'),null);
 assert.equal(named('Edit original price for Draft'),null);


 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
 const photo=named('Enlarge image for Long');
 const preview=named('Package image for Long');
 preview.showModal=()=>{preview.open=true;};
 preview.close=()=>{preview.open=false;preview.dispatchEvent(new dom.window.Event('close'));};
 assert.equal(photo.disabled,true);
 assert.equal(preview.querySelector('img'),null);
 await act(async()=>photo.querySelector('img').dispatchEvent(new dom.window.Event('load')));
 await act(async()=>photo.click());
 assert.equal(preview.open,true);
 assert.equal(preview.querySelector('img').getAttribute('src'),photo.querySelector('img').getAttribute('src'));
 await act(async()=>preview.querySelector('img').click());
 assert.equal(preview.open,true,'clicking the photo keeps the preview open');
 await act(async()=>preview.click());
 assert.equal(preview.open,false);
 assert.equal(preview.querySelector('img'),null);
 await act(async()=>photo.click());
 await act(async()=>named('Close image preview').click());
 assert.equal(preview.open,false);
 const missingPhoto=named('Enlarge image for Legacy');
 await act(async()=>missingPhoto.querySelector('img').dispatchEvent(new dom.window.Event('error')));
 assert.equal(named('Enlarge image for Legacy'),null);

 const scheduledDates=card('Scheduled').querySelector('.package-catalog-market-detail');
 assert.match(scheduledDates.textContent,/Normal 1–151–15 Jan 2027.*Normal 16–end16–31 Jan 2027/);
 assert.match(scheduledDates.textContent,/Campaign.*January 2027Double Day29 Dec 2026 – 1 Jan 2027Payday24–25 Jan/);
 assert.equal([...scheduledDates.querySelectorAll('.package-catalog-terms span')].filter(label=>label.textContent==='Campaign').length,1);
 const selectAll=()=>doc.querySelector('.package-catalog-select-all input');
 assert.equal(selectAll().disabled,false);
 await act(async()=>selectAll().click());
 assert.equal(selectAll().checked,true);
 assert.equal(doc.querySelectorAll('.package-card .kit-package-selector input:checked').length,28,'only the displayed, exportable cards are selected');
 assert.equal(named('Select Pending for fulfillment sheet').checked,false);
 assert.equal(named('Select Draft for fulfillment sheet').checked,false);
 assert.match(doc.querySelector('.package-workspace-fulfillment').textContent,/28 selected/);
 await click('List View');
 assert.equal(selectAll().checked,true);
 await act(async()=>selectAll().click());
 assert.equal(doc.querySelectorAll('.package-sheet .kit-package-selector input:checked').length,0);
 await act(async()=>named('Select Long for fulfillment sheet').click());
 assert.equal(selectAll().indeterminate,true);
 assert.equal(doc.querySelectorAll('.package-sheet tbody>tr').length,30);
 const listSkuLabels=[...doc.querySelectorAll('tr[data-package-id="Long"] [aria-label="Listing SKUs"] > div')].map(row=>[row.querySelector('span').textContent,row.querySelector('b').textContent]);
 assert.deepEqual(listSkuLabels,[['Shopee','SKU-Long'],['Lazada','LZ-LONG'],['TikTok Shop','TT-LONG'],['TikTok Shop','TT-LONG-2']]);

 assert.equal(named('Select Long for fulfillment sheet').checked,true);
 assert.match(doc.querySelector('.package-sheet').textContent,/RM 90.00/);
 assert.deepEqual([...doc.querySelectorAll('.package-sheet thead th')].map(n=>n.textContent),['Package','Original Price','Early Month','Campaign','Month End','Status']);
 // Database insertion order must not decide the Normal/Campaign display order.
 await act(async()=>named('View details for Monthly').click());
 const monthlyDetails=doc.querySelector('.package-sheet-detail');
 assert.match(doc.querySelector('tr[data-package-id=Monthly]').textContent,/S\$ 30.00/);
 assert.match(monthlyDetails.textContent,/Campaign Periods/);
 assert.doesNotMatch(monthlyDetails.textContent,/S\$ 30.00/);
 assert.deepEqual([...monthlyDetails.querySelectorAll('.package-catalog-terms span')].map(n=>n.textContent),['Same Price Every Day']);
 assert.equal(monthlyDetails.querySelectorAll('.package-catalog-band-amount strong').length,0);
 assert.deepEqual([...monthlyDetails.querySelectorAll('.package-pricing-summary-head h4')].map(n=>n.textContent),['Malaysia','Singapore','Thailand','Philippines']);
 assert.equal(monthlyDetails.querySelector('[aria-label="Listing SKUs"]'),null,'primary Listing SKU stays in the row only');
 assert.equal(packages[1].priceSchedules[0].market,'SG');
 assert.equal(packages[1].priceSchedules[0].priceType,'campaign','rendering must not mutate saved schedules');

 await act(async()=>named('View details for Long').click());
 assert.match(doc.querySelector('.package-sheet-detail').textContent,/Product/);
 await act(async()=>named('View history for Long').click());assert.ok(doc.querySelector('.version-history'));
 await act(async()=>named('View details for Long').click());
 await act(async()=>named('View details for Pending').click());
 assert.equal(named('End package Pending').disabled,true);assert.equal(named('Select Pending for fulfillment sheet').disabled,true);assert.equal(named('Edit package Pending'),null);assert.ok(named('Retry Google Sheet sync for Pending version 2'));
 await act(async()=>named('View details for Draft').click());assert.ok(named('Create package Draft'));
 await click('Active');await click('Long Term');
 assert.equal(doc.querySelectorAll('.package-sheet tbody>tr').length,2);assert.equal(named('Select Long for fulfillment sheet').checked,false);
 assert.deepEqual([...doc.querySelectorAll('.package-sheet-name .package-change-name button')].map(n=>n.textContent),['Long','Legacy']);
 await click('Monthly');assert.ok(!doc.querySelector('.package-sheet').textContent.includes('Not recorded'));assert.ok(doc.querySelector('.package-sheet').textContent.includes('Monthly'));
 await click('All Types');await click('All');await click('Grid View');
 assert.equal(doc.querySelectorAll('.package-card').length,30);await click('Show more packages (8 remaining)');assert.equal(doc.querySelectorAll('.package-card').length,38);
 // Native input events must reach React, including its value tracking.
 const input=named('Search package or platform SKU');
 await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'SKU-Long');input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 assert.equal(doc.querySelectorAll('.package-card').length,1);assert.ok(card('Long'));
 await act(async()=>named('Select Long for fulfillment sheet').click());await click('List View');assert.equal(named('Select Long for fulfillment sheet').checked,true);
 await act(async()=>root.render(React.createElement(PackageControl,{storeId:'all',storeName:'All Stores'})));
 await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 assert.equal(writes.length,0);
 const row=id=>doc.querySelector(`tr[data-package-id="${id}"]`);
 const box=id=>row(id).querySelector('input[type=checkbox]');
 const firstDetails=row('s1').querySelector('.package-catalog-toggle');
 const variantDetails=row('s2').querySelector('.package-catalog-toggle');
 assert.equal(firstDetails.textContent,'Shared Package');
 assert.equal(variantDetails.textContent,'Shared Package');
 assert.equal(firstDetails.className,variantDetails.className);
 assert.match(row('s2').querySelector('[aria-label="Listing SKUs"]').textContent,/SKU-s2/);
 assert.equal(firstDetails.getAttribute('aria-expanded'),'false');
 assert.equal(row('s1').parentElement,row('s3').parentElement,'packages from the same store share one group');
 assert.notEqual(row('s1').parentElement,row('s2').parentElement,'same-name packages in different stores stay in their own groups');
 assert.deepEqual([...doc.querySelectorAll('.package-sheet th[scope="rowgroup"]')].map(heading=>heading.textContent),['First Store','Second Store']);
 assert.equal(doc.querySelectorAll('.package-sheet tbody tr[data-package-id]').length,3);
 assert.equal(doc.querySelector('.package-sheet caption').textContent,'3 packages');
 assert.match(row('s1').querySelector('.campaign dd').textContent,/RM 70.00.*RM 90.00/);
 assert.doesNotMatch(row('s2').textContent,/Second Store/);
 assert.equal(doc.querySelector('.package-sheet-detail'),null);
 await act(async()=>firstDetails.click());
 assert.equal(firstDetails.getAttribute('aria-expanded'),'true');
 assert.equal(variantDetails.getAttribute('aria-expanded'),'false');
 assert.equal(doc.querySelectorAll('.package-sheet-detail').length,1);
 assert.equal(row('s1').nextElementSibling,doc.querySelector('.package-sheet-detail'));
 assert.match(doc.querySelector('.package-sheet-detail').textContent,/Inventory SKUs.*Campaign Periods/);
 await act(async()=>variantDetails.click());
 assert.equal(firstDetails.getAttribute('aria-expanded'),'false');
 assert.equal(variantDetails.getAttribute('aria-expanded'),'true');
 assert.equal(doc.querySelectorAll('.package-sheet-detail').length,1);
 assert.equal(row('s2').nextElementSibling,doc.querySelector('.package-sheet-detail'));
 assert.doesNotMatch(doc.body.textContent,/This package has expired or ended/);
 await act(async()=>variantDetails.click());
 assert.equal(doc.querySelector('.package-sheet-detail'),null);
 assert.equal(selectAll().disabled,true,'mixed stores require an explicit store choice');
 assert.match(doc.getElementById('package-select-all-scope').textContent,/Select one package/);
 await act(async()=>box('s1').click());
 assert.equal(box('s2').disabled,true);
 assert.equal(selectAll().disabled,false);
 await act(async()=>selectAll().click());
 assert.equal(box('s3').checked,true);
 assert.equal(box('s2').checked,false);
 await click('Grid View');assert.equal(doc.querySelector('[data-package-id="s1"] input').checked,true);
 await click('List View');assert.equal(box('s3').checked,true);
 const generate=[...doc.querySelectorAll('button')].find(b=>b.textContent==='Generate Fulfillment Sheet');
 assert.ok(generate.compareDocumentPosition(doc.querySelector('.package-sheet'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
 assert.ok(generate.closest('.package-selection-toolbar').contains(selectAll()));
 assert.match(generate.closest('.package-selection-toolbar').textContent,/2 selected/);
 await click('Generate Fulfillment Sheet');
 assert.deepEqual(writes,[{url:'/api/packages/fulfillment-sheet',body:{storeId:'first',packageIds:['s1','s3']}}]);
 assert.match(doc.querySelector('.kit-export-dialog').textContent,/First Store/);
 } finally {await act(async()=>root.unmount());dom.window.close();for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});

test('A Manager can select expired packages in either view and restore the exact selection from the top bar',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const doc=dom.window.document;
 const values={window:dom.window,document:doc,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const items=['One','Two','Unsynced'].map(name=>({
  id:name,name,storeId:'store',market:'MY',packageSku:name,status:'expired',version:2,
  promotionType:'custom',originalPrice:10000,sellingPrice:8000,effectiveFrom:'2026-01-01',effectiveTo:'2026-01-31',
  components:[],platforms:[],sheetSyncStatus:name==='Unsynced'?'failed':'synced',
 }));
 let manager=false,shouldFail=true,confirmed=false;
 const requests=[];
 dom.window.confirm=()=>confirmed;
 globalThis.fetch=async(url,options={})=>{
  if(!options.method)return Response.json({source:'database',canRestore:manager,canExportKits:manager,packages:items});
  const body=JSON.parse(options.body);
  requests.push(body);
  if(shouldFail)return Response.json({error:'Please reload this package',failedPackageId:'Two'},{status:409});
  if(body.action==='expire-drafts'){
   for(const item of items.filter(row=>body.targets.some(target=>target.packageId===row.id)))
    Object.assign(item,{status:'expired',version:4,draftMovedToExpired:true,restoreDraft:undefined});
   return Response.json({ok:true,status:'expired',packageCount:1});
  }
  for(const item of items.filter(row=>body.targets.some(target=>target.packageId===row.id))){
   Object.assign(item,{status:'draft',version:3,sheetSyncStatus:'not_sent',restoreDraft:{expiredVersion:2,sourceVersion:2,datesSet:false}});
  }
  return Response.json({ok:true,status:'draft',packageCount:2});
 };
 const {createRoot}=await import('react-dom/client'),root=createRoot(doc.getElementById('root'));
 const button=label=>[...doc.querySelectorAll('button')].find(b=>b.textContent===label);
 const render=key=>act(async()=>root.render(React.createElement(PackageControl,{key,storeId:'store',storeName:'Store'})));
 const tick=name=>doc.querySelector(`[aria-label="Select ${name} for restore"]`);
 const click=node=>act(async()=>node.click());
 try {
  await render('customer');
  await click(button('Expired'));
  assert.equal(tick('One'),null);
  manager=true;
  await render('manager');
  await click(button('Expired'));
  assert.equal(tick('Unsynced').disabled,true);
  await click(tick('One'));
  await click(button('List View'));
  assert.equal(tick('One').checked,true);
  await click(tick('Two'));
  assert.ok(button('Restore to Draft').compareDocumentPosition(doc.querySelector('.package-sheet'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(button('Restore to Draft').closest('.package-selection-toolbar').querySelector('#package-select-all-scope'));
  await click(button('Restore to Draft'));
  assert.equal(requests.length,0);
  confirmed=true;
  await click(button('Restore to Draft'));
  assert.match(doc.querySelector('[role=alert]').textContent,/Two · Please reload/);
  assert.equal(tick('One').checked,true);
  shouldFail=false;
  await click(button('Restore to Draft'));
  assert.deepEqual(requests.at(-1),{action:'restore-batch',targets:[
   {packageId:'One',expectedVersion:2},{packageId:'Two',expectedVersion:2},
  ]});
  assert.equal(button('Draft').getAttribute('aria-pressed'),'true');
  await click(doc.querySelector('[aria-label="View details for One"]'));
  assert.equal(doc.querySelector('[aria-label="Publish package One"]').disabled,true);
  assert.equal(button('Restore to Draft'),undefined);
  await click(doc.querySelector('[aria-label="Select One for move to Expired"]'));
  await click(button('Move to Expired'));
  assert.deepEqual(requests.at(-1),{action:'expire-drafts',targets:[{packageId:'One',expectedVersion:3}]});
  assert.equal(button('Expired').getAttribute('aria-pressed'),'true');
  assert.equal(tick('One').disabled,false);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});

test('A Client sees the specialist notice and explicitly confirms moving a saved draft to Expired',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const doc=dom.window.document;
 const values={window:dom.window,document:doc,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const ordinary={id:'ordinary',name:'Saved Draft',storeId:'store',packageSku:'ORD',market:'MY',status:'draft',version:2,
  promotionType:'custom',effectiveFrom:'2027-01-01',effectiveTo:'2027-02-28',sheetSyncStatus:'not_sent',
  platforms:[],components:[]};
 const restored={...ordinary,id:'restored',name:'Restored Draft',packageSku:'RESTORED',
  restoreDraft:{expiredVersion:1,sourceVersion:1,datesSet:false}};
 const requests=[];
 globalThis.fetch=async(url,options={})=>{
  if(!options.method)return Response.json({source:'database',canExpireDrafts:true,canRestore:false,packages:[ordinary,restored]});
  const body=JSON.parse(options.body);
  requests.push(body);
  Object.assign(ordinary,{status:'expired',draftMovedToExpired:true,version:3});
  return Response.json({ok:true,status:'expired',packageCount:1});
 };
 const {createRoot}=await import('react-dom/client'),root=createRoot(doc.getElementById('root'));
 const button=label=>[...doc.querySelectorAll('button')].find(b=>b.textContent===label);
 const click=node=>act(async()=>node.click());
 try {
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store'})));
  await click(button('Draft'));
  assert.equal(doc.querySelector('[aria-label="Select Restored Draft for move to Expired"]').disabled,true);
  await click(doc.querySelector('[aria-label="Select Saved Draft for move to Expired"]'));
  await click(button('Move to Expired'));
  const notice=doc.querySelector('dialog[open]');
  assert.match(notice.textContent,/contact your Shopee Hub Specialist to restore this package/i);
  assert.equal(requests.length,0);
  await click(notice.querySelector('button[type=button]'));
  assert.equal(requests.length,0);
  assert.equal(doc.querySelector('dialog[open]'),null);
  await click(button('Move to Expired'));
  await click(doc.querySelector('dialog[open] button[type=submit]'));
  assert.deepEqual(requests,[{action:'expire-drafts',confirmed:true,targets:[{packageId:'ordinary',expectedVersion:2}]}]);
  assert.equal(button('Expired').getAttribute('aria-pressed'),'true');
  assert.equal(doc.querySelector('[aria-label="Restore package Saved Draft"]'),null);
  assert.equal(button('Restore to Draft'),undefined);
 } finally {
  await act(async()=>root.unmount());
  dom.window.close();
  for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}
 }
});

test('Restore opens a date editor with three Campaign choices and keeps saved ranges folded',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-01T02:00:00Z')});
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const doc=dom.window.document;
 const values={window:dom.window,document:doc,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const item={id:'expired',name:'Saved Package',storeId:'store',packageSku:'FIXED-SKU',market:'MY',status:'expired',version:1,
  promotionType:'custom',effectiveFrom:'2020-01-01',effectiveTo:'2020-01-31',sheetSyncStatus:'synced',
  platforms:[{platform:'Shopee',packageSku:'FIXED-SKU'}],components:[],
  priceSchedules:[{id:'normal',market:'MY',priceType:'non_campaign',originalPrice:100,sellingPrice:85,
   promotionType:'custom',effectiveFrom:'2020-01-01',effectiveTo:'2020-01-31'},
  {id:'campaign',market:'MY',priceType:'campaign',originalPrice:100,sellingPrice:80,
   promotionType:'custom',effectiveFrom:'2020-01-24',effectiveTo:'2020-01-25'}]};
 const requests=[];
 let allowed=false, rejectedDateSave=false;
 globalThis.fetch=async(url,options={})=>{
  if(!options.method)return Response.json({source:'database',canRestore:allowed,canDelete:true,packages:[item]});
  const body=JSON.parse(options.body);
  requests.push(body);
  if(body.action==='restore')Object.assign(item,{version:2,status:'draft',sheetSyncStatus:'not_sent',restoreDraft:{expiredVersion:1,sourceVersion:1,datesSet:false}});
  if(body.action==='restore-dates'){
   if(!rejectedDateSave){rejectedDateSave=true;return Response.json({error:'Temporary date save failure'},{status:503});}
   Object.assign(item,{version:3,restoreDraft:{...item.restoreDraft,datesSet:true}});
  }
  return Response.json({ok:true,version:item.version,status:item.status});
 };
 const {createRoot}=await import('react-dom/client'),root=createRoot(doc.getElementById('root'));
 const render=key=>act(async()=>root.render(React.createElement(PackageControl,{key,storeId:'store',storeName:'Store'})));
 const named=value=>doc.querySelector(`[aria-label="${value}"]`);
 const button=label=>[...doc.querySelectorAll('button')].find(b=>b.textContent===label);
 const click=node=>act(async()=>node.click());
 try{
  await render('customer');
  assert.equal(named('Restore package Saved Package'),null);
  allowed=true;
  await render('manager');
  await click(named('Restore package Saved Package'));
  assert.match(doc.querySelector('dialog').textContent,/Set new selling dates before publishing/);
  await click(button('Restore as Draft'));
  assert.deepEqual(requests,[{action:'restore',packageId:'expired',expectedVersion:1}]);
  assert.match(doc.body.textContent,/moved to Draft/);
  assert.match(doc.body.textContent,/FIXED-SKU/);
  assert.equal(named('Publish package Saved Package').disabled,true);
  assert.equal(named('Edit draft Saved Package'),null);
  assert.equal(named('Remove package Saved Package'),null);
  await click(named('Edit dates for Saved Package'));
  const dialog=doc.querySelector('dialog');
  assert.equal(dialog.querySelectorAll('input[type=date]').length,2);
  assert.equal(dialog.querySelector('details').open,false);
  const campaignGrid=dialog.querySelector('.restore-campaign-grid');
  assert.deepEqual([...campaignGrid.querySelectorAll('label span')].map(node=>node.textContent),['Double Day','Mid Month Madness','Payday']);
  const [longTerm,from]=dialog.querySelectorAll('input');
  assert.equal(from.value,'2020-01-01');
  assert.equal(from.readOnly,true);
  await click(longTerm);
  assert.equal(dialog.querySelectorAll('input[type=date]').length,1);
  assert.match(dialog.textContent,/Until ended/);
  const payday=campaignGrid.querySelectorAll('input')[2];
  assert.equal(payday.disabled,false);
  await click(payday);
  await act(async()=>dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
  assert.match(dialog.textContent,/Temporary date save failure/);
  assert.equal(from.value,'2020-01-01');
  assert.equal(longTerm.checked,true);
  assert.equal(named('Publish package Saved Package').disabled,true);
  await act(async()=>dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
  assert.deepEqual(requests.at(-1),{action:'restore-dates',packageId:'expired',expectedVersion:2,setLongTerm:true,dates:[
   {id:'normal',effectiveFrom:'2020-01-01',effectiveTo:null},
   {id:'campaign',effectiveFrom:'2020-01-24',effectiveTo:'2020-01-25'},
  ],campaignChoices:[{month:'2027-02',event:'payday',selected:true}]});
  assert.equal(doc.querySelector('dialog'),null);
  assert.equal(named('Publish package Saved Package').disabled,false);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});

test('Staging samples stay separate from real packages and expose no mutation or export actions',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app/?section=packages&packageSamples=1'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const requests=[];
 globalThis.fetch=async(url,options={})=>{requests.push({url,method:options.method??'GET'});return {ok:true,json:async()=>({source:'database',canDelete:false,canExportKits:true,packages:[{id:'real',storeId:'store',name:'Real saved package',packageSku:'REAL',market:'MY',status:'active',version:1,promotionType:'monthly',originalPrice:10000,sellingPrice:8000,effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31',components:[],platforms:[],sheetSyncStatus:'synced'}]})};};
 const {createRoot}=await import('react-dom/client'),root=createRoot(dom.window.document.getElementById('root')),doc=dom.window.document;
 const click=async(label)=>{const button=[...doc.querySelectorAll('button')].find(b=>b.textContent===label);assert.ok(button,label);await act(async()=>button.click());};
 try{
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store',allowSamplePreview:true})));
  assert.equal(doc.querySelectorAll('.package-card').length,10);assert.match(doc.body.textContent,/Sample data · Read only/);assert.doesNotMatch(doc.body.textContent,/Real saved package/);
  for(const label of ['+ New Package','Create Package','Edit Draft','Edit / Modify','Migrate & Edit','End Package','Remove Package','Retry Sheet Sync'])assert.equal([...doc.querySelectorAll('button')].find(b=>b.textContent===label),undefined,label);
  assert.equal(doc.querySelector('.kit-export-button'),null);assert.equal(doc.querySelector('.kit-package-selector'),null);assert.equal(doc.querySelector('.package-catalog-select-all'),null);
  await click('List View');await act(async()=>doc.querySelector('[aria-label="View details for October Beauty Bundle"]').click());assert.match(doc.querySelector('[aria-label="View details for October Beauty Bundle"]').closest('tr').textContent,/S\$ 49.90/);
  await act(async()=>doc.querySelector('[aria-label="View details for Daily Wellness · 日常保健套装"]').click());assert.match(doc.querySelector('.package-sheet-detail').textContent,/DEMO-GIFT/);
  assert.equal(doc.querySelector('.package-sheet-detail .package-delete'),null);
  await click('Long Term');assert.equal(doc.querySelectorAll('.package-sheet tbody>tr').length,3);
  await click('All Types');await click('Draft');assert.equal(doc.querySelectorAll('.package-sheet tbody>tr').length,1);
  await click('Back to real data');assert.match(doc.body.textContent,/Real saved package/);assert.doesNotMatch(doc.body.textContent,/Daily Wellness/);
  assert.ok(requests.every(r=>r.method==='GET'));
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'',storeName:'No Store Selected',allowSamplePreview:true})));
  assert.equal(doc.querySelectorAll('.package-sheet tbody>tr:not(.package-sheet-detail)').length,10);
  // Production must ignore the sample query even for Super Admin.
  await act(async()=>root.unmount());
  dom.reconfigure({url:'https://shopee-hub-v2-260731.vercel.app/?packageSamples=1'});
  const productionRoot=createRoot(doc.getElementById('root'));
  await act(async()=>productionRoot.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store',allowSamplePreview:true})));
  assert.match(doc.body.textContent,/Real saved package/);assert.doesNotMatch(doc.body.textContent,/View sample data|Daily Wellness/);
  await act(async()=>productionRoot.unmount());
 }finally{dom.window.close();for(const [key,desc]of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});

test('compact packages load real history only on demand, retry errors locally and discard late histories after a store switch',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const item=store=>({id:`package-${store}`,name:`Package ${store}`,storeId:store,packageSku:`SKU-${store}`,market:'MY',status:'active',version:2,promotionType:'custom',originalPrice:10000,sellingPrice:9000,effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31',components:[],platforms:[],sheetSyncStatus:'synced',historyLoaded:false});
 const calls=[];let firstFailure=true,lateResolve,lateSignal;
 globalThis.fetch=async(url,options={})=>{calls.push({url,options});const parsed=new URL(url,'https://local.test');const store=parsed.searchParams.get('storeId');if(parsed.searchParams.get('history')!=='1')return Response.json({environment:'local',source:'database',packages:[item(store)]});
 if(store==='a'&&firstFailure){firstFailure=false;return Response.json({error:'temporary history error'},{status:503});}
 if(store==='a'){lateSignal=options.signal;return new Promise(resolve=>lateResolve=resolve);}
 return Response.json({environment:'local',storeId:'b',packageId:'package-b',history:[{version:2,components:[],changeNote:'Real B history',effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31'}]});};
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root')),doc=dom.window.document;
 const named=label=>doc.querySelector(`[aria-label="${label}"]`);const clickText=async text=>act(async()=>[...doc.querySelectorAll('button')].find(b=>b.textContent===text).click());
 try{
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'a',storeName:'A'})));assert.equal(calls.length,1);assert.match(calls[0].url,/compact=1/);assert.equal(doc.querySelector('.version-history'),null);
  await act(async()=>named('View history for Package a').click());assert.match(doc.body.textContent,/History could not be loaded/);assert.match(doc.body.textContent,/Package a/);assert.equal(calls.length,2);
  await clickText('Retry history');assert.match(doc.body.textContent,/Loading history/);
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'b',storeName:'B'})));assert.equal(lateSignal.aborted,true);assert.match(doc.body.textContent,/Package b/);
  await act(async()=>lateResolve(Response.json({environment:'local',storeId:'a',packageId:'package-a',history:[{version:9,changeNote:'STALE A HISTORY',components:[]}]})));assert.doesNotMatch(doc.body.textContent,/STALE A HISTORY/);
  await act(async()=>named('View history for Package b').click());assert.match(doc.body.textContent,/Real B history/);assert.doesNotMatch(doc.body.textContent,/STALE A HISTORY/);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});

test('pending, failed and stale store requests never appear as an empty package list',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const requests=[];
 globalThis.fetch=()=>new Promise((resolve,reject)=>requests.push({resolve,reject}));
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root')),doc=dom.window.document;
 const render=async storeId=>act(async()=>root.render(React.createElement(PackageControl,{storeId,storeName:storeId})));
 const assertPending=()=>{assert.match(doc.body.textContent,/Loading packages/);assert.doesNotMatch(doc.body.textContent,/No Packages|0 matching/);assert.deepEqual([...doc.querySelectorAll('.package-metrics strong')].map(n=>n.textContent),['—','—','—','—']);};
 try{
  await render('first');assertPending();
  await render('second');assertPending();
  await act(async()=>requests[0].resolve(Response.json({packages:[]})));assertPending();
  await act(async()=>requests[1].reject(new Error('offline')));
  assert.match(doc.body.textContent,/Packages could not be loaded/);assert.doesNotMatch(doc.body.textContent,/No Packages|Loading packages/);
  await act(async()=>[...doc.querySelectorAll('button')].find(n=>n.textContent==='Retry').click());assertPending();
  await act(async()=>requests[2].resolve(Response.json({source:'database',packages:[]})));
  assert.match(doc.body.textContent,/No Packages In This View/);assert.equal(doc.querySelector('.package-metrics strong').textContent,'0');
  await render('third');assertPending();
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,desc]of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else Reflect.deleteProperty(globalThis,key);}}
});
