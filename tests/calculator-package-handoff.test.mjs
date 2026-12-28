import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';

const dir=new URL('../node_modules/.calculator-handoff-test/',import.meta.url);
await mkdir(dir,{recursive:true});
await build({entryPoints:[new URL('../app/page.tsx',import.meta.url).pathname],outfile:new URL('page.mjs',dir).pathname,bundle:true,format:'esm',platform:'browser',packages:'external',jsx:'automatic',logLevel:'silent'});
const {default:Home}=await import(new URL('page.mjs',dir));
const waitFor=async(check)=>{for(let i=0;i<150;i++){if(check())return;await act(async()=>new Promise(r=>setTimeout(r,10)));}assert.ok(check(),'expected handoff UI did not arrive');};
async function setup({open=()=>null,storageBlocked=false,modules=['calculator','packages'],storeId='test-store',environment='staging',section='calculator',storeName='Test Store'}={}){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/?section='+section});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,crypto:dom.window.crypto,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [k,v]of Object.entries(values))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
 dom.window.open=open;
 dom.window.scrollTo=()=>{};
 if(storageBlocked)Object.defineProperty(dom.window.Storage.prototype,'setItem',{value(){throw new dom.window.DOMException('Storage full','QuotaExceededError');}});
 const calls=[];
 globalThis.fetch=async(url,options={})=>{calls.push({url,options});const body=String(url).startsWith('/api/dashboard')?{environment,user:{email:'client@example.test'},access:{role:'customer',enabledModules:modules,clientEnabledModules:modules,canManagePermissions:false},stores:[{id:'test-store',name:storeName,platform:'Shopee MY',contacts:[]}],selectedStoreId:storeId,snapshot:null,actions:[],adPerformance:[],adBalance:null,productProfile:null,platformVoucher:{early:0,campaign:0,late:5,updatedAt:"2026-11-05T00:00:00Z"},coFundVouchers:[],coFundVerified:true,coFundObservedAt:"2026-12-14T00:00:00Z"}:String(url).startsWith('/api/store-projects')?{projects:[],allowedStoreIds:['test-store']}:String(url).includes('inventory-skus')?{products:[],canEdit:false}:{packages:[],source:'database',canDelete:false};return{ok:true,status:200,json:async()=>body};};
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root'));
 await act(async()=>root.render(React.createElement(Home)));
 if(section==='calculator'){
  await waitFor(()=>dom.window.document.querySelector('.calculator-selection-bar'));
  const late=dom.window.document.querySelector('[aria-label="normalLate Platform Voucher percentage"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(late,'5');late.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 }
 const click=async(text)=>{const b=[...dom.window.document.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,`missing ${text}`);await act(async()=>b.click());};
 return {dom,calls,click,close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,v]of Object.entries(prior)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}

const rowNames = doc => [...doc.querySelectorAll('input[aria-label$="Package · Package Name"]')].map(cell=>cell.value);
const choose = async(env, id)=>act(async()=>env.dom.window.document.querySelector('[aria-label="Select Calculator package '+id+'"]').click());
test('selected packages open directly in the same Dashboard grid with three Calculator prices', async()=>{
 const env=await setup({open:()=>assert.fail('Unexpected popup')});
 try{
  const doc=env.dom.window.document;
  assert.doesNotMatch(doc.body.textContent,/Download Excel/);
  await choose(env,2);await choose(env,3);
  await env.click('Create Selected Packages (2)');
  await waitFor(()=>doc.querySelector('.batch-entry-table'));
  assert.deepEqual(rowNames(doc),['Package B','Package C']);
  assert.equal(doc.querySelector('input[aria-label="Row 1 · MY · RM · Normal · 1st–15th"]').value,'358.00');
  assert.equal(doc.querySelector('input[aria-label="Row 1 · MY · RM · Campaign Day"]').value,'358.00');
  assert.ok(Number(doc.querySelector('input[aria-label="Row 1 · MY · RM · Normal · 16th–End"]').value)>358);
  assert.doesNotMatch(doc.body.textContent,/Import Excel|Replace File/);
  assert.equal(doc.querySelector('input[type=file]'),null);
  assert.equal(doc.querySelector('.batch-grid-tools label:nth-child(2) select').value,'product');
  assert.ok(env.calls.every(c=>!c.options.method),'opening the grid must not create packages or save pricing records');
 }finally{await env.close();}
});
test('single creation works in memory when session storage is unavailable',async()=>{
 const env=await setup({storageBlocked:true});
 try{
  await env.click('Create Package');
  await waitFor(()=>env.dom.window.document.querySelector('.batch-entry-table'));
  assert.deepEqual(rowNames(env.dom.window.document),['Package A']);
 }finally{await env.close();}
});
test('accounts without package access stay in Calculator and see the reason',async()=>{
 const env=await setup({modules:['calculator']});
 try{
  await choose(env,1);await env.click('Create Selected Packages (1)');
  assert.match(env.dom.window.document.querySelector('[role=alert]').textContent,/access to Packages/);
  assert.ok(env.dom.window.document.querySelector('.price-calculator'));
  assert.ok(env.calls.every(c=>!c.options.method));
 }finally{await env.close();}
});

test('selling schedule asks for a month and keeps advanced dates out of the default view',async()=>{
 const env=await setup();
 try{
  const {document}=env.dom.window;
  await env.click('Create Package');
  await waitFor(()=>document.querySelector('.package-selling-schedule'));
  const panel=document.querySelector('.package-selling-schedule');
  assert.equal(panel.querySelectorAll('.selling-calendar-months [aria-pressed="true"]').length,0);
  assert.equal(panel.querySelectorAll('input[type=date]').length,0);
  const toolbar=panel.querySelector('.selling-toolbar');
  const priceMode=toolbar.querySelector('[aria-label="Package pricing"]');
  assert.equal(toolbar.querySelector('h3').textContent,'Selling Schedule');
  assert.equal(priceMode.querySelector('[aria-pressed=true]').textContent,'Normal Day Price & Campaign Day Price');
  assert.match(toolbar.textContent,/Same Price Every Day/);
  assert.match(panel.textContent,/Checked dates use the Campaign Day Price/);
  const picker=toolbar.querySelector('.selling-month-picker');
  assert.equal(picker.open,false);
  await act(async()=>picker.querySelector('summary').click());
  assert.equal(picker.open,true);
  await env.click('›');
  const [jan,,march]=panel.querySelectorAll('.selling-calendar-months button');
  await act(async()=>jan.click());
  await act(async()=>march.click());
  assert.equal(panel.querySelectorAll('.selling-calendar-months [aria-pressed="true"]').length,2);
  const [januaryPlan,marchPlan]=panel.querySelectorAll('.selling-month-plan');
  assert.match(januaryPlan.textContent,/14 Jan – 15 Jan \d{4} · 2 days/);
  assert.match(marchPlan.textContent,/24 Mar – 25 Mar \d{4} · 2 days/);
  assert.deepEqual([...januaryPlan.querySelectorAll('input[type=checkbox]')].map(field=>field.checked),[true,true,true]);
  const januaryMidMonth=januaryPlan.querySelector('[aria-label="Mid Month"]');
  await act(async()=>januaryMidMonth.click());
  assert.equal(januaryMidMonth.checked,false);
  assert.equal(marchPlan.querySelector('[aria-label="Mid Month"]').checked,true);
  await act(async()=>jan.click());
  await act(async()=>jan.click());
  assert.equal(panel.querySelector('.selling-month-plan [aria-label="Mid Month"]').checked,false);

  await env.click('Done');
  assert.equal(picker.open,false);
  assert.match(picker.querySelector('summary').textContent,/2 months/);
  await env.click('Same Price Every Day');
  assert.equal(toolbar.querySelector('select[aria-label="Whole-month price from"]'),null);
  assert.equal(panel.querySelectorAll('.selling-month-plan input[type=checkbox]').length,0);
  const discounted=()=>document.querySelector('[aria-label="Row 1 · MY · RM · Discounted Price"]');
  const priceHeaders=()=>[...document.querySelectorAll('.batch-entry-table thead tr:nth-child(2) th')].slice(1,3).map(el=>el.textContent);
  assert.deepEqual(priceHeaders(),['Original Price','Discounted Price']);
  assert.equal(discounted().value,'289.00');
  await act(async()=>{
   Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype,'value').set.call(discounted(),'277.50');
   discounted().dispatchEvent(new env.dom.window.Event('input',{bubbles:true}));
  });
  await env.click('Normal Day Price & Campaign Day Price');
  assert.equal(panel.querySelectorAll('.selling-month-plan input[type=checkbox]').length,6);
  assert.equal(document.querySelector('[aria-label="Row 1 · MY · RM · Normal · 1st–15th"]').value,'289.00');
  await env.click('Same Price Every Day');
  assert.equal(discounted().value,'277.50');
  await env.click('Normal Day Price & Campaign Day Price');
  const calculatorPrices=()=>['Normal · 1st–15th','Campaign Day','Normal · 16th–End'].map(
   label=>document.querySelector(`input[aria-label="Row 1 · MY · RM · ${label}"]`)?.value,
  );
  const monthlyPrices=calculatorPrices();
  assert.ok(monthlyPrices.every(price=>Number(price)>0));
  await env.click('Long-term');
  assert.deepEqual(calculatorPrices(),monthlyPrices);
  assert.equal(panel.querySelectorAll('input[type=date]').length,1);
  assert.equal(panel.querySelectorAll('.selling-month-picker').length,0);
  await env.click('Early Bird');
  assert.equal(panel.querySelectorAll('input[type=date]').length,2);
  assert.equal(panel.querySelectorAll('input[type=checkbox]').length,0);
  const earlyBirdHeaders=[...document.querySelectorAll('.batch-entry-table th')].map(header=>header.textContent);
  assert.ok(earlyBirdHeaders.includes('Normal · 1st–15th'));
  assert.ok(earlyBirdHeaders.includes('Campaign Day'));
  assert.ok(earlyBirdHeaders.includes('Normal · 16th–End'));
  assert.deepEqual(calculatorPrices(),monthlyPrices);
  const [start,end]=panel.querySelectorAll('input[type=date]');
  const setDate=async(input,value)=>act(async()=>{
   Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype,'value').set.call(input,value);
   input.dispatchEvent(new env.dom.window.Event('input',{bubbles:true}));
  });
  await setDate(start,'2090-12-10');
  await setDate(end,'2090-12-15');
  assert.match(panel.textContent,/10 Dec – 12 Dec 2090 · 3 days/);
  assert.match(panel.textContent,/14 Dec – 15 Dec 2090 · 2 days/);
  assert.deepEqual(calculatorPrices(),monthlyPrices);
  await env.click('Same Price Every Day');
  assert.equal(toolbar.querySelector('select[aria-label="Whole-month price from"]'),null);
  await env.click('Normal Day Price & Campaign Day Price');
  assert.deepEqual(calculatorPrices(),monthlyPrices);
  assert.ok(env.calls.every(call=>!call.options.method));
 }finally{await env.close();}
});

