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
  let uploads = 0;
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: async (url, options = {}) => {
    if (url === '/api/packages/images?readiness=1') return { ok: true };
    if (url === '/api/packages/images' && options.method === 'POST') {
      uploads++;
      assert.equal(options.body.get('version'), '5');
      assert.equal(options.body.get('market'), 'MY');
      assert.equal(options.body.get('package')?.name, 'new-package.png');
      assert.equal(options.body.has('main'), false);
      return uploads === 1 ? { ok: false, json: async () => ({ error: 'Try again.' }) } : { ok: true };
    }
    if (options.method === 'POST') {
      posts++;
      const request = JSON.parse(options.body);
      assert.equal(request.packageId, 'kata-package');
      assert.equal(request.expectedVersion, 1 + posts);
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
    return { ok: true, json: async () => ({ packages: [item], source: 'database', canDelete: false, environment: 'staging' }) };
  }});
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(PackageControl, { storeId: 'kata-store', storeName: 'Kata Skincare Malaysia', staging: true })));
    const click = label => {
      const button = [...dom.window.document.querySelectorAll('button')].find(node => node.textContent === label);
      assert.ok(button, `Missing button: ${label}`);
      button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    };
    async function assertSavedPhoto(version) {
      const photo = dom.window.document.querySelector('img[alt="Current package image"]');
      assert.ok(photo, 'the edit dialog requests the saved package photo');
      assert.equal(new URL(photo.src).searchParams.get('version'), String(version));
      assert.equal(new URL(photo.src).searchParams.get('kind'), 'package');
      await act(async () => photo.dispatchEvent(new dom.window.Event('load')));
      assert.equal(photo.parentElement.hidden, false);
    }
    await act(async () => click('Edit / Modify'));
    assert.ok(dom.window.document.querySelector('.package-modal'));
    await assertSavedPhoto(2);
    const pricingMode = [...dom.window.document.querySelectorAll('[aria-label="Package pricing"] button')]
      .find(button => button.textContent === 'Same Price Every Day');
    assert.equal(pricingMode?.getAttribute('aria-pressed'), 'true');
    assert.equal(pricingMode.disabled, false, 'the pricing mode can be changed separately from the locked Original Price');
    assert.equal(dom.window.document.querySelector('[data-price-field="campaignSelling"]'), null, 'same pricing hides the Campaign card');
    assert.equal(dom.window.document.querySelectorAll('.package-price-matrix input[type="number"]').length,2,
      'one-price mode displays one Original Price and one Discounted Price');
    await act(async () => click('Save Changes'));
    assert.equal(posts, 1);
    assert.equal(uploads, 0);
    assert.equal(dom.window.document.querySelector('.package-modal'), null);
    assert.ok(dom.window.document.querySelector('.version-history'), 'history should auto-open');
    assert.match(dom.window.document.body.textContent, /Changes saved · Version 3/);
    assert.match(dom.window.document.body.textContent, /Kata Combo C PWP/);
    assert.equal(dom.window.document.querySelector('.calculator-history'), null);
    await act(async () => click('Edit / Modify'));
    await assertSavedPhoto(3);
    assert.equal(dom.window.document.querySelector('[data-price-field="campaignSelling"]'), null);
    await act(async () => click('Save Changes'));
    assert.equal(posts, 2, 'reopening and saving the package retains its Campaign dates');
    assert.match(dom.window.document.body.textContent, /Changes saved · Version 4/);
    await act(async () => click('Edit / Modify'));
    await assertSavedPhoto(4);
    const packageInput = [...dom.window.document.querySelectorAll('.package-modal input[type="file"]')]
      .find(field => field.closest('label')?.textContent === 'Package image');
    assert.ok(packageInput);
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    Object.defineProperty(packageInput, 'files', { value: [new File([image], 'new-package.png', { type: 'image/png' })] });
    await act(async () => packageInput.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    assert.ok(dom.window.document.querySelector('img[alt="Package image preview"]'));
    assert.equal(dom.window.document.querySelector('img[alt="Current package image"]'), null);
    await act(async () => click('Save Changes'));
    assert.match(dom.window.document.body.textContent, /Images were not uploaded/);
    await act(async () => click('Save Changes'));
    assert.equal(posts, 3, 'an upload retry must not save another package version');
    assert.equal(uploads, 2);
    assert.match(dom.window.document.body.textContent, /Images uploaded to Drive · Version 5/);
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
    assert.ok(dom.window.document.querySelector('[data-price-field="campaignSelling"]'), 'different prices show Campaign editing');
    const uniformMode = [...dom.window.document.querySelectorAll('[aria-label="Package pricing"] button')]
      .find(button => button.textContent === 'Same Price Every Day');
    assert.equal(uniformMode?.getAttribute('aria-pressed'), 'false');
    assert.match(dom.window.document.querySelector('.campaign-month-editor').textContent, /October 2026/);
    assert.equal(dom.window.document.querySelector('.package-price-editor input[type="date"], .package-price-editor input[type="month"]'),null);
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

test('a saved same-price package keeps all four January D-Day dates when December Normal dates are removed',async t=>{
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
      ['non_campaign','2027-01-01','2027-01-31'],['campaign','2026-12-29','2027-01-01'],
    ]);
  }finally{
    await act(async()=>root.unmount());
    for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    dom.window.close();
  }
});

