// Pure reconciliation model. No database or network writes.
export const instant = value => {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) throw new Error('Timestamp must include time and timezone');
  const [,year,month,day,hour,minute,second,,zone,sign,offHour,offMinute] = match;
  if (+offHour>14 || +offMinute>59 || (+offHour===14 && +offMinute!==0)) throw new Error('Invalid timezone');
  const result = Date.parse(value);
  if (!Number.isFinite(result)) throw new Error('Invalid observation time');
  const offset = zone === 'Z' ? 0 : (sign === '+' ? 1 : -1) * (+offHour*60 + +offMinute);
  const local = new Date(result + offset*60000).toISOString().slice(0,19);
  if (local !== `${year}-${month}-${day}T${hour}:${minute}:${second}`) throw new Error('Invalid calendar timestamp');
  return result;
};

// Incomplete reads never replace the last verified snapshot. A complete snapshot
// must enumerate both current and upcoming eligible vouchers, including sold out.
export function reconcileObservation(previous, observation) {
  if (!observation || observation.complete !== true) return previous;
  if (!observation.storeId || !observation.tenantId || !Array.isArray(observation.vouchers)) throw new Error('Invalid store observation');
  const observedAt = instant(observation.observedAt);
  if (previous && (previous.storeId !== observation.storeId || previous.tenantId !== observation.tenantId)) throw new Error('Store mismatch');
  if (previous && observedAt < instant(previous.observedAt)) throw new Error('Stale observation');
  const identities = new Set();
  const vouchers = observation.vouchers.map(voucher => {
    const name = String(voucher.name ?? '').trim();
    const code = String(voucher.code ?? '').trim();
    const evidence = String(voucher.evidence ?? '').trim();
    if ([name,code,evidence].some(value => /[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value))) throw new Error('Invalid text');
    const start = instant(voucher.startAt), end = instant(voucher.endAt);
    if (!name || end < start || !['available', 'exhausted'].includes(voucher.availability)
      || voucher.currency !== 'MYR' || !evidence) throw new Error('Incomplete voucher evidence');
    const amount=String(voucher.amount);
    if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amount)) throw new Error('Invalid amount');
    const [whole,fraction='']=amount.split('.');
    const identity = code ? JSON.stringify(['code',code]) : JSON.stringify(['period',name,start,end]);
    if (identities.has(identity)) throw new Error('Ambiguous voucher identity');
    identities.add(identity);
    return {name,code:code || null,amount:`${whole}.${fraction.padEnd(2,'0')}`,availability:voucher.availability,
      startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),currency:'MYR',evidence,identity};
  });
  const result = { tenantId:observation.tenantId, storeId:observation.storeId, observedAt:observation.observedAt, vouchers };
  if (previous && observedAt === instant(previous.observedAt) && JSON.stringify(previous) !== JSON.stringify(result)) throw new Error('Conflicting observation replay');
  return result;
}

// The privileged database connector executes this SQL. No user-editable client
// receives database write privileges. One store is locked and written atomically.
export function guardedSnapshotSql(observation, commit = false) {
  const snapshot = reconcileObservation(null, observation);
  if (!snapshot) throw new Error('A complete observation is required');
  const literal = JSON.stringify(snapshot).replaceAll("'", "''");
  let tag = '$cofund_snapshot$';
  while (literal.includes(tag)) tag = tag.slice(0,-1) + '_$';
  return `BEGIN;
DO ${tag}
DECLARE d jsonb := '${literal}'::jsonb; previous public.cofund_audit_snapshots; ts timestamptz := (d->>'observedAt')::timestamptz;
BEGIN
  IF ts > now() + interval '5 minutes' THEN RAISE EXCEPTION 'Future observation'; END IF;
  PERFORM 1 FROM public.stores WHERE id=d->>'storeId' AND tenant_id=d->>'tenantId' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Store tenant mismatch'; END IF;
  SELECT * INTO previous FROM public.cofund_audit_snapshots
    WHERE tenant_id=d->>'tenantId' AND store_id=d->>'storeId'
    ORDER BY observed_at DESC,id DESC LIMIT 1;
  IF FOUND AND previous.observed_at > ts THEN RAISE EXCEPTION 'Stale observation'; END IF;
  IF FOUND AND previous.observed_at = ts THEN
    IF previous.vouchers IS DISTINCT FROM d->'vouchers' THEN RAISE EXCEPTION 'Conflicting replay'; END IF;
    RETURN;
  END IF;
  INSERT INTO public.cofund_audit_snapshots (tenant_id,store_id,observed_at,vouchers)
    VALUES (d->>'tenantId',d->>'storeId',ts,d->'vouchers');
END ${tag};
${commit?'COMMIT':'ROLLBACK'};`;
}

export function currentAmount(snapshot, now) {
  const time = typeof now === 'number' ? now : instant(now);
  return (snapshot?.vouchers ?? []).filter(v =>
    v.availability === 'available' && instant(v.startAt) <= time && time <= instant(v.endAt)
  ).reduce((max, voucher) => Math.max(max, Number(voucher.amount)), 0);
}
