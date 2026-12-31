import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React, { act } from 'react';

const outputDir = new URL('../node_modules/.long-term-package-test/', import.meta.url);
await mkdir(outputDir, { recursive: true });
await build({ entryPoints:[new URL('../app/package-control.tsx', import.meta.url).pathname], outfile:new URL('package-control.mjs', outputDir).pathname, bundle:true, format:'esm', platform:'browser', jsx:'automatic', packages:'external', logLevel:'silent' });
const { PackageControl } = await import(pathToFileURL(new URL('package-control.mjs', outputDir).pathname));

test('an existing package can become long-term and then receive an end date', async () => {
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const keys=['window','document','navigator','HTMLElement','Event','MouseEvent','fetch'];
  const old=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent})) Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  let version=1;
  let prices=[
    {market:'MY',priceType:'non_campaign',originalPrice:100,sellingPrice:90,promotionType:'custom',effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31'},
    {market:'MY',priceType:'campaign',originalPrice:100,sellingPrice:90,promotionType:'custom',effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31'},
  ];
  const submitted=[];
  globalThis.fetch=async (_url,options={})=>{
    if(options.method==='POST'){
      const body=JSON.parse(options.body);
      submitted.push(body);
      prices=body.priceSchedules;
      version++;
      return {ok:true,json:async()=>({ok:true,packageId:'pkg-1',version,status:'active'})};
    }
    return {ok:true,json:async()=>({source:'database',canCreate:true,canDelete:false,packages:[{
      id:'pkg-1',storeId:'store-1',storeName:'Test Store',packageSku:'TEST-SKU',name:'Test Package',market:'MY',status:'review',version,
      promotionType:'custom',originalPrice:10000,sellingPrice:9000,effectiveFrom:'2026-10-01',effectiveTo:prices.find(p=>p.priceType==='non_campaign').effectiveTo,samePricing:submitted.at(-1)?.samePricing??true,
      components:[{inventorySku:'ITEM-1',name:'Item',quantity:1,kind:'product'}],platforms:[{platform:'Shopee',packageSku:'TEST-SKU'}],priceSchedules:prices,recurringCampaign:submitted.at(-1)?.recurringCampaign??null,history:[],
    }]})};
  };
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(dom.window.document.getElementById('root'));
  const click=async label=>{
    const button=[...dom.window.document.querySelectorAll('button')].find(node=>node.textContent.trim()===label);
    assert.ok(button,`Missing button: ${label}`);
    await act(async()=>button.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true})));
  };
  try{
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store-1',storeName:'Test Store'})));
    await click('Edit / Modify');
    const pricingModes=dom.window.document.querySelectorAll('[aria-label="Package pricing"]');
    assert.equal(pricingModes.length,1,'one pricing mode selector is shown above the dates');
    const longTerm=dom.window.document.querySelector('[aria-label="Selling schedule type"] button:nth-child(2)');
    assert.equal(longTerm.textContent,'Long-term');
    assert.equal(longTerm.getAttribute('aria-pressed'),'false');
    await click('Long-term');
    assert.match(dom.window.document.querySelector('.package-modal').textContent,/Until ended/);
    await click('Save Changes');
    assert.equal(submitted.length,1);
    assert.equal(submitted[0].longTerm,true);
    assert.equal(submitted[0].priceSchedules.find(line=>line.priceType==='non_campaign').effectiveTo,null);
    await click('Edit / Modify');
    const openEnded=dom.window.document.querySelector('[aria-label="Selling schedule type"] button:nth-child(2)');
    assert.equal(openEnded.getAttribute('aria-pressed'),'true');
    await click('Set End Date');
    const end=dom.window.document.querySelector('.normal-schedule-dates input[aria-label="End Date"]');
    assert.ok(end);
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(end,'2026-11-15');
      end.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
      end.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    });
    await click('Save Changes');
    assert.equal(submitted.length,2);
    assert.equal(submitted[1].longTerm,false);
    assert.equal(submitted[1].priceSchedules.find(line=>line.priceType==='non_campaign').effectiveTo,'2026-11-15');
    await click('Edit / Modify');
    await click('Long-term');
    await click('Normal Day Price & Campaign Day Price');
    const late=dom.window.document.querySelector('[data-price-field="normalLateSelling"]');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(late,'90');
      late.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    });
    await click('Repeat Campaigns Monthly');
    await click('Use fixed Campaign dates');
    assert.equal(dom.window.document.querySelector('.recurring-campaign-editor'),null);
    await click('Repeat Campaigns Monthly');
    assert.ok(dom.window.document.querySelector('.package-selling-schedule .recurring-campaign-editor'));
    assert.equal(dom.window.document.querySelector('.package-price-editor input[type="date"]'),null);
    assert.deepEqual([...dom.window.document.querySelectorAll('.recurring-event-options b')].map(node=>node.textContent),['D-Day','Mid Month','Pay Day']);
    assert.equal(dom.window.document.querySelector('.recurring-window-fields'),null);
    assert.equal(dom.window.document.querySelector('.recurring-event-options small'),null);
    assert.equal(dom.window.document.querySelectorAll('[data-price-field="campaignSelling"]').length,1,'one Campaign price for MY');
    assert.equal(dom.window.document.querySelector('.campaign .recurring-end-date-control input'),null);
    await click('Save Changes');
    assert.ok(submitted[2],dom.window.document.querySelector('.package-error-popout')?.textContent);
    assert.equal(submitted[2].longTerm,true);
    assert.equal(submitted[2].campaignLongTerm,true);
    assert.equal(submitted[2].samePricing,false);
    assert.equal(submitted[2].priceSchedules.find(line=>line.priceType==='campaign').effectiveTo,null);
    assert.deepEqual(submitted[2].recurringCampaign.events.map(event=>event.id),['dday','mid_month','payday']);
    assert.deepEqual(submitted[2].recurringCampaign.events.map(event=>event.prices.MY.sellingPrice),[90,90,90]);
    await click('Edit / Modify');
    assert.match(dom.window.document.querySelector('.package-selling-schedule').textContent,/Monthly Campaigns/);
    const sharedCampaignPrice=dom.window.document.querySelector('[data-price-field="campaignSelling"]');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(sharedCampaignPrice,'88');
      sharedCampaignPrice.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
      sharedCampaignPrice.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    });
    await click('Set Campaign End Date');
    const campaignEnd=dom.window.document.querySelector('.package-selling-schedule input[aria-label="Campaign end date"]');
    assert.ok(campaignEnd);
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(campaignEnd,'2026-12-15');
      campaignEnd.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
      campaignEnd.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    });
    await click('Save Changes');
    assert.equal(submitted[3].campaignLongTerm,true);
    assert.equal(submitted[3].recurringCampaign.endDate,'2026-12-15');
    assert.deepEqual(submitted[3].recurringCampaign.events.map(event=>event.prices.MY.sellingPrice),[88,88,88]);
    assert.equal(submitted[3].priceSchedules.find(line=>line.priceType==='campaign').effectiveTo,'2026-12-15');
  } finally {
    await act(async()=>root.unmount());
    for(const key of keys) old[key]?Object.defineProperty(globalThis,key,old[key]):delete globalThis[key];
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
});

