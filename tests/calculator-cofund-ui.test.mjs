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

test('Co-Fund is automatic and only verified data unlocks package actions', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://staging.test' });
  const globals = { window: dom.window, document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true };
  const prior = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const { createRoot } = await import('react-dom/client');
  const doc = dom.window.document;
  const root = createRoot(doc.getElementById('root'));
  const voucher = (amount) => ({ id: 1, discountAmount: amount, quantity: 1, currency: 'MYR',
    campaignStartAt: '2020-01-01T00:00:00Z', campaignEndAt: '2099-12-31T23:59:59Z' });
  let handoff;
  const show = (verified, vouchers) => act(async () => root.render(React.createElement(PriceCalculator, {
    storeId: 'shop-a', storeName: 'Shop A', platformVoucher: { early: 0, campaign: 0, late: 0 },
    coFundVerified: verified, coFundObservedAt: verified ? '2026-12-14T00:00:00Z' : null,
    coFundVouchers: vouchers, onCreatePackages: rows => { handoff = rows; },
  })));
  const button = (label) => [...doc.querySelectorAll('button')].find(el => el.textContent === label);
  const cofundField = () => [...doc.querySelectorAll('.fee-fields label')].find(el => el.textContent.startsWith('CoFund Voucher'));
  try {
    await show(false, [voucher(20)]);
    await act(async () => doc.querySelector('[aria-label="Select Calculator package 1"]').click());
    assert.match(cofundField().textContent, /20\.00.*Estimate only/);
    assert.doesNotMatch(doc.body.textContent, /manually verified|Verified amount \(RM\)/i);
    assert.equal(cofundField().querySelector('input'), null);
    assert.equal(button('Create Selected Packages (1)').disabled, true);
    assert.equal(button('Update Existing Package Prices (1)').disabled, true);

    await show(true, [voucher(60)]);
    assert.match(cofundField().textContent, /60\.00.*Availability checked/);
    assert.equal(button('Update Existing Package Prices (1)').disabled, false);
    await act(async () => button('Create Selected Packages (1)').click());
    assert.deepEqual(handoff.map(row => row.calculatorSettings.cofundVoucher), [60, 60, 60]);

    await show(true, []);
    assert.match(cofundField().textContent, /0\.00.*Availability checked/);
    assert.equal(button('Create Selected Packages (1)').disabled, false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of Object.entries(prior)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
