import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';

const dir=new URL('../node_modules/.package-same-price-summary-test/',import.meta.url);
await mkdir(dir,{recursive:true});
await build({entryPoints:[new URL('../app/package-control.tsx',import.meta.url).pathname],outfile:new URL('ui.mjs',dir).pathname,bundle:true,format:'esm',platform:'browser',jsx:'automatic',packages:'external',logLevel:'silent'});
const {PackageControl}=await import(new URL('ui.mjs',dir));

const amount=(sellingPrice=128.7,originalPrice=369)=>({originalPrice,sellingPrice});
const normal=(market='MY',from='2026-11-06',to=null)=>({market,priceType:'non_campaign',...amount(),promotionType:'custom',effectiveFrom:from,effectiveTo:to});
const recurring=(prices={MY:amount()})=>({schema:1,startDate:'2026-11-06',endDate:null,events:[{id:'dday',daysBefore:2,daysAfter:0,prices},{id:'mid_month',startDay:14,endDay:15,prices},{id:'payday',startDay:24,endDay:25,prices}]});
const settings=(prices={MY:{early:amount(),late:amount()}})=>({_pricingMode:'split_normal',_normalMonthlyRule:{schema:1,prices}});
const base=(name,extra={})=>({id:name,name,storeId:'test',packageSku:name,market:'MY',status:'scheduled',version:1,promotionType:'custom',...amount(),effectiveFrom:'2026-11-06',effectiveTo:null,components:[{inventorySku:'INV',name:'Product',quantity:1,kind:'product'}],platforms:[{platform:'Shopee',packageSku:name}],sheetSyncStatus:'synced',priceSchedules:[normal()],recurringCampaign:recurring(),calculatorSettings:settings(),...extra});

