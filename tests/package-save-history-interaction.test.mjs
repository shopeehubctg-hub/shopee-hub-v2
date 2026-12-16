import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import React, { act } from 'react';

const outputDir = new URL('../node_modules/.package-save-history-test/', import.meta.url);
await mkdir(outputDir, { recursive: true });
await build({
  entryPoints: [new URL('../app/package-control.tsx', import.meta.url).pathname],
  outfile: new URL('package-control.mjs', outputDir).pathname,
  bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic',
  packages: 'external', logLevel: 'silent',
});
const { PackageControl } = await import(pathToFileURL(new URL('package-control.mjs', outputDir).pathname));

test('Save Changes refreshes and auto-opens metadata-only history without crashing', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-05T03:00:00Z') });
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://local.test/' });
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'MouseEvent', 'fetch'];
  const previous = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent,
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const prices = [
    { market: 'MY', priceType: 'non_campaign', originalPrice: 500, sellingPrice: 450, promotionType: 'monthly', effectiveFrom: '2026-10-01', effectiveTo: '2026-10-31' },
    { market: 'MY', priceType: 'campaign', originalPrice: 500, sellingPrice: 450, promotionType: 'custom', effectiveFrom: '2026-10-01', effectiveTo: '2026-10-31' },
    { market: 'MY', priceType: 'campaign', originalPrice: 500, sellingPrice: 450, promotionType: 'custom', effectiveFrom: '2026-10-14', effectiveTo: '2026-10-15' },
  ];
  const metadata = { _packageMetadata: { name: 'Kata Combo C PWP' }, _packageHistorySummary: { schema: 1, summary: '配套资料修改' } };
  const base = {
    id: 'kata-package', storeId: 'kata-store', storeName: 'Kata Skincare Malaysia',
    packageSku: 'KATA-C', name: 'Kata Combo C PWP', market: 'MY', status: 'scheduled',
    version: 2, promotionType: 'custom', originalPrice: 50000, sellingPrice: 46000,
    effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10',
    components: [{ inventorySku: 'KATA-ITEM', name: 'Kata Item', quantity: 1, kind: 'product' }],
    platforms: [{ platform: 'Shopee', packageSku: 'KATA-C' }], priceSchedules: prices,
  };
  let saved = false;
  let posts = 0;
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: async (url, options = {}) => {
    if (options.method === 'POST') {
      posts++;
      const request = JSON.parse(options.body);
      assert.equal(request.packageId, 'kata-package');
      assert.equal(request.expectedVersion, posts === 1 ? 2 : 3);
      assert.ok(request.priceSchedules.every(line => line.sellingPrice === '450'), 'matching prices must remain unchanged across both date types');
      const expectedCampaignPeriods = [
        ['2026-10-01', '2026-10-31'],
        ['2026-10-14', '2026-10-15'],
      ];
      assert.deepEqual(request.priceSchedules.filter(line => line.priceType === 'campaign').map(line => [line.effectiveFrom, line.effectiveTo]), expectedCampaignPeriods,
        'saving a locked uniform package must retain existing Campaign periods');
      saved = true;
      return { ok: true, status: 200, json: async () => ({ packageId: 'kata-package', version: 2 + posts }) };
    }
    const item = { ...base, version: saved ? 2 + posts : 2, history: saved ? [{
      version: 3, name: base.name, market: 'MY', platforms: base.platforms,
      components: base.components, priceSchedules: prices, changeNote: 'Changes from Version 2',
      promotionType: 'custom', effectiveFrom: base.effectiveFrom, effectiveTo: base.effectiveTo,
      addedComponents: [], removedComponents: [], sheetSyncStatus: 'synced',
      createdAt: '2026-10-02T05:43:59Z', createdBy: 'editor@example.com',
      calculatorSettings: metadata,
    }] : [] };
    return { ok: true, json: async () => ({ packages: [item], source: 'database', canDelete: false }) };
  }});
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(PackageControl, { storeId: 'kata-store', storeName: 'Kata Skincare Malaysia' })));
    const click = label => {
      const button = [...dom.window.document.querySelectorAll('button')].find(node => node.textContent === label);
      assert.ok(button, `Missing button: ${label}`);
      button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    };
    await act(async () => click('Edit / Modify'));
    assert.ok(dom.window.document.querySelector('.package-modal'));
    const pricingMode = [...dom.window.document.querySelectorAll('[aria-label="Package pricing"] button')]
      .find(button => button.textContent === 'Same Price Every Day');
    assert.equal(pricingMode?.getAttribute('aria-pressed'), 'true');
    assert.equal(pricingMode.disabled, true, 'saved pricing mode is locked');
    assert.equal(dom.window.document.querySelector('.scenario-editor.campaign'), null, 'same pricing hides the Campaign card');
    const campaignNote = dom.window.document.querySelector('.same-pricing-note');
    assert.match(campaignNote.textContent, /Previously saved Campaign dates are preserved/);
    assert.doesNotMatch(campaignNote.textContent, /Uncheck|switch pricing mode/);
    await act(async () => click('Save Changes'));
    assert.equal(posts, 1);
    assert.equal(dom.window.document.querySelector('.package-modal'), null);
    assert.ok(dom.window.document.querySelector('.version-history'), 'history should auto-open');
    assert.match(dom.window.document.body.textContent, /Changes saved · Version 3/);
    assert.match(dom.window.document.body.textContent, /Kata Combo C PWP/);
    assert.equal(dom.window.document.querySelector('.calculator-history'), null);
    await act(async () => click('Edit / Modify'));
    assert.equal(dom.window.document.querySelector('.scenario-editor.campaign'), null);
    await act(async () => click('Save Changes'));
    assert.equal(posts, 2, 'reopening and saving the package retains its Campaign dates');
    assert.match(dom.window.document.body.textContent, /Changes saved · Version 4/);
  } finally {
    await act(async () => root.unmount());
    for (const key of keys) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
});

