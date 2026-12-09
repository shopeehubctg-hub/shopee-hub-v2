import test from 'node:test';import assert from 'node:assert/strict';import {mkdir} from 'node:fs/promises';import {build} from 'esbuild';import {JSDOM} from 'jsdom';import React,{act} from 'react';
import {resolvedCategoryForProduct} from '../app/price-calculator-model.js';
const dir=new URL('../node_modules/.reprice-ui-tests/',import.meta.url);await mkdir(dir,{recursive:true});await build({entryPoints:['app/reprice-calculator.tsx'],outfile:new URL('calculator.mjs',dir).pathname,bundle:true,format:'esm',platform:'browser',packages:'external',jsx:'automatic',logLevel:'silent'});const {ExistingPackageCalculator}=await import(new URL('calculator.mjs',dir));
const category=resolvedCategoryForProduct('Beauty',null,'Product');
const old=(n,mode)=>({source:'Shopee Pricing Calculator',packageName:'Same Name',category,serviceScenario:mode,facebookPrice:100*n,mainProductQuantity:n,commissionRate:16.2,serviceRate:5.94,actualPayout:80,pricingGoal:n===1?'sameCustomerPrice':'facebookPayout',discountUnit:'rm',discountValue:0,transactionRate:n===2?4.86:3.78,preorderListing:false,sellerVoucher:0,sellerShipping:0,facebookShipping:10,suggestedShopeePrice:100*n,markupCustomized:false});
const targets=[1,2,3].map(n=>({id:'p'+n,storeId:'store',name:'Same Name',packageSku:'SKU'+n,status:'active',sheetSyncStatus:'synced',version:1,calculatorSettings:{scenarios:[old(n,'Non-Campaign Day'),old(n,'Campaign Day'),{...old(n,'Non-Campaign Day'),pricingPeriod:'normal_16_end'}]},priceSchedules:['non_campaign','campaign'].map(priceType=>({market:'MY',priceType,originalPrice:5000,sellingPrice:100*n,effectiveFrom:'2026-11-01',effectiveTo:null}))}));
test('independent old settings, default unchecked, stable targets, partial failure and idempotent retry',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://staging.test'});const globals={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};const prior=Object.fromEntries([...Object.keys(globals),'fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));for(const[k,v]of Object.entries(globals))Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true});
 const calls=[];let fail=true,completed;
 const loadedTargets=structuredClone(targets);
 loadedTargets.push({...loadedTargets[0],id:'ended',name:'Ended package',packageSku:'ENDED-SKU',
  platforms:[{platform:'Shopee',packageSku:'ENDED-SKU-2'}],status:'expired',ended:true});
 loadedTargets.push({...loadedTargets[0],id:'expired',name:'Expired package',packageSku:'EXPIRED-SKU',status:'expired'});
 loadedTargets[1].platforms=[{platform:'Shopee',packageSku:'SKU2'}];
 loadedTargets[1].priceSchedules.forEach(price=>Object.assign(price,{originalPrice:75,sellingPrice:60}));
 globalThis.fetch=async(url,init={})=>{if(!init.method)return{ok:true,json:async()=>({packages:loadedTargets,environment:'staging'})};const body=JSON.parse(init.body);calls.push({url,body});if(url.includes('calculator-exports'))return{ok:true,json:async()=>({rows:[{id:crypto.randomUUID()}]})};if(body.packageId==='p3'&&fail){fail=false;throw Error('Connection interrupted');}return{ok:true,status:200,json:async()=>({ok:true,saved:true,packageId:body.packageId,...(body.replacement?{replacementPackageId:'replacement'}:{})})};};
 const {createRoot}=await import('react-dom/client');const root=createRoot(document.getElementById('root'));const click=async(text)=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);await act(async()=>b.click());};
 try{await act(async()=>root.render(React.createElement(ExistingPackageCalculator,{storeId:'store',storeName:'Test Store',platformVoucher:{early:0,campaign:0,late:0,updatedAt:'2026-11-05'},targets,productProfile:{products:[{productName:'Product',productCategory:'Beauty'}]},coFundVouchers:[],onComplete:ids=>{completed=ids;}})));
 assert.equal(document.querySelectorAll('input:checked').length,0);const cards=[...document.querySelectorAll('.reprice-calculator>article')];assert.equal(cards.length,3);
 assert.equal(cards[0].querySelector('input[type=number]').value,'100');assert.equal(cards[1].querySelector('input[type=number]').value,'200');assert.equal(cards[2].querySelector('input[type=number]').value,'300');
 await act(async()=>{cards[0].querySelector('input[type=checkbox]').click();cards[2].querySelector('input[type=checkbox]').click();});await click('Review & Update (2)');
 const selects=[...document.querySelectorAll('.reprice-dialog select[aria-label]')];assert.deepEqual(selects.map(s=>s.value),['p1','p3']);assert.equal(document.querySelectorAll('.reprice-dialog select').length,2);
 for(const select of selects){
  assert.equal(select.querySelector('option[value="ended"]').disabled,true);
  assert.match(select.querySelector('option[value="ended"]').textContent,/ENDED-SKU-2.*Ended/);
  assert.equal(select.querySelector('option[value="expired"]').disabled,true);
  assert.match(select.querySelector('option[value="expired"]').textContent,/EXPIRED-SKU.*Expired/);
 }
 assert.equal(document.querySelectorAll('.reprice-dialog input[type=checkbox]').length,0);
 assert.equal(document.querySelectorAll('.reprice-dialog .reprice-compare-row').length,6);
 const select=selects[0];
 await act(async()=>{select.value='p2';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
 const replacement=document.querySelector('[aria-label="Needs a New Package"]');
 const alert=replacement.querySelector('[role="alert"]');
 assert.match(alert.textContent,/exceeds the saved Original Price of RM 75\.00/);
 assert.match(replacement.textContent,/end the old package today and create the new package/);
 assert.equal([...document.querySelectorAll('button')].find(button=>button.textContent==='End & Create New (0)').disabled,true);
 await click('Update Eligible Packages (1)');
 assert.ok(document.body.textContent.includes('Connection interrupted'));
 await click('Update Eligible Packages (1)');
 let writes=calls.filter(c=>c.url.includes('/packages/reprice'));
 assert.deepEqual(writes.map(c=>c.body.packageId),['p3','p3']);
 assert.equal(writes[0].body.requestId,writes[1].body.requestId);
 assert.equal(writes[0].body.exportId,writes[1].body.exportId);
 const sku=replacement.querySelector('[aria-label="New Listing SKU for SKU2"]');
 await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(sku,'NEW-SKU2');sku.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 const original=Number(replacement.querySelector('input[type=number]').value);
 await click('End & Create New (1)');
 writes=calls.filter(c=>c.url.includes('/packages/reprice'));
 assert.deepEqual(writes.map(c=>c.body.packageId),['p3','p3','p2']);
 assert.deepEqual(writes[2].body.replacement,{originalPrice:original,listingSkus:['NEW-SKU2']});
 assert(writes.every(write=>write.body.priceTypes.join(',')==='normal_early,campaign,normal_late'));
 await click('View Updated Packages');assert.deepEqual(completed,['p3','replacement']);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const[k,v]of Object.entries(prior)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}
});