test('manual same-price entry asks for the selling price without asking for a Calculator source',async()=>{
 const env=await setup({section:'packages'});
 try{
  const {document,Event}=env.dom.window;
  await waitFor(()=>document.querySelector('select[aria-label="Project selector"] option[value="store:test-store"]'));
  const project=document.querySelector('select[aria-label="Project selector"]');
  await act(async()=>{project.value='store:test-store';project.dispatchEvent(new Event('change',{bubbles:true}));});
  await waitFor(()=>document.querySelector('.package-workspace-create'));
  await act(async()=>document.querySelector('.package-workspace-create').click());
  await waitFor(()=>document.querySelector('.batch-entry-table'));
  await env.click('Same Price Every Day');
  assert.equal(document.querySelectorAll('select[aria-label="Whole-month price from"]').length,0);
  const headers=[...document.querySelectorAll('.batch-entry-table th')].map(header=>header.textContent);
  assert.ok(headers.includes('Original Price'));
  assert.ok(headers.includes('Discounted Price'));
  assert.ok(!headers.includes('Campaign Day'));
  assert.ok(document.querySelector('input[aria-label="Row 1 · MY · RM · Discounted Price"]'));
 }finally{await env.close();}
});

test('a package image uploads in one step and bulk drop matches its Listing SKU without saving',async()=>{
 const env=await setup({storeName:'AgePros By Swissmed'});
 try{
  const {document,Event}=env.dom.window;
  await env.click('Create Package');
  await waitFor(()=>document.querySelector('.batch-entry-table'));
  const listing=[...document.querySelectorAll('.batch-entry-table input')].find(input=>input.getAttribute('aria-label')?.includes('Shopee SKU'));
  assert.ok(listing,'the listing SKU input exists');
  const setValue=Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype,'value').set;
  await act(async()=>{setValue.call(listing,'QC-SKU');listing.dispatchEvent(new Event('input',{bubbles:true}));});
  const row=document.querySelector('.batch-preview-card');
  const upload=row.querySelector('[aria-label="Upload package image"]');
  assert.ok(upload&&!upload.closest('details'),'the row picker is visible immediately');
  assert.equal(row.querySelector('.package-image-options').open,false);
  const invalid=new File(['bad'],'bad.txt',{type:'text/plain'});
  Object.defineProperty(upload,'files',{value:[invalid]});
  await act(async()=>upload.dispatchEvent(new Event('change',{bubbles:true})));
  assert.match(row.textContent,/Image rejected/);
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=','base64');
  const matched=new File([bytes],'QC-SKU.png',{type:'image/png'});
  const unmatched=new File([bytes],'Unmatched.png',{type:'image/png'});
  const drop=new Event('drop',{bubbles:true,cancelable:true});
  Object.defineProperty(drop,'dataTransfer',{value:{types:['Files'],files:[matched,unmatched]}});
  await act(async()=>document.querySelector('.bulk-images-drop').dispatchEvent(drop));
  assert.equal(row.querySelector('img[alt="package image preview"]')?.width,48);
  assert.doesNotMatch(row.textContent,/Image rejected/);
  assert.ok(document.querySelector('[aria-label="Package for Unmatched.png"]'));
  assert.equal(document.querySelector('[aria-label="Package for QC-SKU.png"]'),null);
  assert.equal(row.querySelector('input[type="date"],input[type="month"]'),null);
  assert.equal(document.querySelector('.batch-schedule-section [role="switch"]').checked,false);
  assert.ok(env.calls.every(call=>!call.options.method),'attaching images in the browser must not save or upload packages');
 }finally{await env.close();}
});
