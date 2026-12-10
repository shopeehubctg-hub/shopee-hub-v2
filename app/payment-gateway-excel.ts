import "server-only";
import ExcelJS from "exceljs";
import { addPaymentDoughnuts } from "./payment-gateway-excel-charts";
import { reportPeriod, reportShare, type PaymentCount, type PaymentReport } from "./payment-gateway-model.mjs";

export async function paymentGatewayExcel(storeName: string, report: PaymentReport, sample: boolean, coverage?: string) {
  const workbook = new ExcelJS.Workbook();
  const charts: { title: string; rows: PaymentCount[]; startRow: number }[] = [];
  const month = new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(report.month + "-01T00:00:00Z"));
  const sheet = workbook.addWorksheet("Payment Gateway", { views: [{ showGridLines: false }] });
  sheet.columns = [{ width: 34 }, { width: 14 }, { width: 19 }];
  sheet.addRow([storeName]);
  sheet.getRow(1).font = { bold: true, size: 15 };
  const { from, to } = reportPeriod(report.month);
  sheet.addRow([`Income Released · ${from} to ${to}${sample ? " · Staging sample data" : ""}`]).font = { italic: true };
  sheet.addRow(["Total Orders:", report.totalOrders]).font = { bold: true };
  if (coverage) sheet.addRow([coverage]).font = { italic: true };
  const table = (label: string, rows: PaymentCount[], total: number, shareLabel: string) => {
    sheet.addRow([]);
    const heading = sheet.addRow([label, "Orders", shareLabel]);
    heading.eachCell(cell => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF203451" } };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    });
    if (rows.length) charts.push({ title: label + " - " + month, rows, startRow: heading.number + 1 });
    for (const row of rows) {
      sheet.addRow([row.label, row.orders, reportShare(row.orders, total)]).getCell(3).numFmt = "0.0%";
    }
    const sum = sheet.addRow(["Grand Total", total, total ? 1 : null]);
    sum.font = { bold: true };
    sum.getCell(3).numFmt = "0.0%";
  };
  table("Payment Method", report.methods, report.totalOrders, "% of Total");
  if (report.spayLaterOrders) table("SPayLater Instalment Plan", report.installments, report.spayLaterOrders, "% of SPayLater");
  else {
    sheet.addRow([]);
    sheet.addRow(["SPayLater Instalment Plan"]).font = { bold: true };
    sheet.addRow(["No SPayLater orders this period"]);
  }
  return addPaymentDoughnuts(await workbook.xlsx.writeBuffer(), charts);
}