test('Grid and List show saved pricing periods without changing schedules or history',async(t)=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
 const prior=Object.fromEntries([...Object.keys(values),'fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const monthlyNormals=[normal('MY','2026-11-01','2026-11-30'),normal('MY','2026-12-01','2026-12-31')].map(line=>({...line,promotionType:'monthly'}));
 const cnyNormalDates=[['2027-01-01','2027-01-31'],['2027-02-01','2027-02-28']];
 const cnyCampaignDates=[['2026-12-29','2027-01-01'],['2027-01-14','2027-01-15'],['2027-01-24','2027-01-25'],
  ['2027-01-30','2027-02-02'],['2027-02-14','2027-02-15'],['2027-02-24','2027-02-25']];
 const sameMarketPrices={MY:amount(175,250),SG:amount(67,80),PH:amount(2030,2500)};
 const items=[
  base('Same Long Term',{history:[{version:1,calculatorSettings:settings(),changeNote:'Original calculation'}]}),
  base('Same Multiple Months',{priceSchedules:[...monthlyNormals,...['2026-11','2026-12'].map(month=>({...normal('MY',`${month}-08`,`${month}-10`),priceType:'campaign'}))],recurringCampaign:null}),
  base('Monthly Same Price',{status:'active',recurringCampaign:null,samePricing:true,
   calculatorSettings:{_pricingMode:'uniform'},
   priceSchedules:[monthlyNormals[0],{...monthlyNormals[0],priceType:'campaign'}],
  }),
  base('CNY Set A',{recurringCampaign:null,
   calculatorSettings:settings({MY:{early:amount(399.9,417),late:amount(387,417)}}),
   priceSchedules:[
    ...cnyNormalDates.map(([from,to])=>({...normal('MY',from,to),...amount(399.9,417),promotionType:'monthly'})),
    ...cnyCampaignDates.map(([from,to])=>({...normal('MY',from,to),...amount(399.9,417),priceType:'campaign'})),
   ],
  }),
  base('Same Prices in Three Markets',{market:'MY,SG,PH',recurringCampaign:null,samePricing:false,
   calculatorSettings:settings(Object.fromEntries(Object.entries(sameMarketPrices).map(([market,price])=>[market,{early:price,late:price}]))),
   priceSchedules:Object.entries(sameMarketPrices).flatMap(([market,price])=>[
    {...normal(market,'2026-12-01'),...price},
    {...normal(market,'2026-12-10','2026-12-12'),...price,priceType:'campaign'},
    {...normal(market,'2026-12-24','2026-12-25'),...price,priceType:'campaign'},
   ]),
  }),
  base('Early Bird clipped Campaigns',{recurringCampaign:null,
   calculatorSettings:settings({MY:{early:amount(150),late:amount(140)}}),
   priceSchedules:[
    {...normal('MY','2027-01-25','2027-02-21'),...amount(150)},
    ...[['2027-01-25','2027-01-25'],['2027-01-30','2027-02-02'],['2027-02-14','2027-02-15'],['2027-02-18','2027-02-18']].map(([from,to])=>({
     ...normal('MY',from,to),...amount(160),priceType:'campaign',
    })),
   ],
  }),
  base('Different Periods',{calculatorSettings:settings({MY:{early:amount(),late:amount(135)}}),recurringCampaign:recurring({MY:amount(120)})}),
  base('Long Term with two matching periods',{
   calculatorSettings:settings({MY:{early:amount(),late:amount(115)}}),
  }),
  base('Different Original',{recurringCampaign:recurring({MY:amount(128.7,399)})}),
  base('Different Late Original',{calculatorSettings:settings({MY:{early:amount(),late:amount(128.7,399)}})}),
  base('MY Same SG Different',{market:'MY,SG',priceSchedules:[normal(),{...normal('SG'),...amount(30,100)}],calculatorSettings:settings({MY:{early:amount(),late:amount()},SG:{early:amount(30,100),late:amount(35,100)}}),recurringCampaign:recurring({MY:amount(),SG:amount(32,100)})}),
  base('Legacy Same',{calculatorSettings:null}),
  base('Uniform with saved originals',{samePricing:true,calculatorSettings:{_pricingMode:'uniform'},recurringCampaign:null,
   priceSchedules:[normal(),{...normal(),priceType:'campaign',originalPrice:399}]}),
  base('Shared Normal range',{market:'MY,SG',recurringCampaign:null,
   calculatorSettings:settings({MY:{early:amount(180,500),late:amount(173,500)},SG:{early:amount(140,250),late:amount(133,250)}}),
   priceSchedules:[
    {...normal('MY','2026-12-01','2027-01-20'),...amount(180,500)},
    {...normal('SG','2026-12-01','2027-01-20'),...amount(140,250)},
    {...normal('MY','2026-12-01','2027-01-15'),priceType:'campaign',...amount(204,500)},
    {...normal('SG','2026-12-01','2027-01-15'),priceType:'campaign',...amount(130,250)},
   ],
  }),
  base('Shared market dates',{market:'MY,SG',recurringCampaign:null,calculatorSettings:null,priceSchedules:[
   normal('MY','2027-01-01','2027-01-31'),{...normal('SG','2027-01-01','2027-01-31'),...amount(30,100)},
   ...['2027-01-08','2027-01-14'].map(date=>({...normal('MY',date,date),priceType:'campaign',...amount(100)})),
   ...['2027-01-08','2027-01-25'].map(date=>({...normal('SG',date,date),priceType:'campaign',...amount(25,100)})),
  ]}),
  base('No Campaign',{recurringCampaign:null}),
  base('Different Later Campaign',{recurringCampaign:{...recurring(),events:recurring().events.map((event,index)=>index===2?{...event,prices:{MY:amount(120)}}:event)}}),
 ];
 const original=structuredClone(items),writes=[];
 globalThis.fetch=async(url,options={})=>{if(options.method){writes.push(url);throw Error('Display must not write');}return {ok:true,json:async()=>({source:'database',packages:items})};};
 const {createRoot}=await import('react-dom/client');const root=createRoot(dom.window.document.getElementById('root')),doc=dom.window.document;
 const click=async(text)=>{const button=[...doc.querySelectorAll('button')].find(button=>button.textContent===text);assert.ok(button,text);await act(async()=>button.click());};
 const gridMarket=(name,country='Malaysia')=>{
  const card=[...doc.querySelectorAll('.package-catalog-card')].find(card=>card.querySelector('h3')?.textContent===name);
  const section=card?.querySelector('.package-catalog-market-detail');
  assert.ok(section,`${name} · ${country}`);
  return section;
 };
 const sellingPrices=(section,market='MY')=>[...section.querySelectorAll(`.package-catalog-band-amount[data-market="${market}"] strong`)].map(node=>node.textContent);
 const expectShared=(column,period)=>{
  assert.deepEqual(sellingPrices(column),['RM 128.70']);
  assert.equal(column.querySelectorAll('.package-catalog-price-band').length,1);
  assert.match(column.textContent,/Original RM 369.00/);
  assert.match(column.textContent,period);
 };
 try{
  await act(async()=>root.render(React.createElement(PackageControl,{storeId:'test',storeName:'Test Store',storePlatform:'Shopee MY'})));
  await t.test('long-term same price shows one selling amount and the ongoing start date',()=>expectShared(gridMarket('Same Long Term'),/From 6 Nov 2026/));
  await t.test('monthly three-period cards combine matching prices and retain the full Normal date ranges',()=>{
   const section=gridMarket('Same Multiple Months');
   assert.deepEqual(sellingPrices(section),['RM 128.70']);
   assert.deepEqual([...section.querySelectorAll('.package-catalog-terms span')].map(label=>label.textContent),
    ['Same Price Every Day']);
   assert.match(section.textContent,/1–30 Nov 2026.*1–31 Dec 2026/);
  });
  await t.test('a split-price package is displayed on one row if each market has one price across all three periods',()=>{
   const section=gridMarket('Same Prices in Three Markets');
   assert.equal(section.querySelectorAll('.package-catalog-price-band').length,1);
   assert.equal(section.querySelector('.package-catalog-terms span').textContent,'Same Price Every Day');
   assert.match(section.textContent,/From 1 Dec 2026/);
   assert.deepEqual(sellingPrices(section,'MY'),['RM 175.00']);
   assert.deepEqual(sellingPrices(section,'SG'),['S$ 67.00']);
   assert.deepEqual(sellingPrices(section,'PH'),['₱ 2030.00']);
  });
  await t.test('saved same-price monthly cards label the single price and retain the full date range',()=>{
   const section=gridMarket('Monthly Same Price');
   expectShared(section,/Same Price Every Day1–30 Nov 2026/);
   assert.equal(section.querySelector('.package-catalog-campaign-months'),null);
  });
  await t.test('Campaign and Normal each show their amount and December lead-in belongs to January Double Day',()=>{
   const section=gridMarket('CNY Set A');
   assert.deepEqual(sellingPrices(section),['RM 399.90','RM 399.90','RM 387.00']);
   assert.match(section.textContent,/Original RM 417.00/);
   const months=[...section.querySelectorAll('.package-catalog-campaign-month')].map(month=>({
    label:month.querySelector('h5').textContent,
    events:[...month.querySelectorAll('dl > div')].map(event=>[event.querySelector('dt').textContent,event.querySelector('dd').textContent]),
   }));
   assert.deepEqual(months,[
    {label:'January 2027',events:[['Double Day','29 Dec 2026 – 1 Jan 2027'],['Mid Month Madness','14–15 Jan'],['Payday','24–25 Jan']]},
    {label:'February 2027',events:[['Double Day','30 Jan – 2 Feb'],['Mid Month Madness','14–15 Feb'],['Payday','24–25 Feb']]},
   ]);
  });
  await t.test('Early Bird groups only saved dates and labels the selected portion of Payday',()=>{
   const section=gridMarket('Early Bird clipped Campaigns');
   assert.deepEqual(sellingPrices(section),['RM 150.00','RM 160.00','RM 140.00']);
   const months=[...section.querySelectorAll('.package-catalog-campaign-month')].map(month=>[
    month.querySelector('h5').textContent,
    [...month.querySelectorAll('dl > div')].map(event=>[event.querySelector('dt').textContent,event.querySelector('dd').textContent]),
   ]);
   assert.deepEqual(months,[
    ['January 2027',[['Payday','25 Jan']]],
    ['February 2027',[['Double Day','30 Jan – 2 Feb'],['Mid Month Madness','14–15 Feb'],['Custom dates','18 Feb']]],
   ]);
  });
  await t.test('different periods retain all three prices',()=>{
   assert.deepEqual(sellingPrices(gridMarket('Different Periods')),['RM 128.70','RM 120.00','RM 135.00']);
   const longTerm=gridMarket('Long Term with two matching periods');
   assert.deepEqual([...longTerm.querySelectorAll('.package-catalog-terms span')].map(label=>label.textContent),
    ['Normal 1–15','Campaign','Normal 16–end']);
   assert.deepEqual(sellingPrices(longTerm),['RM 128.70','RM 128.70','RM 115.00']);
   assert.match(longTerm.textContent,/D-Day · Mid Month · Pay Day/);
  });
  await t.test('different originals remain visible and a different Campaign selling price keeps separate bands',()=>{
   for(const name of ['Different Original','Different Late Original']){
    const section=gridMarket(name);
    assert.equal(section.querySelectorAll('.package-catalog-price-band').length,1,name);
    assert.deepEqual(sellingPrices(section),['RM 128.70']);
    assert.match(section.textContent,/Original RM 369.00.*Original RM 399.00|Original RM 399.00.*Original RM 369.00/);
   }
   assert.deepEqual(sellingPrices(gridMarket('Different Later Campaign')),['RM 128.70','RM 128.70','RM 120.00','RM 128.70']);
   const normalOnly=gridMarket('No Campaign');
   expectShared(normalOnly,/From 6 Nov 2026/);
   assert.doesNotMatch(normalOnly.textContent,/Campaign|Double Day/);
  });
  await t.test('MY and SG are grouped independently',()=>{
   const shared=gridMarket('MY Same SG Different');
   assert.deepEqual(sellingPrices(shared),['RM 128.70','RM 128.70','RM 128.70']);
   assert.deepEqual(sellingPrices(shared,'SG'),['S$ 30.00','S$ 32.00','S$ 35.00']);
   assert.equal(shared.textContent.match(/From 6 Nov 2026/g).length,1);
  });
  await t.test('legacy same-price cards show one Same Price Every Day line and one start date',()=>{
   const section=gridMarket('Legacy Same');
   expectShared(section,/From 6 Nov 2026/);
   assert.match(section.textContent,/Same Price Every Day/);
   assert.equal(section.textContent.match(/From 6 Nov 2026/g).length,1);
  });
  await t.test('same daily price still has one label and amount when saved Original Prices differ',()=>{
   const section=gridMarket('Uniform with saved originals');
   assert.equal(section.textContent.match(/Same Price Every Day/g).length,1);
   assert.deepEqual(sellingPrices(section),['RM 128.70']);
   assert.match(section.textContent,/Original RM 369.00.*Original RM 399.00/);
  });
  await t.test('two markets and both Normal prices share the single common Normal range',()=>{
   const section=gridMarket('Shared Normal range');
   assert.equal(section.textContent.split('1 Dec 2026–20 Jan 2027').length,2);
   assert.deepEqual([...section.querySelectorAll('.package-catalog-campaign-month dd')].map(date=>date.textContent),['1 Dec 2026 – 15 Jan 2027']);
   assert.deepEqual(sellingPrices(section),['RM 180.00','RM 204.00','RM 173.00']);
   assert.deepEqual(sellingPrices(section,'SG'),['S$ 140.00','S$ 130.00','S$ 133.00']);
  });
  await t.test('MY and SG share only the matching ranges and keep each market-only Campaign visible',()=>{
   const section=gridMarket('Shared market dates');
   for(const date of ['1–31 Jan 2027','8 Jan','14 Jan','25 Jan'])
    assert.equal(section.textContent.split(date).length,2,date);
   const bands=[...section.querySelectorAll('.package-catalog-price-band')];
   const shared=bands.find(band=>band.textContent.includes('8 Jan'));
   assert.deepEqual(sellingPrices(shared),['RM 100.00']);
   assert.deepEqual(sellingPrices(shared,'SG'),['S$ 25.00']);
   assert.deepEqual(sellingPrices(bands.find(band=>band.textContent.includes('14 Jan')),'SG'),[]);
  });
  await click('List View');
  await t.test('List shows one daily price and matching dates in its expanded details',async()=>{
   const detailsButton=doc.querySelector('[aria-label="View details for Same Multiple Months"]');
   const row=detailsButton.closest('tr');
   assert.match(row.querySelector('.daily').textContent,/Same Price Every DayRM 128.70/);
   assert.equal(row.querySelector('.campaign,.late'),null);
   await act(async()=>detailsButton.click());
   const section=doc.querySelector('.package-sheet-detail section[aria-label="Malaysia pricing"]');
   assert.match(section.textContent,/Same Price Every Day1–30 Nov 2026 · 1–31 Dec 2026/);
   assert.deepEqual(sellingPrices(section),[]);
  });
  await t.test('rendering both views leaves all stored data unchanged and makes no writes',()=>{assert.deepEqual(items,original);assert.deepEqual(writes,[]);});
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,descriptor] of Object.entries(prior)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});
