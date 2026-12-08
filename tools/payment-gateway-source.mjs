import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import xlsx from "xlsx";
import { normalizePaymentReport, reportPeriod, SPAYLATER } from "../app/payment-gateway-model.mjs";

export function sourceUsername(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_.-]{1,80}$/.test(text)) throw new Error("Invalid or missing seller username");
  return text;
}

function sourceDate(value) {
  if (Number.isFinite(value)) {
    const date = xlsx.SSF.parse_date_code(value);
    return date && [date.y, date.m, date.d].map((part) => String(part).padStart(2, "0")).join("-");
  }
  return String(value ?? "").slice(0, 10);
}

export function readIncomeReleased(bytes, month) {
  const period = reportPeriod(month);
  const book = xlsx.read(bytes, { type: "buffer", nodim: true });
  const summary = book.Sheets.Summary, income = book.Sheets.Income;
  if (!summary || !income) throw new Error("Missing Income Released worksheets");
  const username = sourceUsername(summary.B6?.v);
  if (sourceDate(summary.B10?.v) !== period.from || sourceDate(summary.B11?.v) !== period.to)
    throw new Error("Income Released period does not match the requested month");
  const header = ["View By", "Order ID", "Payout Completed Date", "Buyer Payment Method", "Payment Details / Installment Plan"];
  const values = xlsx.utils.sheet_to_json(income, { header: 1, range: 2, defval: null, raw: true });
  const columns = header.map((title) => values[0]?.indexOf(title) ?? -1);
  if (columns.some((column) => column < 0)) throw new Error("Missing Income Released column");

  const orders = new Map();
  let hasSkuRows = false, hasSummaryRows = false;
  for (const row of values.slice(1)) {
    if (row.every(cell => cell === null || cell === "")) continue;
    const view = String(row[columns[0]] ?? "").trim().toLowerCase();
    if (view === "sku") { hasSkuRows = true; continue; }
    if (!view && columns.slice(1).every(column => String(row[column] ?? "").trim() === "")) {
      hasSummaryRows = true;
      continue;
    }
    if (view !== "order") throw new Error("Unrecognized Income Released row type");
    const [id, payout, method, plan] = columns.slice(1).map((column) => row[column]);
    const key = String(id ?? "").trim();
    const paid = sourceDate(payout);
    const label = String(method ?? "").trim();
    const installment = label === SPAYLATER ? String(plan ?? "").trim().toLowerCase() : "";
    if (!/^[A-Z0-9]{4,40}$/i.test(key) || !/^20\d{2}-\d{2}-\d{2}$/.test(paid)
        || paid < period.from || paid > period.to || !label || (label === SPAYLATER && !installment))
      throw new Error("An order has missing payment data or a payout outside the requested month");
    const prior = orders.get(key);
    if (prior && (prior.label !== label || prior.installment !== installment || prior.paid !== paid))
      throw new Error("Repeated order has conflicting payment or payout data");
    orders.set(key, { label, installment, paid });
  }
  if (hasSkuRows && !orders.size) throw new Error("Income Released contains SKU rows without order rows");
  if (hasSummaryRows && !orders.size) throw new Error("Income Released contains summary rows without order rows");
  const methods = new Map(), installments = new Map();
  for (const { label, installment } of orders.values()) {
    methods.set(label, (methods.get(label) ?? 0) + 1);
    if (installment) installments.set(installment, (installments.get(installment) ?? 0) + 1);
  }
  const rows = (map) => [...map].map(([label, orders]) => ({ label, orders }));
  // Only an actual, month-verified report with its order schema can establish zero.
  const verifiedZero = orders.size === 0;
  const report = normalizePaymentReport({ month, totalOrders: orders.size, methods: rows(methods),
    installments: rows(installments), verifiedZero });
  return { username, fingerprint: createHash("sha256").update(bytes).digest("hex"), report: { ...report, verifiedZero } };
}

export async function loadLocalReports(directory, month) {
  const files = (await readdir(directory)).filter((file) => /\.xlsx$/i.test(file)).sort();
  const results = await Promise.all(files.map(async (file) => {
    try { return { ...readIncomeReleased(await readFile(path.join(directory, file)), month), source: file }; }
    catch (error) { return { source: file, error: error.message }; }
  }));
  return selectUniqueReports(results);
}

export function selectUniqueReports(results) {
  const byUsername = new Map(), errors = results.filter((item) => item.error);
  for (const record of results.filter((item) => !item.error)) {
    const fingerprints = byUsername.get(record.username) ?? new Map();
    const prior = fingerprints.get(record.fingerprint);
    if (!prior || (prior.updatedAt ?? "") < (record.updatedAt ?? "")) fingerprints.set(record.fingerprint, record);
    byUsername.set(record.username, fingerprints);
  }
  const reports = [];
  for (const [username, records] of byUsername) {
    if (records.size === 1) reports.push([...records.values()][0]);
    else errors.push({ username, error: "Conflicting Income Released versions require review" });
  }
  return { reports, errors };
}
