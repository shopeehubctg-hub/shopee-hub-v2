import ExcelJS from "exceljs";
import { MARKET_CONFIG } from "./markets";
import type { ActiveListingRow } from "./package-active-listings";

export async function activeListingsWorkbook(rows: ActiveListingRow[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Active Listings", { views: [{ state: "frozen", ySplit: 1 }] });
  const priceStyle = { numFmt: "#,##0.00", alignment: { wrapText: true, vertical: "middle" as const } };
  const datetimeStyle = { numFmt: "yyyy-mm-dd hh:mm:ss" };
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
    { header: "Start Datetime", key: "start", width: 24, style: datetimeStyle },
    { header: "End Datetime", key: "end", width: 24, style: datetimeStyle },
    { header: "Market Time Zone", key: "timeZone", width: 24 },
    { header: "As Of (Market Date)", key: "asOf", width: 23 },
  ];
  // Excel cells have no timezone. Display the saved date boundaries as local wall-clock times.
  sheet.addRows(rows.map(row => ({
    ...row,
    start: new Date(row.start + "T00:00:00Z"),
    end: row.end ? new Date(row.end + "T23:59:59Z") : null,
    timeZone: MARKET_CONFIG[row.market].timeZone,
  }))).forEach(row => {
    const lines = Math.max(...[8, 9, 10, 11].map(column => String(row.getCell(column).value ?? "").split("\n").length));
    if (lines > 1) row.height = 18 * lines;
  });
  sheet.autoFilter = { from: "A1", to: "O" + Math.max(sheet.rowCount, 1) };
  const header = sheet.getRow(1);
  header.height = 25;
  header.getCell(12).note = "Start of the saved date in the market time zone.";
  header.getCell(13).note = "End of the saved date in the market time zone. Blank means ongoing.";
  header.eachCell(cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF124B60" } };
    cell.alignment = { vertical: "middle" };
  });
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
