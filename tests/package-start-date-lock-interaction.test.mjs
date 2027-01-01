import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
const dir=new URL('../node_modules/.package-start-date-test/',import.meta.url);await mkdir(dir,{recursive:true});
await build({entryPoints:['app/package-control.tsx'],outfile:new URL('ui.mjs',dir).pathname,bundle:true,platform:'browser',format:'esm',jsx:'automatic',packages:'external',logLevel:'silent'});
const {PackageControl}=await import(new URL('ui.mjs',dir));

test('Edit keeps started origins read-only, offers End Date, and leaves future/draft starts editable in Grid and All Stores List',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'}),RealDate=globalThis.Date;
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));for(const [k,v] of Object.entries(values))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
 globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-11-01T16:30:00Z']));}static now(){return new RealDate('2026-11-01T16:30:00Z').getTime();}};
 const line=(type,start,end=null)=>({market:'MY',priceType:type,originalPrice:120,sellingPrice:90,promotionType:'custom',effectiveFrom:start,effectiveTo:end});
 const base=(id,start,status='active',platform='Shopee MY')=>({id,name:id,storeId:'store',storeName:'Test Store',storePlatform:platform,packageSku:id,market:'MY',status,version:1,promotionType:'custom',originalPrice:12000,sellingPrice:9000,effectiveFrom:start,effectiveTo:null,components:[{inventorySku:'ITEM',name:'Item',quantity:1,kind:'product'}],platforms:[{platform:'Shopee',packageSku:id}],sheetSyncStatus:'synced',samePricing:false,priceSchedules:[line('non_campaign',start),line('campaign',start)]});
 const packages=[base('Started','2026-10-01'),base('Future','2026-12-01','scheduled'),base('Draft','2026-10-01','draft'),base('TH boundary','2026-11-02','scheduled','Shopee TH'),base('MY boundary','2026-11-02','active'),{...base('Expired','2026-09-01','expired'),pendingVersion:2}];
 packages[0].priceSchedules[1].originalPrice=115;
 packages[0].recurringCampaign={schema:1,startDate:'2026-10-01',endDate:null,events:[
  {id:'mid_month',startDay:14,endDay:15,prices:{MY:{originalPrice:115,sellingPrice:90}}},
 ]};
 packages.find(p=>p.id==='Future').priceSchedules.forEach(p=>p.effectiveTo='2026-12-31');
 const noCampaign=base('No Campaign','2026-12-01','scheduled');
 noCampaign.priceSchedules=[line('non_campaign','2026-12-01','2026-12-31')];
 packages.push(noCampaign);
 const uniform={...base('Uniform','2026-11-01'),samePricing:true,priceSchedules:[
  {...line('non_campaign','2026-11-01','2026-11-30'),promotionType:'monthly'},
  {...line('campaign','2026-11-11','2026-11-11'),promotionType:'monthly'},
 ]};
 packages.push(uniform);
 const submissions=[];
 let staffCanEditOriginal=false;
 globalThis.fetch=async(_url,options)=>{
  if(options?.method==='POST'){
   submissions.push(JSON.parse(options.body));
   return {ok:true,json:async()=>({ok:true,packageId:uniform.id,version:2})};
  }
  return {ok:true,json:async()=>({source:'database',canCreate:true,canDelete:false,canExportKits:false,canAdjustOriginalPrice:staffCanEditOriginal,packages})};
 };
 const {createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root')),doc=document;
 const click=async(text,scope=doc)=>{const b=[...scope.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);await act(async()=>b.click());};
 const price=(market,key)=>doc.querySelector(`.package-price-matrix td[data-market="${market}"] [data-price-field="${key}"]`);
 const setPrice=async(market,key,value)=>act(async()=>{
  const input=price(market,key);
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
 });
 const open=async(name)=>{const card=[...doc.querySelectorAll('.package-card')].find(c=>c.querySelector('h3')?.textContent===name);await click(name==='Draft'?'Edit Draft':'Edit / Modify',card);};
 const starts=()=>[...doc.querySelectorAll('.pricing-section input[type="date"]')].filter(x=>x.getAttribute('aria-label')==='Start Date'||x.closest('label')?.textContent.startsWith('Start Date'));
 try{
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store',storePlatform:'Shopee MY'})));
  const expiredCard=[...doc.querySelectorAll('.package-card')].find(card=>card.querySelector('h3')?.textContent==='Expired');
  assert.ok(expiredCard);
  assert.ok(expiredCard.querySelector('button[aria-label="View history for Expired"]'));
  assert.ok(!expiredCard.querySelector('button[aria-label="Edit package Expired"]'));
  assert.ok(!expiredCard.querySelector('button[aria-label^="Retry Google Sheet sync"]'));
  await open('Started');assert.equal(starts().length,1);assert.ok(starts().every(x=>x.disabled));
  const originalInputs=()=>[...doc.querySelectorAll('[data-price-field$="Original"]')];
  assert.equal(originalInputs().length,1);
  assert.ok(originalInputs().every(input=>input.readOnly&&input.value==='120'));
  assert.equal(price('MY','normalLateSelling').value,'90','legacy Normal price carries into both rows at first');
  assert.deepEqual([...doc.querySelectorAll('.package-price-matrix tbody th')].map(th=>th.textContent),
   ['Original Price','Normal Day 1–15','Normal Day 16–31','Campaign Day']);
  assert.ok([...doc.querySelectorAll('.package-price-editor input[data-price-field$="Selling"]')].every(input=>!input.readOnly&&!input.disabled));
  const [my,sg,th,ph]=doc.querySelectorAll('.market-selector input[type="checkbox"]');
  assert.ok(my.checked&&my.disabled);
  assert.ok([sg,th,ph].every(input=>!input.checked&&!input.disabled));
  await act(async()=>sg.click());
  assert.ok(sg.checked);
  assert.deepEqual(originalInputs().map(input=>[input.value,input.readOnly]),[['120',true],['',false]]);
  assert.equal(price('SG','campaignOriginal'),null);
  await act(async()=>sg.click());
  assert.equal(originalInputs().length,1);
  assert.ok(my.checked&&my.disabled);
  const normal=doc.querySelector('.normal-schedule-dates');await click('Set End Date',normal);
  assert.equal(normal.querySelector('input[type="date"]').disabled,true);assert.equal([...normal.querySelectorAll('input[type="date"]')][1].disabled,false);assert.equal([...normal.querySelectorAll('input[type="date"]')][0].value,'2026-10-01');
  await click('Cancel');await open('Future');assert.equal(starts().length,1);assert.ok(starts().every(x=>!x.disabled));await click('Cancel');
  await open('Draft');assert.ok(starts().every(x=>!x.disabled));assert.ok(originalInputs().every(input=>!input.readOnly));await click('Cancel');
  await open('Uniform');
  await act(async()=>doc.querySelectorAll('.market-selector input')[1].click());
  const sgInputs=doc.querySelectorAll('.package-price-matrix td[data-market="SG"] input');
  for(const [input,value] of [[sgInputs[0],'110.00'],[sgInputs[1],'84.25']]){
   await act(async()=>{
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
   });
  }
  await click('Save Changes');
  assert.equal(submissions.length,1,doc.querySelector('.package-error-popout')?.textContent);
  assert.deepEqual(submissions[0].markets,['MY','SG']);
  assert.deepEqual(submissions[0].priceSchedules.filter(row=>row.market==='SG'),uniform.priceSchedules.map(row=>({
   ...row,market:'SG',originalPrice:'110.00',sellingPrice:'84.25',
  })));
  await open('Started');
  await click('Save Changes');
  assert.equal(submissions.length,2,doc.querySelector('.package-error-popout')?.textContent);
  assert.equal(submissions[1].pricingMode,'normal_campaign');
  assert.equal(submissions[1].normalMonthlyRule,null);
  assert.equal(submissions[1].priceSchedules.find(row=>row.priceType==='campaign').originalPrice,'115');
  await open('Started');
  await setPrice('MY','nonCampaignSelling','83');
  assert.equal(price('MY','normalLateSelling').value,'90');
  await click('Save Changes');
  assert.equal(submissions.length,3,doc.querySelector('.package-error-popout')?.textContent);
  assert.deepEqual(submissions[2].normalMonthlyRule.prices.MY,{
   early:{originalPrice:120,sellingPrice:83},late:{originalPrice:120,sellingPrice:90},
  });
  await open('Started');
  await act(async()=>doc.querySelectorAll('.market-selector input')[1].click());
  await setPrice('SG','nonCampaignOriginal','140');
  await setPrice('SG','nonCampaignSelling','110');
  await setPrice('SG','normalLateSelling','105');
  await setPrice('SG','campaignSelling','100');
  await setPrice('MY','normalLateSelling','80');
  await click('Save Changes');
  assert.equal(submissions.length,4,doc.querySelector('.package-error-popout')?.textContent);
  assert.equal(submissions[3].pricingMode,'split_normal');
  assert.deepEqual(submissions[3].normalMonthlyRule.prices,{
   MY:{early:{originalPrice:120,sellingPrice:90},late:{originalPrice:120,sellingPrice:80}},
   SG:{early:{originalPrice:140,sellingPrice:110},late:{originalPrice:140,sellingPrice:105}},
  });
  assert.deepEqual(submissions[3].priceSchedules.filter(row=>row.priceType==='campaign').map(row=>[row.market,row.originalPrice]),
   [['MY','115'],['SG','140']]);
  await open('No Campaign');
  assert.equal(price('MY','campaignSelling').required,false);
  await setPrice('MY','campaignSelling','70');
  await click('Save Changes');
  assert.equal(submissions.length,5,doc.querySelector('.package-error-popout')?.textContent);
  assert.equal(submissions[4].campaignDisabled,true);
  assert.ok(submissions[4].priceSchedules.every(row=>row.priceType==='non_campaign'));
  staffCanEditOriginal=true;
  packages.push({...base('Two Campaign prices','2026-10-01'),priceSchedules:[
   line('non_campaign','2026-10-01','2026-12-31'),
   {...line('campaign','2026-10-11','2026-10-11'),sellingPrice:85},
   {...line('campaign','2026-12-12','2026-12-12'),sellingPrice:80},
  ]});
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store',storePlatform:'Shopee MY',key:'staff'})));
  await open('Two Campaign prices');
  assert.equal(price('MY','nonCampaignOriginal').readOnly,false);
  assert.ok(starts().every(x=>x.disabled));
  await setPrice('MY','nonCampaignOriginal','130.50');
  assert.equal([...doc.querySelectorAll('.change-note')].length,0);
  await click('Save Changes');
  assert.equal(submissions.length,6,doc.querySelector('.package-error-popout')?.textContent);
  assert.deepEqual(submissions[5].originalPriceEdits,{MY:'130.50'});
  assert.deepEqual(submissions[5].priceSchedules.filter(row=>row.priceType==='campaign').map(row=>[
   row.effectiveFrom,row.effectiveTo,row.originalPrice,row.sellingPrice,
  ]),[['2026-10-11','2026-10-11','130.50','85'],['2026-12-12','2026-12-12','130.50','80']]);
  staffCanEditOriginal=false;
  // All Stores uses each row's owning store, even though all price cards are MY.
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'all',storeName:'All Stores'})));
  await click('List View');
  await act(async()=>doc.querySelector('button[aria-label="View details for Expired"]').click());
  assert.ok(doc.querySelector('button[aria-label="View history for Expired"]'));
  assert.ok(!doc.querySelector('button[aria-label="Edit package Expired"]'));
  for(const [name,locked] of [['TH boundary',false],['MY boundary',true]]){
   await act(async()=>doc.querySelector(`button[aria-label="View details for ${name}"]`).click());
   const b=doc.querySelector(`[aria-label="Edit package ${name}"]`);assert.ok(b);await act(async()=>b.click());assert.ok(starts().every(x=>x.disabled===locked),name);await click('Cancel');
  }
 }finally{await act(async()=>root.unmount());dom.window.close();globalThis.Date=RealDate;for(const [k,v]of Object.entries(prior)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}
});