test('View History opens a legacy metadata-only package without editing it', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://local.test/' });
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'MouseEvent', 'fetch'];
  const previous = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent,
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const history = {
    version: 2, name: 'Kata Combo C PWP', market: 'MY',
    platforms: [{ platform: 'Shopee', packageSku: 'KATA-C' }],
    components: [{ inventorySku: 'KATA-ITEM', name: 'Kata Item', quantity: 1, kind: 'product' }],
    priceSchedules: [{ market: 'MY', priceType: 'campaign', originalPrice: 500, sellingPrice: 460,
      promotionType: 'custom', effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10' }],
    changeNote: 'Existing edit', promotionType: 'custom', effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10',
    addedComponents: [], removedComponents: [], sheetSyncStatus: 'synced',
    createdAt: '2026-10-02T05:43:59Z', createdBy: 'editor@example.com',
    calculatorSettings: { _packageMetadata: { name: 'Kata Combo C PWP' },
      _packageHistorySummary: { schema: 1, summary: '配套资料修改' } },
  };
  let posts = 0;
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: async (_url, options = {}) => {
    if (options.method === 'POST') posts++;
    return { ok: true, json: async () => ({ packages: [{
      id: 'kata-package', storeId: 'kata-store', storeName: 'Kata Skincare Malaysia',
      packageSku: 'KATA-C', name: 'Kata Combo C PWP', market: 'MY', status: 'scheduled', version: 2,
      promotionType: 'custom', originalPrice: 50000, sellingPrice: 46000,
      effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10',
      components: history.components, platforms: history.platforms, priceSchedules: history.priceSchedules,
      history: [history],
    }], source: 'database', canDelete: false }) };
  }});
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(PackageControl, { storeId: 'kata-store', storeName: 'Kata Skincare Malaysia' })));
    assert.equal(dom.window.document.querySelector('.version-history'), null);
    const button = dom.window.document.querySelector('button[aria-label="View history for Kata Combo C PWP"]');
    assert.ok(button, 'existing package should offer View History');
    await act(async () => button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
    assert.ok(dom.window.document.querySelector('.version-history'), 'history should open');
    assert.match(dom.window.document.querySelector('.version-history').textContent, /Existing edit/);
    assert.equal(dom.window.document.querySelector('.calculator-history'), null);
    assert.equal(posts, 0, 'viewing history must not save or modify the package');
  } finally {
    await act(async () => root.unmount());
    for (const key of keys) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
});

