export const demoMonths = ["2026-09", "2026-10", "2026-11"] as const;
export const voucherTypes = ["Shop voucher", "Platform voucher", "Co-Fund"] as const;
export const voucherPreviewPeriods = ["last-three", ...demoMonths, "2026-12"] as const;

export type VoucherStore = { id: string; name: string };
type VoucherType = typeof voucherTypes[number];
type DemoMonth = typeof demoMonths[number];
type Voucher = { name: string; code: string; type: VoucherType; from: number; to: number };
type Redemption = { voucherCode: string; rebateCents: number };

function sampleReport(month: DemoMonth, store: VoucherStore) {
  const suffix = month.slice(5);
  const lastDay = month === "2026-10" ? 31 : 30;
  const vouchers: Voucher[] = [
    {name: "Shop Savings", code: "SHOP" + suffix, type: "Shop voucher", from: 1, to: lastDay},
    {name: "Platform Payday", code: "PAY" + suffix, type: "Platform voucher", from: 25, to: lastDay},
    {name: "Co-Fund Campaign", code: "CF" + suffix, type: "Co-Fund", from: 7, to: 15},
    {name: "Weekend Special", code: "WEEKEND" + suffix, type: "Shop voucher", from: 14, to: 15},
  ];
  const orderCount = 6 + 3 * demoMonths.indexOf(month) + 2 * (store.id.length % 5);
  const orders: Redemption[][] = Array.from({length: orderCount}, (_, index) => {
    const primary = index % 3;
    const redemptions = [{voucherCode: vouchers[primary].code, rebateCents: primary === 0 ? 0 : 250 + (index % 5) * 50}];
    if (primary === 1 && index % 2) redemptions.push({voucherCode: vouchers[0].code, rebateCents: 0});
    return redemptions;
  });
  return {month, store, vouchers, orders};
}

export function getVoucherPreview(months: readonly string[], stores: readonly VoucherStore[], type: string) {
  const reports = demoMonths.flatMap(month => stores
    .filter(store => month !== "2026-11" || store.id.length % 3 !== 2)
    .map(store => sampleReport(month, store)));
  const comparison = months.map(month => {
    const monthly = reports.filter(report => report.month === month);
    let orders = 0;
    let rebateCents = 0;
    for (const report of monthly) {
      const codes = new Set(report.vouchers.filter(voucher => type === "all" || voucher.type === type).map(voucher => voucher.code));
      for (const order of report.orders) {
        const matched = order.filter(redemption => codes.has(redemption.voucherCode));
        if (matched.length) orders += 1;
        rebateCents += matched.reduce((total, redemption) => total + redemption.rebateCents, 0);
      }
    }
    return {month, storesReported: monthly.length, storesExpected: stores.length, orders, rebateCents};
  });
  const vouchers = reports
    .filter(report => months.includes(report.month))
    .flatMap(report => report.vouchers
      .filter(voucher => type === "all" || voucher.type === type)
      .map(voucher => {
        const redemptions = report.orders.flatMap(order => order.filter(redemption => redemption.voucherCode === voucher.code));
        return {...voucher, month: report.month, store: report.store.name, storeId: report.store.id, orders: redemptions.length,
          rebateCents: redemptions.reduce((total, redemption) => total + redemption.rebateCents, 0)};
      }))
    .sort((a, b) => b.month.localeCompare(a.month) || b.orders - a.orders || a.code.localeCompare(b.code));
  return {comparison, vouchers};
}

export type VoucherPreviewResponse = ReturnType<typeof getVoucherPreview> & {stores: VoucherStore[]};
