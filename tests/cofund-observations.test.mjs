import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileObservation, currentAmount, guardedSnapshotSql } from '../tooling/cofund-observations.mjs';

const voucher = (name, amount, availability, startAt = '2026-12-14T00:00:00+08:00') =>
  ({name,amount,availability,startAt,endAt:'2026-12-20T23:59:00+08:00',currency:'MYR',evidence:'Synthetic test observation'});
const run = (at, vouchers, extra = {}) => ({tenantId:'test',storeId:'shop',complete:true,observedAt:at,vouchers,...extra});
const first = '2026-12-14T09:00:00+08:00';
const next = '2026-12-16T09:00:00+08:00';

test('confirmed exhaustion selects active fallback and keeps sold-out history in observation', () => {
  const a = reconcileObservation(null,run(first,[voucher('high','90','available'),voucher('lower','60','available')]));
  const b = reconcileObservation(a,run(next,[voucher('high','90','exhausted'),voucher('lower','60','available')]));
  assert.equal(currentAmount(a,first),90);
  assert.equal(currentAmount(b,next),60);
  assert.equal(b.vouchers[0].availability,'exhausted');
});
test('writer defaults to rollback, locks the store and detects stale or conflicting retries',()=>{
  const sql=guardedSnapshotSql(run(first,[voucher("x' $cofund_snapshot$", '60','available')]));
  assert.match(sql,/FOR UPDATE/);
  assert.match(sql,/Store tenant mismatch/);
  assert.match(sql,/Stale observation/);
  assert.match(sql,/Conflicting replay/);
  assert.match(sql,/ROLLBACK;$/);
  assert.match(sql,/DO \$cofund_snapshot_\$/);
  assert.throws(()=>guardedSnapshotSql({complete:false}),/complete/);
});
test('verified empty and future boundary have distinct outcomes', () => {
  const s = reconcileObservation(null,run(first,[voucher('fallback','60','available'),voucher('future','90','available','2026-12-15T12:00:00+08:00')]));
  assert.equal(currentAmount(s,'2026-12-15T11:59:59+08:00'),60);
  assert.equal(currentAmount(s,'2026-12-15T12:00:00+08:00'),90);
  assert.equal(currentAmount(reconcileObservation(s,run(next,[])),next),0);
});
test('incomplete read preserves state and stale or ambiguous evidence fails closed', () => {
  const s = reconcileObservation(null,run(first,[voucher('x','60','available')]));
  assert.strictEqual(reconcileObservation(s,{complete:false}),s);
  assert.throws(()=>reconcileObservation(s,run('2026-12-13T09:00:00+08:00',[])),/Stale/);
  assert.throws(()=>reconcileObservation(s,run(next,[voucher('x','60','available'),voucher('x','60','exhausted')])),/Ambiguous/);
  assert.throws(()=>reconcileObservation(s,run(next,[voucher('x','60','unknown')])),/Incomplete/);
  assert.throws(()=>reconcileObservation(s,run('2026-12-16',[])),/timezone/);
  assert.throws(()=>reconcileObservation(s,run('2026-02-31T09:00:00+08:00',[])),/calendar/);
  assert.throws(()=>reconcileObservation(s,run(next,[voucher('x\u0000','60','available')])),/Invalid text/);
  assert.throws(()=>reconcileObservation(s,run(first,[])),/Conflicting/);
  assert.deepEqual(reconcileObservation(s,run(first,[voucher('x','60','available')])),s);
});