async function verifySavedNormalFragments(t, promotionType, hasAdditionalMarketMonth = false) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-05T03:00:00Z') });
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://local.test/' });
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'MouseEvent', 'fetch'];
  const previous = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, MouseEvent: dom.window.MouseEvent,
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const priceSchedules = [
    { market: 'MY', priceType: 'non_campaign', originalPrice: 500, sellingPrice: 450, promotionType, effectiveFrom: '2026-10-01', effectiveTo: '2026-10-18' },
    { market: 'MY', priceType: 'non_campaign', originalPrice: 500, sellingPrice: 430, promotionType, effectiveFrom: '2026-10-21', effectiveTo: '2026-10-28' },
    { market: 'MY', priceType: 'campaign', originalPrice: 500, sellingPrice: 460, promotionType: 'custom', effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10' },
    { market: 'MY', priceType: 'campaign', originalPrice: 500, sellingPrice: 440, promotionType: 'custom', effectiveFrom: '2026-10-24', effectiveTo: '2026-10-25' },
    { market: 'SG', priceType: 'non_campaign', originalPrice: 300, sellingPrice: 270, promotionType, effectiveFrom: '2026-10-01', effectiveTo: '2026-10-18' },
    { market: 'SG', priceType: 'non_campaign', originalPrice: 300, sellingPrice: 250, promotionType, effectiveFrom: '2026-10-21', effectiveTo: '2026-10-28' },
    { market: 'SG', priceType: 'campaign', originalPrice: 300, sellingPrice: 240, promotionType: 'custom', effectiveFrom: '2026-10-24', effectiveTo: '2026-10-25' },
    { market: 'SG', priceType: 'campaign', originalPrice: 300, sellingPrice: 260, promotionType: 'custom', effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10' },
  ];
  if(hasAdditionalMarketMonth)priceSchedules.push({
    market: 'SG', priceType: 'non_campaign', originalPrice: 300, sellingPrice: 245,
    promotionType: 'monthly', effectiveFrom: '2026-11-01', effectiveTo: '2026-11-30',
  });
  let savedRequest;
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: async (_url, options = {}) => {
    if (options.method === 'POST') {
      savedRequest = JSON.parse(options.body);
      return { ok: true, json: async () => ({ packageId: 'mixed-package', version: 2 }) };
    }
    return { ok: true, json: async () => ({ packages: [{
      id: 'mixed-package', storeId: 'kata-store', storeName: 'Kata Skincare Malaysia', packageSku: 'MIXED', name: 'Mixed Campaign Prices',
      market: 'MY,SG', status: 'scheduled', version: 1, promotionType: 'custom', originalPrice: 50000, sellingPrice: 46000,
      effectiveFrom: '2026-10-08', effectiveTo: '2026-10-10', priceSchedules,
      components: [{ inventorySku: 'ITEM', name: 'Item', quantity: 1, kind: 'product' }],
      platforms: [{ platform: 'Shopee', packageSku: 'MIXED' }], history: [],
    }], source: 'database', canDelete: false }) };
  }});
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(PackageControl, { storeId: 'kata-store', storeName: 'Kata Skincare Malaysia' })));
    const click = label => {
      const button = [...dom.window.document.querySelectorAll('button')].find(node => node.textContent === label);
      assert.ok(button, `Missing button: ${label}`);
      button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    };
    await act(async () => click('Edit / Modify'));
    assert.ok(dom.window.document.querySelector('.scenario-editor.campaign'), 'different prices show Campaign editing');
    const uniformMode = [...dom.window.document.querySelectorAll('[aria-label="Package pricing"] button')]
      .find(button => button.textContent === 'Same Price Every Day');
    assert.equal(uniformMode?.getAttribute('aria-pressed'), 'false');
    assert.match(dom.window.document.querySelector('.campaign-month-editor').textContent, /October 2026/);
    assert.equal(dom.window.document.querySelector('.scenario-editor input[type="date"], .scenario-editor input[type="month"]'),null);
    if(hasAdditionalMarketMonth){
      await act(async () => click('Save Changes'));
      assert.equal(savedRequest,undefined,'an unrelated save must not drop a hidden month from Singapore');
      assert.match(dom.window.document.querySelector('.package-error-popout').textContent,/Some markets already sell in Nov 2026/);
      return;
    }
    if (promotionType === 'monthly') {
      await act(async () => dom.window.document.querySelector('.selling-month-picker button[aria-label="November 2026"]').click());
      const november = [...dom.window.document.querySelectorAll('.campaign-month-card')].find(card => card.textContent.includes('November 2026'));
      assert.ok(november?.closest('.package-selling-schedule'),'Campaign dates live alongside the selling month selector');
      const choices=[...november.querySelectorAll('input[type="checkbox"]')];
      assert.ok(choices.every(input=>input.checked),'one month selection makes each eligible event available');
      for(const input of choices.filter(input=>input.getAttribute('aria-label')!=='Pay Day'))await act(async()=>input.click());
    }
    await act(async () => click('Save Changes'));
    assert.deepEqual(savedRequest.priceSchedules.filter(line => line.market === 'MY' && line.priceType === 'non_campaign').map(line => [line.effectiveFrom, line.effectiveTo, line.sellingPrice]), [['2026-10-01','2026-10-18','450'],['2026-10-21','2026-10-28','430'],...(promotionType === 'monthly' ? [['2026-11-01','2026-11-30','450']] : [])]);
    assert.deepEqual(savedRequest.priceSchedules.filter(line => line.market === 'MY' && line.priceType === 'campaign').map(line => [line.effectiveFrom, line.effectiveTo, line.sellingPrice]), [
      ['2026-10-08', '2026-10-10', '460'],
      ['2026-10-24', '2026-10-25', '440'],
      ...(promotionType === 'monthly' ? [['2026-11-24', '2026-11-25', '460']] : []),
    ]);
    assert.deepEqual(savedRequest.priceSchedules.filter(line => line.market === 'SG' && line.priceType === 'campaign').map(line => [line.effectiveFrom, line.effectiveTo, line.sellingPrice]), [
      ['2026-10-08', '2026-10-10', '260'],
      ['2026-10-24', '2026-10-25', '240'],
      ...(promotionType === 'monthly' ? [['2026-11-24', '2026-11-25', '240']] : []),
    ], 'a different SG row order must not swap the existing prices between dates');
  } finally {
    await act(async () => root.unmount());
    for (const key of keys) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    dom.window.close();
  }
}
test('adding a Campaign month preserves saved Normal fragments and per-market prices', t => verifySavedNormalFragments(t,'monthly'));
test('saving finite custom dates retains separate Normal ranges and their prices', t => verifySavedNormalFragments(t,'custom'));
test('saving cannot silently drop a month stored only in another market', t => verifySavedNormalFragments(t,'monthly',true));

