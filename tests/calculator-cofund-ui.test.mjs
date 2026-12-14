import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

const output = new URL('../node_modules/.calculator-cofund-test/', import.meta.url);
await mkdir(output, { recursive: true });
const bundle = new URL('calculator.mjs', output);
await build({
  entryPoints: ['app/price-calculator.tsx'], outfile: bundle.pathname, bundle: true,
  format: 'esm', platform: 'browser', packages: 'external', jsx: 'automatic', logLevel: 'silent',
});
const { PriceCalculator } = await import(bundle);

test('Co-Fund is automatic and unverified data allows package creation and price review', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://staging.test' });
  const globals = { window: dom.window, document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url) => {
      assert.match(url, /purpose=calculator-reprice&storeId=shop-a/);
      return Response.json({ packages: [] });
    } };
  const prior = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const { createRoot } = await import('react-dom/client');
  const doc = dom.window.document;
  const root = createRoot(doc.getElementById('root'));
  const voucher = (amount, recordedAt) => ({ id: amount, discountAmount: amount, quantity: 1, currency: 'MYR',
    campaignStartAt: '2020-01-01T00:00:00Z', campaignEndAt: '2099-12-31T23:59:59Z', recordedAt });
  const handoffs = [];
  const show = (verified, vouchers, platformVoucher = { early: 0, campaign: 0, late: 0 }) => act(async () => root.render(React.createElement(PriceCalculator, {
    storeId: 'shop-a', storeName: 'Shop A', platformVoucher,
    coFundVerified: verified, coFundObservedAt: verified ? '2026-12-14T00:00:00Z' : null,
    coFundVouchers: vouchers, onCreatePackages: rows => { handoffs.push(rows); },
  })));
  const button = (label) => [...doc.querySelectorAll('button')].find(el => el.textContent === label);
  const cofundField = () => [...doc.querySelectorAll('.fee-fields label')].find(el => el.textContent.startsWith('CoFund Voucher'));
  try {
    await show(false, [voucher(5,'2026-12-12T00:00:00Z'),voucher(20,'2026-12-10T07:30:00Z')]);
    await act(async () => doc.querySelector('[aria-label="Select Calculator package 1"]').click());
    assert.match(cofundField().textContent, /20\.00.*As of: 10 Dec 2026, 15:30 MYT/);
    assert.equal(cofundField().querySelector('time').dateTime, '2026-12-10T07:30:00.000Z');
    assert.doesNotMatch(doc.body.textContent, /manually verified|Verified amount \(RM\)|Estimated Co-Fund|requires verified availability/i);
    assert.equal(cofundField().querySelector('input'), null);
    const bulkCreate = button('Create Selected Packages (1)');
    const singleCreate = doc.querySelector('.package-result-card .create-package-link');
    assert.equal(bulkCreate.disabled, false);
    assert.equal(singleCreate.disabled, false);
    const update = button('Update Existing Package Prices (1)');
    assert.equal(update.disabled, false);
    await act(async () => update.click());
    const review = doc.querySelector('[role="dialog"]');
    assert.match(review.querySelector('h2').textContent, /Update Existing Package Prices/);
    await act(async () => review.querySelector('header button').click());
    await act(async () => singleCreate.click());
    await act(async () => bulkCreate.click());
    assert.deepEqual(handoffs.map(rows => rows.map(row => row.calculatorSettings.cofundVoucher)),
      [[20, 20, 20], [20, 20, 20]]);

    await show(false, []);
    assert.match(cofundField().textContent, /0\.00.*As of: —/);
    assert.equal(update.disabled, false);
    await act(async () => bulkCreate.click());
    assert.deepEqual(handoffs.at(-1).map(row => row.calculatorSettings.cofundVoucher), [0, 0, 0]);

    await show(false, [voucher(20,'invalid')]);
    assert.match(cofundField().textContent, /20\.00.*As of: —/);

    await show(true, [voucher(60,'2026-12-10T07:30:00Z')]);
    assert.match(cofundField().textContent, /60\.00.*As of: 14 Dec 2026, 08:00 MYT/);
    assert.equal(button('Update Existing Package Prices (1)').disabled, false);
    await act(async () => button('Create Selected Packages (1)').click());
    assert.deepEqual(handoffs.at(-1).map(row => row.calculatorSettings.cofundVoucher), [60, 60, 60]);

    await show(true, []);
    assert.match(cofundField().textContent, /0\.00.*As of: 14 Dec 2026, 08:00 MYT/);
    assert.equal(button('Create Selected Packages (1)').disabled, false);

    await show(false, [], null);
    assert.match(doc.querySelector('.period-reference-note').textContent, /Blank rates use 0% for new packages/);
    assert.equal(singleCreate.disabled, false);
    assert.equal(bulkCreate.disabled, false);
    await act(async () => singleCreate.click());
    await act(async () => bulkCreate.click());
    assert.deepEqual(handoffs.slice(-2).map(rows => rows.map(row => row.calculatorSettings.shopeeVoucherRate)),
      [[0, 0, 0], [0, 0, 0]]);

    await show(true, [], { early: 5, campaign: 8, late: null });
    assert.equal(update.disabled, true);
    assert.match(doc.body.textContent, /Enter a Shopee Voucher % for each period to update existing prices/);
    await act(async () => bulkCreate.click());
    assert.deepEqual(handoffs.at(-1).map(row => row.calculatorSettings.shopeeVoucherRate), [5, 8, 0]);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of Object.entries(prior)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
