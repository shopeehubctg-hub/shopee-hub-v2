export const demoMonths = ["2026-09", "2026-10", "2026-11"] as const;
export const voucherTypes = ["Shop voucher", "Platform voucher", "Co-Fund"] as const;
export const voucherPreviewPeriods = ["last-three", ...demoMonths, "2026-12"] as const;

export type VoucherStore = { id: string; name: string };
type VoucherType = typeof voucherTypes[number];
type DemoMonth = typeof demoMonths[number];
type Voucher = { name: string; code: string; type: VoucherType; from: number; to: number; amountCents: number | null };

export function coFundAmounts(amountCents: number, orders: number) {
  const usedCents = amountCents * orders;
  return {usedCents, rebateCents: usedCents / 2};
}

function sampleReport(month: DemoMonth, store: VoucherStore) {
  const suffix = month.slice(5);
  const lastDay = month === "2026-10" ? 31 : 30;
  const vouchers: Voucher[] = [
    {name: "Shop Savings", code: "SHOP" + suffix, type: "Shop voucher", amountCents: null, from: 1, to: lastDay},
    {name: "Platform Payday", code: "PAY" + suffix, type: "Platform voucher", amountCents: null, from: 25, to: lastDay},
    {name: "Co-Fund Campaign", code: "CF" + suffix, type: "Co-Fund", amountCents: 1000 + 500 * demoMonths.indexOf(month), from: 7, to: 15},
    {name: "Weekend Special", code: "WEEKEND" + suffix, type: "Shop voucher", amountCents: null, from: 14, to: 15},
  ];
  const orderCount = 6 + 3 * demoMonths.indexOf(month) + 2 * (store.id.length % 5);
  const orders = Array.from({length: orderCount}, (_, index) => {
    const primary = index % 3;
    const codes = [vouchers[primary].code];
    if (primary === 1 && index % 2) codes.push(vouchers[0].code);
    return codes;
  });
  return {month, store, vouchers, orders};
}

export function getVoucherPreview(months: readonly string[], stores: readonly VoucherStore[], type: string) {
  const reports = demoMonths.flatMap(month => stores
    .filter(store => month !== "2026-11" || store.id.length % 3 !== 2)
    .map(store => sampleReport(month, store)));
  const selected = reports.filter(report => months.includes(report.month)).map(report => {
    const vouchers = report.vouchers.filter(voucher => type === "all" || voucher.type === type);
    const codes = new Set(vouchers.map(voucher => voucher.code));
    const orders = report.orders.filter(order => order.some(code => codes.has(code))).length;
    const rows = vouchers.map(voucher => {
      const count = report.orders.filter(order => order.includes(voucher.code)).length;
      const amounts = voucher.amountCents === null ? {usedCents: null, rebateCents: null} : coFundAmounts(voucher.amountCents, count);
      return {...voucher, month: report.month, store: report.store.name, storeId: report.store.id, orders: count, ...amounts};
    });
    return {month: report.month, orders, rows};
  });
  const comparison = months.map(month => {
    const monthly = selected.filter(report => report.month === month);
    const orders = monthly.reduce((total, report) => total + report.orders, 0);
    const usedCents = monthly.flatMap(report => report.rows).reduce((total, row) => total + (row.usedCents ?? 0), 0);
    return {month, storesReported: monthly.length, storesExpected: stores.length, orders, usedCents, rebateCents: usedCents / 2};
  });
  const vouchers = selected.flatMap(report => report.rows)
    .sort((a, b) => b.month.localeCompare(a.month) || b.orders - a.orders || a.code.localeCompare(b.code));
  return {comparison, vouchers};
}

export type VoucherPreviewResponse = ReturnType<typeof getVoucherPreview> & {stores: VoucherStore[]};