test('January automatically uses four D-Day dates and a saved split package can switch to one price',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T04:00:00Z')});
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,
    Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
  const previous=Object.fromEntries([...Object.keys(values),'fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  const price=(priceType,promotionType,effectiveFrom,effectiveTo,sellingPrice)=>({market:'MY',priceType,promotionType,effectiveFrom,effectiveTo,originalPrice:999,sellingPrice});
  const normal=[price('non_campaign','monthly','2027-01-01','2027-01-31',888),price('non_campaign','monthly','2027-02-01','2027-02-28',888)];
  const oneDay=price('campaign','custom','2027-01-01','2027-01-01',666);
  const item={id:'jan-late',storeId:'store',market:'MY',packageSku:'JAN',name:'New Year',status:'scheduled',version:1,promotionType:'monthly',samePricing:false,
    calculatorSettings:{_pricingMode:'split_normal',_normalMonthlyRule:{schema:1,prices:{MY:{early:{originalPrice:999,sellingPrice:888},late:{originalPrice:999,sellingPrice:777}}}}},
    originalPrice:99900,sellingPrice:88800,effectiveFrom:'2027-01-01',effectiveTo:'2027-02-28',priceSchedules:[...normal,oneDay],
    history:[],platforms:[{platform:'Shopee',packageSku:'JAN'}],components:[{inventorySku:'ITEM',name:'Item',quantity:1,kind:'product'}]};
  const submissions=[];
  globalThis.fetch=async (_url,options={})=>options.method==='POST'?(submissions.push(JSON.parse(options.body)),
    {ok:true,json:async()=>({packageId:'jan-late',version:submissions.length+1})}):
    {ok:true,json:async()=>({packages:[item],source:'database',canDelete:false})};
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  const click=async label=>act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent===label).click());
  try{
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store'})));
    await click('Edit / Modify');
    const january=document.querySelector('[aria-label="January 2027"].selling-month-plan');
    assert.match(january.textContent,/29 Dec 2026 – 1 Jan 2027 · 4 days/);
    assert.doesNotMatch(january.textContent,/Use 4 days|Saved: 1 Jan 2027/);
    const matrix=document.querySelector('.package-price-matrix');
    assert.equal(matrix.querySelectorAll('input').length,4,'one market has four compact price fields');
    assert.deepEqual([...matrix.querySelectorAll('tbody th')].map(cell=>cell.firstChild.textContent),
      ['Original Price','Normal Day 1–15','Normal Day 16–31','Campaign Day']);
    assert.equal(matrix.querySelector('[data-price-field="nonCampaignOriginal"]').readOnly,true);
    assert.equal(matrix.querySelector('[data-price-field="normalLateSelling"]').value,'777');
    assert.match(matrix.querySelector('#package-price-late-dates').textContent,/16 Jan – 31 Jan 2027 · 16 Feb – 28 Feb 2027/);
    await click('Save Changes');
    assert.deepEqual(submissions[0].monthlyDDayLeadIns,['2027-01']);
    assert.equal(submissions[0].priceSchedules.find(line=>line.priceType==='campaign').effectiveFrom,'2026-12-29');
    await click('Edit / Modify');
    await click('Early Bird');
    await click('Same Price Every Day');
    assert.deepEqual([...document.querySelectorAll('.package-price-matrix input')].map(input=>[input.getAttribute('aria-label'),input.value,input.readOnly]),
      [['MY Original Price','999',true],['MY Discounted Price','888',false]]);
    const monthly=[...document.querySelectorAll('[aria-label="Selling schedule type"] button')].find(button=>button.textContent==='Monthly');
    await act(async()=>monthly.click());
    assert.equal(monthly.getAttribute('aria-pressed'),'true');
    await click('Save Changes');
    assert.deepEqual(submissions[1].monthlyDDayLeadIns,['2027-01']);
    assert.equal(submissions[1].pricingMode,'uniform');
    assert.equal(submissions[1].normalMonthlyRule,null);
    assert.deepEqual(submissions[1].priceSchedules.filter(line=>line.priceType==='campaign').map(line=>[line.effectiveFrom,line.effectiveTo,line.sellingPrice]),[
      ['2026-12-29','2027-01-01','888'],
    ]);
    assert.deepEqual(submissions[1].priceSchedules.filter(line=>line.priceType==='non_campaign').map(line=>[line.effectiveFrom,line.effectiveTo]),
      normal.map(line=>[line.effectiveFrom,line.effectiveTo]));
    t.mock.timers.setTime(new Date('2026-12-30T04:00:00Z').getTime());
    await click('Edit / Modify');
    assert.match(document.querySelector('[aria-label="January 2027"].selling-month-plan').textContent,/Saved: 1 Jan 2027/);
    await click('Early Bird');
    await click('Same Price Every Day');
    await click('Save Changes');
    assert.equal(submissions[2].pricingMode,'uniform');
    assert.equal(submissions[2].monthlyDDayLeadIns,undefined);
    assert.ok(submissions[2].priceSchedules.every(line=>line.promotionType==='custom'&&line.sellingPrice==='888'));
    assert.equal(submissions[2].priceSchedules.find(line=>line.priceType==='campaign').effectiveFrom,'2027-01-01');
  }finally{
    await act(async()=>root.unmount());
    for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    dom.window.close();
  }
});

