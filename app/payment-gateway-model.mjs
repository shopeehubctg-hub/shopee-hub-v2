export const PAYMENT_GATEWAY_MODULE = "payment_gateway";
export const SPAYLATER = "SPayLater";
export const PAYMENT_METHOD_ORDER = [
  SPAYLATER, "Credit / Debit Card", "Online Banking", "ShopeePay Balance",
  "Cash on Delivery", "DuitNow QR", "Apple Pay", "Cash Payment at Physical Stores",
  "Credit Card Installment",
];

export function validReportMonth(month) {
  return typeof month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
}

export function previousMalaysiaMonth(now = new Date()) {
  const local = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

export function reportPeriod(month) {
  if (!validReportMonth(month)) throw new Error("Invalid report month");
  const end = new Date(month + "-01T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { from: month + "-01", to: end.toISOString().slice(0, 10) };
}

function countRows(rows, installment) {
  if (!Array.isArray(rows) || rows.length > 50) throw new Error("Invalid breakdown");
  const seen = new Set();
  return rows.map((row) => {
    const label = typeof row?.label === "string" ? row.label.trim() : "";
    const key = label.toLowerCase();
    if (!label || label.length > 100 || /[\p{Cc}\p{Cf}]/u.test(label) || seen.has(key)
        || (installment && !/^[1-9]\d?x$/.test(label))
        || !Number.isSafeInteger(row.orders) || row.orders < 1 || row.orders > 10_000_000) {
      throw new Error("Invalid or duplicate breakdown row");
    }
    seen.add(key);
    return { label, orders: row.orders };
  });
}

export function normalizePaymentReport(input) {
  const { month, totalOrders } = input ?? {};
  if (!validReportMonth(month) || !Number.isSafeInteger(totalOrders) || totalOrders < 0 || totalOrders > 10_000_000)
    throw new Error("Invalid month or order total");
  const methods = countRows(input.methods, false).sort((a, b) => b.orders - a.orders || a.label.localeCompare(b.label, "en"));
  const installments = countRows(input.installments, true).sort((a, b) => parseInt(a.label, 10) - parseInt(b.label, 10));
  const spayLaterOrders = methods.find((entry) => entry.label === SPAYLATER)?.orders ?? 0;
  if (methods.some((entry) => entry.label.toLowerCase() === "spaylater" && entry.label !== SPAYLATER)
      || methods.reduce((total, entry) => total + entry.orders, 0) !== totalOrders
      || installments.reduce((total, entry) => total + entry.orders, 0) !== spayLaterOrders
      || (totalOrders === 0 && input.verifiedZero !== true))
    throw new Error("Payment or instalment totals do not reconcile");
  return { month, totalOrders, methods, installments, spayLaterOrders, ...(totalOrders === 0 ? { verifiedZero: true } : {}) };
}

export const reportShare = (orders, total) => total > 0 ? orders / total : 0;
export const isShopeePaymentPlatform = (value) => value === "Shopee MY" || value === "Shopee";
