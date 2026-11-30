import ExcelJS from "exceljs";
import type { ActiveListingRow } from "./package-active-listings";

export async function activeListingsWorkbook(rows: ActiveListingRow[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Active Listings", { views: [{ state: "frozen", ySplit: 1 }] });
  const priceStyle = { numFmt: "#,##0.00", alignment: { wrapText: true, vertical: "middle" as const } };
  sheet.columns = [
    { header: "Dashboard Store", key: "store", width: 34 },
    { header: "Pricing Market", key: "market", width: 17 },
    { header: "Platform", key: "platform", width: 16 },
    { header: "Listing SKU", key: "sku", width: 24, style: { numFmt: "@" } },
    { header: "Package Name", key: "packageName", width: 36 },
    { header: "Version", key: "version", width: 11 },
    { header: "Currency", key: "currency", width: 12 },
    { header: "Original Price", key: "originalPrice", width: 37, style: priceStyle },
    { header: "Early Month Disc", key: "earlyMonthDisc", width: 24, style: priceStyle },
    { header: "Campaign Disc", key: "campaignDisc", width: 45, style: priceStyle },
    { header: "Month End Disc", key: "monthEndDisc", width: 24, style: priceStyle },
    { header: "Active From", key: "start", width: 16 },
    { header: "Active Through", key: "end", width: 19 },
    { header: "As Of (Market Date)", key: "asOf", width: 23 },
  ];
  sheet.addRows(rows.map(row => ({ ...row, end: row.end ?? "Ongoing" }))).forEach(row => {
    const lines = Math.max(...[8, 9, 10, 11].map(column => String(row.getCell(column).value ?? "").split("\n").length));
    if (lines > 1) row.height = 18 * lines;
  });
  sheet.autoFilter = { from: "A1", to: "N" + Math.max(sheet.rowCount, 1) };
  const header = sheet.getRow(1);
  header.height = 25;
  header.eachCell(cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF124B60" } };
    cell.alignment = { vertical: "middle" };
  });
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