test('Early Bird future Campaign checkboxes reflect the saved range and allow selective edits',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T04:00:00Z')});
  const dom=new JSDOM('<div id="root"></div>',{url:'https://local.test/'});
  const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,
    Event:dom.window.Event,MouseEvent:dom.window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true};
  const previous=Object.fromEntries([...Object.keys(values),'fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  const price=(market,priceType,effectiveFrom,effectiveTo,originalPrice,sellingPrice)=>({market,priceType,promotionType:'custom',effectiveFrom,effectiveTo,originalPrice,sellingPrice});
  const normal=['MY','SG'].map((market,i)=>price(market,'non_campaign','2026-12-01','2027-01-20',500-i*250,180-i*40));
  const campaigns=['MY','SG'].map((market,i)=>price(market,'campaign','2026-12-01','2027-01-15',500-i*250,205-i*75));
  const item={id:'early',storeId:'store',market:'MY,SG',packageSku:'EARLY',name:'Early Bird',status:'active',version:1,
    promotionType:'custom',samePricing:false,calculatorSettings:{_pricingMode:'normal_campaign'},originalPrice:50000,sellingPrice:18000,
    effectiveFrom:'2026-12-01',effectiveTo:'2027-01-20',priceSchedules:[...normal,...campaigns],history:[],
    platforms:[{platform:'Shopee',packageSku:'EARLY'}],components:[{inventorySku:'ITEM',name:'Item',quantity:1,kind:'product'}]};
  let submission;
  globalThis.fetch=async (_url,options={})=>options.method==='POST'?(submission=JSON.parse(options.body),
    {ok:true,json:async()=>({packageId:'early',version:2})}):
    {ok:true,json:async()=>({packages:[item],source:'database',canDelete:false})};
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.getElementById('root'));
  const click=async label=>act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent===label).click());
  const checkbox=(month,event)=>document.querySelector(`[aria-label="${month}"].selling-month-plan [aria-label="${event}"]`);
  try{
    await act(async()=>root.render(React.createElement(PackageControl,{storeId:'store',storeName:'Store'})));
    await click('Edit / Modify');
    const december='December 2026',january='January 2027';
    assert.equal(checkbox(december,'D-Day').checked,true);
    assert.equal(checkbox(december,'D-Day').disabled,true);
    assert.equal(checkbox(december,'Pay Day').disabled,false);
    assert.equal(checkbox(december,'Pay Day').checked,true);
    assert.equal(checkbox(january,'D-Day').checked,true);
    assert.equal(checkbox(january,'Mid Month').disabled,false);
    assert.equal(checkbox(january,'Pay Day').disabled,true);
    await act(async()=>checkbox(december,'Pay Day').click());
    assert.equal(checkbox(december,'Pay Day').checked,false);
    await act(async()=>checkbox(december,'Pay Day').click());
    assert.equal(checkbox(december,'Pay Day').checked,true);
    await act(async()=>checkbox(december,'Pay Day').click());
    await click('Save Changes');
    assert.ok(submission,document.querySelector('.package-error-popout')?.textContent);
    assert.equal(submission.expectedVersion,1);
    assert.deepEqual(submission.priceSchedules.filter(line=>line.priceType==='campaign').map(line=>[line.market,line.effectiveFrom,line.effectiveTo,Number(line.originalPrice),Number(line.sellingPrice)]),[
      ['MY','2026-12-01','2026-12-23',500,205],['MY','2026-12-26','2027-01-15',500,205],
      ['SG','2026-12-01','2026-12-23',250,130],['SG','2026-12-26','2027-01-15',250,130],
    ]);
  }finally{
    await act(async()=>root.unmount());
    for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
    dom.window.close();
  }
});
