const monthFormatter = new Intl.DateTimeFormat("en-MY", {month: "short", year: "numeric", timeZone: "UTC"});
const moneyFormatter = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol"});

export const dateForVoucherMonth = (month: string) => new Date(month + "-01T00:00:00Z");
export const formatVoucherMonth = (month: string) => monthFormatter.format(dateForVoucherMonth(month));
export const formatVoucherMoney = (cents: number | null) => cents === null ? "—" : moneyFormatter.format(cents / 100).replace(/\u00a0/g, " ");
export const formatVoucherSavings = (halfCents: number | null) => formatVoucherMoney(halfCents === null ? null : Math.round(halfCents / 2));
export const formatVoucherCount = (value: number | null) => value === null ? "—" : value.toLocaleString("en-MY");
