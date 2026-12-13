import test from 'node:test';
import assert from 'node:assert/strict';
import {maximumCoFundVoucher,nextCoFundBoundary} from '../app/price-calculator-model.js';

test('open calculator wakes at start and immediately after inclusive end',()=>{
  const vouchers=[{discountAmount:90,campaignStartAt:'2026-12-14T12:00:00Z',campaignEndAt:'2026-12-15T15:59:00Z'}];
  const start=Date.parse(vouchers[0].campaignStartAt), end=Date.parse(vouchers[0].campaignEndAt);
  assert.equal(nextCoFundBoundary(vouchers,start-1),start);
  assert.equal(maximumCoFundVoucher(vouchers,start-1),null);
  assert.equal(maximumCoFundVoucher(vouchers,start).discountAmount,90);
  assert.equal(nextCoFundBoundary(vouchers,start),end+1);
  assert.equal(maximumCoFundVoucher(vouchers,end).discountAmount,90);
  assert.equal(maximumCoFundVoucher(vouchers,end+1),null);
  assert.equal(nextCoFundBoundary(vouchers,end+1),null);
});