test('package card separates MY and SG and merges repeated campaign prices', async () => {
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const keys=['window','document','navigator','HTMLElement','Event','MouseEvent','fetch'];
  const old=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent})) Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const line=(market,priceType,sellingPrice,effectiveFrom,effectiveTo)=>({market,priceType,originalPrice:market==='MY'?2494:500,sellingPrice,promotionType:'custom',effectiveFrom,effectiveTo});
  const priceSchedules=[
    line('MY','non_campaign',1005.76,'2026-10-01','2026-10-31'),
    line('MY','campaign',1122.5,'2026-10-08','2026-10-10'),
    line('MY','campaign',1122.5,'2026-10-14','2026-10-15'),
    line('MY','campaign',1122.5,'2026-10-24','2026-10-25'),
    line('MY','campaign',1122.5,'2026-11-09','2026-11-11'),
    line('SG','non_campaign',327,'2026-10-01','2026-10-31'),
    line('SG','campaign',327,'2026-10-08','2026-10-10'),
    line('SG','campaign',327,'2026-10-14','2026-10-15'),
    line('SG','campaign',327,'2026-10-24','2026-10-25'),
    line('SG','campaign',327,'2026-11-09','2026-11-11'),
  ];
  globalThis.fetch=async()=>({ok:true,json:async()=>({source:'database',canCreate:true,canDelete:false,packages:[{
    id:'pkg-my-sg',storeId:'store-1',name:'Oct Promo B',market:'SG,MY',status:'active',version:3,
    promotionType:'custom',originalPrice:249400,sellingPrice:112250,effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31',
    components:[],platforms:[],priceSchedules,history:[],
  }]})});
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(dom.window.document.getElementById('root'));
  try {
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store-1',storeName:'Test Store'})));
    const gridView=[...dom.window.document.querySelectorAll('button')].find(node=>node.textContent==='Grid View');
    await act(async()=>gridView.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true})));
    const pricing=dom.window.document.querySelector('.package-catalog-market-detail');
    assert.deepEqual([...pricing.querySelectorAll('h4')].map(node=>node.textContent),['Malaysia','Singapore']);
    const amounts=market=>[...pricing.querySelectorAll(`.package-catalog-band-amount[data-market="${market}"] strong`)]
      .map(node=>node.textContent);
    assert.deepEqual(amounts('MY'),['RM 1005.76','RM 1122.50']);
    assert.deepEqual(amounts('SG'),['S$ 327.00','S$ 327.00'],'both dated rows retain the Singapore price alongside the different Malaysia prices');
    const campaign=[...pricing.querySelectorAll('.package-catalog-price-band')].find(band=>band.querySelector('[data-market="MY"] strong')?.textContent==='RM 1122.50');
    assert.deepEqual([...campaign.querySelectorAll('.package-catalog-campaign-month h5')].map(node=>node.textContent),['October 2026','November 2026']);
    assert.deepEqual([...campaign.querySelectorAll('.package-catalog-campaign-month dd')].map(node=>node.textContent),['8–10 Oct','14–15 Oct','24–25 Oct','9–11 Nov']);
    assert.match(pricing.querySelector('.package-pricing-summary-head [data-market="MY"]').textContent,/Original RM 2494\.00/);
    assert.match(pricing.querySelector('.package-pricing-summary-head [data-market="SG"]').textContent,/Original S\$ 500\.00/);
  } finally {
    await act(async()=>root.unmount());
    for(const key of keys) old[key]?Object.defineProperty(globalThis,key,old[key]):delete globalThis[key];
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
});

