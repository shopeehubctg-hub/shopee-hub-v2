export type VoucherStore = {id: string; name: string};
export type VoucherObservation = {
  store_id: string;
  cohort_month: string;
  voucher_code: string;
  voucher_name: string;
  face_value: string | null;
  fixed_amount_cents: number | null;
  issued: number | null;
  used: number | null;
  observed_at: string;
  claim_starts_at: string | null;
  claim_ends_at: string | null;
  use_starts_at: string | null;
  use_ends_at: string | null;
};
export type VoucherCoverage = Pick<VoucherObservation, "store_id" | "cohort_month" | "observed_at"> & {
  coverage: "complete" | "partial" | "unavailable" | "pending";
};

export const voucherTypes = ["fixed", "percentage", "unknown"] as const;
export type VoucherType = typeof voucherTypes[number];
const voucherType = (row: VoucherObservation): VoucherType =>
  row.fixed_amount_cents !== null ? "fixed" : row.face_value?.includes("%") ? "percentage" : "unknown";

function latestBy<T extends {observed_at: string}>(rows: T[], key: (row: T) => string) {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    const previous = latest.get(id);
    if (!previous || row.observed_at > previous.observed_at) latest.set(id,row);
  }
  return [...latest.values()];
}

const storeMonth = (row: {store_id: string; cohort_month: string}) => JSON.stringify([row.store_id,row.cohort_month]);
export function knownTotal(amounts: (number | null)[]) {
  return amounts.length > 0 && amounts.every(amount => amount === null)
    ? null : amounts.reduce<number>((total,amount) => total + (amount ?? 0),0);
}

export function buildVoucherReport(stores: VoucherStore[], observations: VoucherObservation[], coverage: VoucherCoverage[],
  period: string, type: "all" | VoucherType, now = Date.now()) {
  const names = new Map(stores.map(store => [store.id, store.name]));
  const latest = latestBy(observations.filter(row => names.has(row.store_id)), row => JSON.stringify([storeMonth(row),row.voucher_code]));
  const verification = latestBy(coverage.filter(row => names.has(row.store_id)), storeMonth);
  const months = [...new Set([...latest,...verification].map(row => row.cohort_month.slice(0,7)))].sort().reverse();
  const periods = period === "all" ? months : period === "last-three" ? months.slice(0,3) : [period];
  const eligible = latest.filter(row => type === "all" || voucherType(row) === type)
    .map(row => ({
      storeId: row.store_id, store: names.get(row.store_id)!, month: row.cohort_month.slice(0,7), code: row.voucher_code,
      name: row.voucher_name, faceValue: row.face_value, type: voucherType(row), issued: row.issued, used: row.used,
      observedAt: row.observed_at,
      claimFrom: row.claim_starts_at ?? null, claimTo: row.claim_ends_at ?? null,
      useFrom: row.use_starts_at ?? null, useTo: row.use_ends_at ?? null,
      availableFrom: row.claim_starts_at ?? row.use_starts_at ?? null,
      issuedValueCents: row.issued === 0 ? 0 :
        row.issued === null || row.fixed_amount_cents === null ? null : row.issued * row.fixed_amount_cents,
      savingsHalfCents: row.used === 0 ? 0 :
        row.used === null || row.fixed_amount_cents === null ? null : row.used * row.fixed_amount_cents,
    })).sort((a,b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  const vouchers = eligible.filter(row => periods.includes(row.month));
  const upcoming = eligible.filter(row => row.availableFrom && Date.parse(row.availableFrom) > now)
    .sort((a,b) => Date.parse(a.availableFrom!) - Date.parse(b.availableFrom!));

  const comparison = periods.map(month => {
    const rows = vouchers.filter(row => row.month === month);
    const knownStores = new Set(latest.filter(row => row.cohort_month.startsWith(month)).map(row => row.store_id));
    const complete = verification.filter(row => row.cohort_month.startsWith(month) && row.coverage === "complete");
    for (const row of complete) knownStores.add(row.store_id);
    const available = rows.length > 0 || knownStores.size > 0;
    const emptyVerified = complete.length === stores.length && stores.length > 0;
    const sum = (values: (number | null)[]) => rows.length || emptyVerified ? knownTotal(values) : null;
    return {
      month, available, voucherTypes: rows.length || emptyVerified ? rows.length : null,
      storesReported: knownStores.size, storesVerified: complete.length, storesExpected: stores.length,
      issued: sum(rows.map(row => row.issued)), used: sum(rows.map(row => row.used)),
      issuedValueCents: sum(rows.map(row => row.issuedValueCents)),
      savingsHalfCents: sum(rows.map(row => row.savingsHalfCents)),
      missingIssued: rows.filter(row => row.issued === null).length,
      missingUsed: rows.filter(row => row.used === null).length,
      missingIssuedValue: rows.filter(row => row.issuedValueCents === null).length,
      missingSavings: rows.filter(row => row.savingsHalfCents === null).length,
    };
  });
  return {months, comparison, vouchers, upcoming};
}

export type VoucherReport = ReturnType<typeof buildVoucherReport> & {stores: VoucherStore[]};

function overviewMonth(latest: VoucherReport["comparison"][number]) {
  return {
    month: latest.month,
    used: latest.used,
    savingsHalfCents: latest.savingsHalfCents,
    partial: latest.storesVerified < latest.storesExpected || latest.missingUsed > 0 || latest.missingSavings > 0,
  };
}

export function voucherOverviewSummary(comparison: VoucherReport["comparison"], throughMonth: string) {
  const latest = comparison.find(row => row.available && row.month <= throughMonth);
  return latest ? overviewMonth(latest) : null;
}

export type VoucherOverviewSummary = NonNullable<ReturnType<typeof voucherOverviewSummary>>;

export function buildVoucherOverview(comparison: VoucherReport["comparison"], throughMonth: string) {
  const summary = voucherOverviewSummary(comparison, throughMonth);
  const months = comparison.filter(row => row.available && row.month <= throughMonth).slice(0, 12).reverse()
    .map(overviewMonth);
  return {summary, months};
}

export type VoucherOverview = ReturnType<typeof buildVoucherOverview>;
