import test from 'node:test';
import assert from 'node:assert/strict';
import {vouchersFromSnapshot} from '../app/cofund-snapshot.js';
import {maximumCoFundVoucher} from '../app/price-calculator-model.js';
test('confirmed sold out cannot beat available fallback; empty is not missing',()=>{
  const item=(name,amount,availability)=>({name,amount,availability,currency:'MYR',startAt:'2026-12-14T00:00:00+08:00',endAt:'2026-12-15T23:59:00+08:00',evidence:'Synthetic test'});
  const snapshot=vouchers=>({tenantId:'test',storeId:'test',observedAt:'2026-12-14T00:00:00+08:00',vouchers});
  const data=vouchersFromSnapshot(snapshot([item('high','90.00','exhausted'),item('low','60.00','available')]));
  assert.equal(maximumCoFundVoucher(data,'2026-12-14T09:00:00+08:00').discountAmount,60);
  assert.deepEqual(vouchersFromSnapshot(snapshot([])),[]);
  assert.equal(vouchersFromSnapshot(null),null);
  assert.throws(()=>vouchersFromSnapshot(snapshot([item('unknown','90.00','unknown')])),/Incomplete/);
});