test('editing a draft saves selected Normal months and Campaign events as separate periods', async t => {
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T04:00:00Z')});
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const keys=['window','document','navigator','HTMLElement','Event','MouseEvent','fetch'];
  const old=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent})) Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  let saved;
  globalThis.fetch=async (_url,options={})=>options.method==='POST'?(saved=JSON.parse(options.body),{ok:true,json:async()=>({packageId:'new-1',version:1,status:'active'})}):{ok:true,json:async()=>({source:'database',packages:[{id:'draft',storeId:'store-1',name:'Calendar draft',packageSku:'DRAFT',market:'MY',status:'draft',version:1,promotionType:'monthly',effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31',originalPrice:12000,sellingPrice:10000,priceSchedules:[{market:'MY',priceType:'non_campaign',originalPrice:120,sellingPrice:100,promotionType:'monthly',effectiveFrom:'2026-10-01',effectiveTo:'2026-10-31'},{market:'MY',priceType:'campaign',originalPrice:120,sellingPrice:90,promotionType:'custom',effectiveFrom:'2026-10-14',effectiveTo:'2026-10-15'}],components:[{inventorySku:'',name:'',quantity:1,kind:'product'}]}],products:[]})};
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(dom.window.document.getElementById('root'));
  const setValue=async(input,value)=>{
    assert.ok(input,'expected input');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
      input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    });
  };
  const click=async node=>{assert.ok(node,'expected button or checkbox');await act(async()=>node.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true})));};
  try{
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store-1',storeName:'Test Store'})));
    await click([...dom.window.document.querySelectorAll('button')].find(node=>node.textContent==='Edit Draft'));
    await setValue(dom.window.document.querySelector('input[placeholder="Customer-Facing Package Name"]'),'Multi-month test');
    await setValue(dom.window.document.querySelector('.listing-skus input'),'MULTI-MONTH-SKU');
    for(const [key,value] of Object.entries({nonCampaignOriginal:'120',nonCampaignSelling:'100',campaignSelling:'90'}))
      await setValue(dom.window.document.querySelector(`[data-price-field="${key}"]`),value);
    await click(dom.window.document.querySelector('.selling-month-picker summary'));
    for(const month of ['November 2026','December 2026'])await click(dom.window.document.querySelector(`.selling-month-picker button[aria-label="${month}"]`));
    await click(dom.window.document.querySelector('.selling-calendar-year button[aria-label="Next year"]'));
    await click(dom.window.document.querySelector('.selling-month-picker button[aria-label="January 2027"]'));
    const january=dom.window.document.querySelector('.campaign-month-card[aria-label="January 2027"]');
    assert.match(january.textContent,/29 Dec 2026 – 1 Jan 2027/);
    await click(dom.window.document.querySelector('.selling-calendar-year button[aria-label="Previous year"]'));
    await click(dom.window.document.querySelector('.selling-month-picker button[aria-label="December 2026"]'));
    assert.match(january.querySelector('input[aria-label="D-Day"]').parentNode.textContent,/29 Dec 2026 – 1 Jan 2027 · 4 days/);
    await click(dom.window.document.querySelector('.selling-month-picker button[aria-label="December 2026"]'));
    await click(dom.window.document.querySelector('.selling-calendar-year button[aria-label="Next year"]'));
    await click(dom.window.document.querySelector('.selling-month-picker button[aria-label="January 2027"]'));
    const cards=[...dom.window.document.querySelectorAll('.package-selling-schedule .campaign-month-card')];
    assert.equal(cards.length,3);
    for(const [index,card] of cards.entries()){
      const want=index===0?['Mid Month','Pay Day']:index===1?['D-Day']:[];
      for(const checkbox of card.querySelectorAll('input[type="checkbox"]')){
        if(checkbox.checked!==want.includes(checkbox.getAttribute('aria-label')))await click(checkbox);
      }
    }
    await act(async()=>dom.window.document.querySelector('[aria-label="Search Product / Inventory SKU 1"]').focus());
    await click(dom.window.document.querySelector('.inventory-add-product'));
    await setValue(dom.window.document.querySelector('[aria-label="New Inventory SKU 1"]'),'ITEM-1');
    await setValue(dom.window.document.querySelector('[aria-label="Product Name 1"]'),'Item');
    await click([...dom.window.document.querySelectorAll('.form-actions button')].find(node=>node.textContent==='Save Draft'));
    assert.ok(saved,'package should submit');
    assert.deepEqual(saved.priceSchedules.filter(line=>line.priceType==='non_campaign').map(line=>line.effectiveFrom),['2026-10-01','2026-11-01','2026-12-16']);
    assert.deepEqual(saved.priceSchedules.filter(line=>line.priceType==='campaign').map(line=>line.effectiveFrom).sort(),['2026-10-14','2026-10-24','2026-11-08']);
  }finally{
    await act(async()=>root.unmount());
    for(const key of keys)old[key]?Object.defineProperty(globalThis,key,old[key]):delete globalThis[key];
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
});