test('a saved same-price package clips January D-Day when December is removed',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T04:00:00Z')});
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,
    Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
  const previous=Object.fromEntries([...Object.keys(values),'fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  const price=(priceType,promotionType,effectiveFrom,effectiveTo)=>({market:'MY',priceType,promotionType,effectiveFrom,effectiveTo,originalPrice:100,sellingPrice:80});
  const schedules=[price('non_campaign','monthly','2026-12-20','2026-12-31'),
    price('non_campaign','monthly','2027-01-01','2027-01-31'),price('campaign','custom','2026-12-29','2027-01-01')];
  const item={id:'uniform',storeId:'store',market:'MY',packageSku:'UNIFORM',name:'Uniform',status:'scheduled',version:1,
    promotionType:'monthly',samePricing:true,originalPrice:10000,sellingPrice:8000,effectiveFrom:'2026-12-20',
    effectiveTo:'2027-01-31',priceSchedules:schedules,history:[],platforms:[{platform:'Shopee',packageSku:'UNIFORM'}],
    components:[{inventorySku:'ITEM',name:'Item',quantity:1,kind:'product'}]};
  let result;
  globalThis.fetch=async (_url,options={})=>options.method==='POST'?(result=JSON.parse(options.body),
    {ok:true,json:async()=>({packageId:'uniform',version:2})}):
    {ok:true,json:async()=>({packages:[item],source:'database',canDelete:false})};
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  try{
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store'})));
    const edit=[...document.querySelectorAll('button')].find(button=>button.textContent==='Edit / Modify');
    await act(async()=>edit.click());
    const december=document.querySelector('.selling-month-picker button[aria-label="December 2026"]');
    await act(async()=>december.click());
    const save=[...document.querySelectorAll('button')].find(button=>button.textContent==='Save Changes');
    await act(async()=>save.click());
    assert.ok(result,document.querySelector('.package-error-popout')?.textContent);
    assert.deepEqual(result.priceSchedules.map(line=>[line.priceType,line.effectiveFrom,line.effectiveTo]),[
      ['non_campaign','2027-01-01','2027-01-31'],['campaign','2027-01-01','2027-01-01'],
    ]);
  }finally{
    await act(async()=>root.unmount());
    for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    dom.window.close();
  }
});
