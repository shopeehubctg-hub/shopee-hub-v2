import assert from "node:assert/strict";
import test from "node:test";
import xlsx from "xlsx";
import { normalizePaymentReport, previousMalaysiaMonth, reportPeriod } from "../app/payment-gateway-model.mjs";
import { signPaymentJob, validPaymentJob } from "../app/payment-gateway-signature.mjs";
import { readStoreSheet } from "../tools/payment-gateway-google.mjs";
import { readIncomeReleased, selectUniqueReports } from "../tools/payment-gateway-source.mjs";

const month = "2026-11";
const cols = ["View By", "Order ID", "Payout Completed Date", "Buyer Payment Method", "Payment Details / Installment Plan"];
function workbook(rows, to = "2026-11-30") {
  const book = xlsx.utils.book_new();
  const summary = xlsx.utils.aoa_to_sheet([]);
  for (const [cell, value] of [["B6","TEST.my"],["B10","2026-11-01"],["B11",to]]) xlsx.utils.sheet_add_aoa(summary, [[value]], { origin: cell });
  xlsx.utils.book_append_sheet(book, summary, "Summary");
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([[], [], cols, ...rows]), "Income");
  return xlsx.write(book, { bookType: "xlsx", type: "buffer" });
}

test("Malaysia completed-month rollover and leap-year report bounds", () => {
  assert.equal(previousMalaysiaMonth(new Date("2026-12-31T16:00:00Z")), "2026-12");
  assert.deepEqual(reportPeriod("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
});

test("payout month, total, method and instalment counts use unique Order rows", () => {
  const spay = ["Order", "1234", "2026-11-01", "SPayLater", "3x"];
  const actual = readIncomeReleased(workbook([spay, ["Sku", ...spay.slice(1)], spay,
    ["Order", "1235", "2026-11-30", "Online Banking", null]]), month);
  assert.equal(actual.username, "test.my");
  assert.equal(actual.report.totalOrders, 2);
  assert.equal(actual.report.spayLaterOrders, 1);
  assert.deepEqual(actual.report.installments, [{ label: "3x", orders: 1 }]);
  assert.equal(actual.report.verifiedZero, false);
});

test("rejects wrong report period, wrong payout date and conflicting repeated order", () => {
  assert.throws(() => readIncomeReleased(workbook([], "2026-11-29"), month), /period/);
  assert.throws(() => readIncomeReleased(workbook([["Order","1234","2026-10-01","Online Banking",null]]),month), /payout/);
  assert.throws(() => readIncomeReleased(workbook([["Order","1234","2026-11-01","Online Banking",null],
    ["Order","1234","2026-11-01","Cash on Delivery",null]]),month), /conflicting/);
});

test("verified zero differs from missing report and missing instalment counts fail", () => {
  assert.throws(() => normalizePaymentReport({ month, totalOrders: 0, methods: [], installments: [] }), /reconcile/);
  const verifiedZero = normalizePaymentReport(readIncomeReleased(workbook([]), month).report);
  assert.equal(verifiedZero.verifiedZero, true);
  assert.deepEqual(normalizePaymentReport(JSON.parse(JSON.stringify(verifiedZero))), verifiedZero);
  assert.throws(() => readIncomeReleased(workbook([["Sku","1234","2026-11-01","SPayLater","3x"]]),month), /without order rows/);
  assert.throws(() => readIncomeReleased(workbook([["Order v2","1234","2026-11-01","SPayLater","3x"]]),month), /row type/);
  assert.throws(() => readIncomeReleased(workbook([["Order","1234","2026-11-01","SPayLater",null]]),month), /payment/);
});

test("deduplicates identical source bytes and quarantines conflicting versions", () => {
  const row = { username: "test.my", fingerprint: "same" };
  assert.equal(selectUniqueReports([row, { ...row, source: "copy" }]).reports.length, 1);
  const mismatch = selectUniqueReports([row, { ...row, fingerprint: "another" }]);
  assert.equal(mismatch.reports.length, 0);
  assert.equal(mismatch.errors[0].username, "test.my");
});

test("Google Sheet checks accept floating-point sums but reject incorrect percentages", async () => {
  const values = [
    ["QA Store"], ["Payment Gateway Breakdown - November 2026 (2026-11-01 to 2026-11-30)"],
    ["Total Orders:",3], [], ["Payment Method","Orders","% of Total"],
    ["Online Banking",1,1/3], ["SPayLater",2,2/3], ["Grand Total",3,0.9999999999999999],
    [], [], ["SPayLater Instalment Plan","Orders","% of SPayLater"],
    ["1x",1,0.5], ["3x",1,0.5], ["Grand Total",2,1.0000000000000002],
  ];
  const read = () => readStoreSheet(async () => ({ values }), { id:"test",month }, { title:"QA Store" });
  assert.equal((await read()).spayLaterOrders,2);
  values[13][2] = 0.98;
  await assert.rejects(read(),/percentages/);
});

test("signatures bind body and environment and only accept a recent request", () => {
  const now = 1796410000000, time = String(now), body = '{"action":"read"}';
  const signature = signPaymentJob("key", "staging", time, body);
  assert.equal(validPaymentJob("key", "staging", time, body, signature, now), true);
  assert.equal(validPaymentJob("key", "production", time, body, signature, now), false);
  assert.equal(validPaymentJob("key", "staging", time, body + " ", signature, now), false);
  assert.equal(validPaymentJob("key", "staging", time, body, signature, now + 301000), false);
});
