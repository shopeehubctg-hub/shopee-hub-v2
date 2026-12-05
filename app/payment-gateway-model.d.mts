export type PaymentCount = { label: string; orders: number };
export type PaymentReport = {
  month: string;
  totalOrders: number;
  spayLaterOrders: number;
  methods: PaymentCount[];
  installments: PaymentCount[];
  verifiedZero?: true;
};
export const PAYMENT_GATEWAY_MODULE: "payment_gateway";
export const SPAYLATER: "SPayLater";
export const PAYMENT_METHOD_ORDER: string[];
export function validReportMonth(month: unknown): month is string;
export function previousMalaysiaMonth(now?: Date): string;
export function reportPeriod(month: string): { from: string; to: string };
export function normalizePaymentReport(input: unknown): PaymentReport;
export function reportShare(orders: number, total: number): number;
export function isShopeePaymentPlatform(platform: unknown): boolean;
