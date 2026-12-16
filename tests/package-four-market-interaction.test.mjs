import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
const dir=new URL('../node_modules/.package-four-market-test/',import.meta.url);
await mkdir(dir,{recursive:true});
await build({entryPoints:[new URL('../app/package-control.tsx',import.meta.url).pathname],outfile:new URL('ui.mjs',dir).pathname,bundle:true,format:'esm',platform:'browser',jsx:'automatic',packages:'external',logLevel:'silent'});
const {PackageControl}=await import(new URL('ui.mjs',dir));

test('four-market creation, draft editing and recurring prices preserve currencies, defaults and filtered List columns',async(t)=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-10-05T03:00:00Z')});
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const markets=['MY','SG','TH','PH'];
 const base={id:'legacy-th',name:'Legacy Thailand',storeId:'store',packageSku:'TH-SKU',market:'TH',status:'active',version:1,promotionType:'custom',originalPrice:10000,sellingPrice:9000,effectiveFrom:'2026-10-01',effectiveTo:null,components:[{inventorySku:'TH-INV',name:'Product',quantity:1,kind:'product'}],platforms:[{platform:'Shopee',packageSku:'TH-SKU'}],sheetSyncStatus:'synced'};
 const draft={...base,id:'four',name:'Four Markets',status:'draft',promotionType:'monthly',effectiveFrom:'2026-11-01',effectiveTo:'2026-11-30',components:[{inventorySku:'',name:'',quantity:1,kind:'product'}]};
 let packages=[base,draft];const submitted=[];
 globalThis.fetch=async(url,options={})=>{if(options.method==='POST'){const body=JSON.parse(options.body);submitted.push(body);const item={...base,...body,id:'four',name:body.name,market:body.markets.join(','),status:body.mode==='draft'?'draft':'active',version:submitted.length,priceSchedules:body.priceSchedules.map(line=>({...line,originalPrice:Number(line.originalPrice),sellingPrice:Number(line.sellingPrice)}))};packages=[base,item];return {ok:true,json:async()=>({ok:true,packageId:'four',version:item.version,status:item.status})};}return {ok:true,json:async()=>({source:'database',packages})};};
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root'));const doc=dom.window.document;
 const click=async(text,scope=doc)=>{const button=[...scope.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(button,`button ${text}`);await act(async()=>button.click());};
 const set=async(input,value)=>{assert.ok(input);await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});};
 const marketChecks=()=>[...doc.querySelectorAll('.market-selector label')].map(label=>[label.querySelector('b').textContent,label.querySelector('input')]);
 try {
 await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Thailand Store',storePlatform:'Shopee TH'})));
 assert.match(doc.querySelector('.package-card').textContent,/฿ 90.00/);
 const createButton=doc.querySelector('button.package-workspace-create');
 assert.ok(createButton, 'the store workspace offers Create Packages');
 assert.match(createButton.textContent,/Create Packages$/);
 await act(async()=>createButton.click());
 assert.equal(doc.querySelector('.batch-grid-tools select').value,'TH');
 assert.equal(doc.querySelector('input[type=file]'),null);
 await click('Back to Packages');
 await click('Edit Draft');assert.deepEqual(marketChecks().filter(([,input])=>input.checked).map(([code])=>code),['TH']);
 for(const [,input] of marketChecks())if(!input.checked)await act(async()=>input.click());
 await set(doc.querySelector('input[placeholder="e.g. Golden Package 肾心健康"]')??doc.querySelector('.package-detail-grid input'),'Four Markets');
 await set(doc.querySelector('.listing-skus input'),'FOUR-SKU');
 await click('Same Price Every Day',doc.querySelector('.selling-price-mode'));
 const priceField=(market,key)=>doc.querySelector(`.package-price-matrix td[data-market="${market}"] [data-price-field="${key}"]`);
 assert.deepEqual([...doc.querySelectorAll('.package-price-matrix thead th')].slice(1).map(th=>th.textContent.trim()),
  ['Malaysia RM','Singapore S$','Thailand ฿','Philippines ₱']);
 assert.deepEqual([...doc.querySelectorAll('.package-price-matrix tbody th')].map(th=>th.textContent),['Original Price','Discounted Price']);
 for(const [index,market] of ['TH','MY','SG','PH'].entries()){await set(priceField(market,'nonCampaignOriginal'),String(100+index*100));await set(priceField(market,'nonCampaignSelling'),String(90+index*100));}
 const november=doc.querySelector('.selling-month-picker button[aria-label="November 2026"]');
 assert.ok(november);
 if(november.getAttribute('aria-pressed')==='false')await act(async()=>november.click());
 await act(async()=>doc.querySelector('[role="combobox"]').focus());await click('+ Add New Product');await set(doc.querySelector('[aria-label="New Inventory SKU 1"]'),'FOUR-INV');await set(doc.querySelector('[aria-label="Product Name 1"]'),'Four market product');
 await click('Save Draft');assert.equal(submitted.length,1,doc.querySelector('.package-error-popout')?.textContent);
 assert.deepEqual([...submitted[0].markets].sort(),markets.slice().sort());
 assert.equal(submitted[0].mode,'draft');assert.equal(submitted[0].priceSchedules.length,8);
 for(const market of markets){const normal=submitted[0].priceSchedules.find(line=>line.market===market&&line.priceType==='non_campaign');const campaign=submitted[0].priceSchedules.find(line=>line.market===market&&line.priceType==='campaign');assert.equal(campaign.sellingPrice,normal.sellingPrice);}
 await click('Edit Draft');assert.deepEqual(marketChecks().filter(([,input])=>input.checked).map(([code])=>code),markets);
 assert.equal(priceField('TH','nonCampaignSelling').value,'90');
 await click('Normal Day Price & Campaign Day Price',doc.querySelector('.selling-price-mode'));
 for(const market of markets)await set(priceField(market,'normalLateSelling'),priceField(market,'nonCampaignSelling').value);
 await click('Long-term',doc.querySelector('[aria-label="Selling schedule type"]'));
 await click('Repeat Campaigns Monthly',doc.querySelector('.package-selling-schedule'));
 for(const market of markets){
  await set(priceField(market,'nonCampaignOriginal'),'500');
  await set(priceField(market,'campaignSelling'),market==='PH'?'350':'400');
 }
 await click('Create Package',doc.querySelector('.form-actions'));assert.equal(submitted.length,2,doc.querySelector('.package-error-popout')?.textContent);
 assert.equal(submitted[1].mode,'publish');assert.equal(submitted[1].campaignLongTerm,true);
 for(const event of submitted[1].recurringCampaign.events){assert.deepEqual(Object.keys(event.prices),markets);assert.equal(event.prices.PH.sellingPrice,350);assert.equal(event.prices.TH.sellingPrice,400);}
 const four=[...doc.querySelectorAll('.package-card')].find(card=>card.querySelector('h3')?.textContent==='Four Markets');assert.match(four.textContent,/฿/);assert.match(four.textContent,/₱ 350.00/);assert.match(four.textContent,/S\$/);assert.match(four.textContent,/RM/);
 await click('Edit / Modify',four);const ph=doc.querySelector('[aria-label="PH Campaign Day Price"]');assert.equal(ph.value,'350');await set(ph,'330');await click('Long-term',doc.querySelector('[aria-label="Selling schedule type"]'));await click('Save Changes');assert.equal(submitted[2].recurringCampaign.events[0].prices.PH.sellingPrice,330);assert.equal(submitted[2].longTerm,true);assert.ok(submitted[2].priceSchedules.filter(line=>line.priceType==='non_campaign').every(line=>line.effectiveTo===null));
 await click('List View');assert.deepEqual([...doc.querySelectorAll('.package-sheet thead th')].map(n=>n.textContent),['Package','Original Price','Early Month','Campaign','Month End','Status']);
 await set(doc.querySelector('[aria-label="Search package or platform SKU"]'),'Legacy Thailand');assert.equal(doc.querySelectorAll('.package-sheet tr[data-package-id]').length,1);assert.match(doc.querySelector('.package-sheet').textContent,/฿ 90.00/);
 await act(async()=>doc.querySelector('[aria-label="View details for Legacy Thailand"]').click());assert.equal(doc.querySelector('.package-sheet-detail td').colSpan,6);
 } finally {await act(async()=>root.unmount());dom.window.close();for(const [key,desc] of Object.entries(prior)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
});
