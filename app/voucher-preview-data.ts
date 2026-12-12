export const demoMonths = ["2026-09", "2026-10", "2026-11"] as const;
export const demoStores = ["Sample Store A", "Sample Store B"] as const;
export const voucherTypes = ["Shop voucher", "Platform voucher", "Co-Fund"] as const;

type VoucherType = typeof voucherTypes[number];
type DemoStore = typeof demoStores[number];
type DemoMonth = typeof demoMonths[number];
type Voucher = { name: string; code: string; type: VoucherType; from: number; to: number };
type Order = { voucherCodes: string[]; cents: number };

function sampleReport(month: DemoMonth, store: DemoStore) {
  const suffix = month.slice(5);
  const lastDay = month === "2026-10" ? 31 : 30;
  const vouchers: Voucher[] = [
    {name: "Shop Savings", code: `SHOP${suffix}`, type: "Shop voucher", from: 1, to: lastDay},
    {name: "Platform Payday", code: `PAY${suffix}`, type: "Platform voucher", from: 25, to: lastDay},
    {name: "Co-Fund Campaign", code: `CF${suffix}`, type: "Co-Fund", from: 7, to: 15},
    {name: "Weekend Special", code: `WEEKEND${suffix}`, type: "Shop voucher", from: 14, to: 15},
  ];
  const orderCount = 6 + 3 * demoMonths.indexOf(month) + 2 * demoStores.indexOf(store);
  const orders: Order[] = Array.from({length: orderCount}, (_, index) => {
    const primary = index % 3;
    const voucherCodes = [vouchers[primary].code];
    if (primary === 1 && index % 2) voucherCodes.push(vouchers[0].code);
    return {voucherCodes, cents: 4900 + (index * 4733) % 12500};
  });
  return {month, store, vouchers, orders};
}

const reports = demoMonths.flatMap(month => demoStores
  .filter(store => month !== "2026-11" || store !== "Sample Store B")
  .map(store => sampleReport(month, store)));

export function getVoucherPreview(months: readonly string[], store: string, type: string) {
  const comparison = months.map(month => {
    const monthly = reports.filter(report => report.month === month && (store === "all" || report.store === store));
    const matched = monthly.flatMap(report => {
      const codes = new Set(report.vouchers.filter(voucher => type === "all" || voucher.type === type).map(voucher => voucher.code));
      return report.orders.filter(order => order.voucherCodes.some(code => codes.has(code)));
    });
    return {
      month, storesReported: monthly.length, storesExpected: store === "all" ? demoStores.length : 1,
      orders: matched.length, cents: matched.reduce((total, order) => total + order.cents, 0),
    };
  });
  const vouchers = reports
    .filter(report => months.includes(report.month) && (store === "all" || report.store === store))
    .flatMap(report => report.vouchers
      .filter(voucher => type === "all" || voucher.type === type)
      .map(voucher => {
        const used = report.orders.filter(order => order.voucherCodes.includes(voucher.code));
        return {...voucher, month: report.month, store: report.store, orders: used.length,
          cents: used.reduce((total, order) => total + order.cents, 0)};
      }))
    .sort((a, b) => b.month.localeCompare(a.month) || b.cents - a.cents || a.code.localeCompare(b.code));
  return {comparison, vouchers};
}
