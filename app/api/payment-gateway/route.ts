import { allStorePaymentReport, authorizePaymentViewer, authorizePaymentStore, paymentCoverageLabel, currentPaymentVersion, paymentMonths, paymentResponse, stagingPaymentExample } from "../../payment-gateway-server";
import { type PaymentReport, normalizePaymentReport, previousMalaysiaMonth, validReportMonth } from "../../payment-gateway-model.mjs";
import { paymentGatewayExcel } from "../../payment-gateway-excel";
import { deploymentTarget } from "../../deployment-isolation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const month = query.get("month") ?? previousMalaysiaMonth();
    const storeId = query.get("storeId") ?? "";
    if (!storeId || storeId.length > 200 || !validReportMonth(month) || month > previousMalaysiaMonth())
      return paymentResponse({ error: "Choose a Shopee Malaysia store and a completed month." }, 400);
    const environment = deploymentTarget();
    const excel = query.get("format") === "xlsx";
    if (storeId === "all") {
      const auth = await authorizePaymentViewer();
      if (auth.error) return auth.error;
      const result = await allStorePaymentReport(auth.member, month);
      const sample = environment === "staging" && Boolean(result.report);
      if (excel) return await paymentDownload("all-stores", "All Stores", month, result.report, sample, paymentCoverageLabel(result.coverage));
      return paymentResponse({ ...result, month, sample });
    }
    const auth = await authorizePaymentStore(storeId);
    if ("error" in auth) return auth.error;
    const { member, store } = auth;
    const example = stagingPaymentExample(request, member, storeId, month);
    // The fixed Staging preview is isolated from real Drive and usable before migration.
    const [row, months] = await Promise.all([
      currentPaymentVersion(member.tenant_id, store.id, month),
      paymentMonths(member.tenant_id, store.id),
    ]).catch((error) => {
      if (example && /PGRST20[25]|42P01/.test(String(error))) return [undefined, [] as string[]] as const;
      throw error;
    });
    const report = row ? normalizePaymentReport(row.report) : example?.report ?? null;
    const sample = environment === "staging" && Boolean(report);
    const storeName = store.display_name || store.name;
    if (excel) return await paymentDownload(store.id, storeName, month, report, sample);
    const workbookUrl = environment === "production" && member.role === "superadmin"
      && row?.workbook_id && /^[\w-]+$/.test(row.workbook_id)
      ? `https://docs.google.com/spreadsheets/d/${row.workbook_id}/edit${row.workbook_sheet_gid === null ? "" : `#gid=${row.workbook_sheet_gid}`}` : undefined;
    return paymentResponse({ month, report, sample, workbookUrl, months: [...new Set([...(example?.months ?? []), ...months])] });
  } catch {
    return paymentResponse({ error: "Could not load the payment report. Please try again." }, 503);
  }
}

async function paymentDownload(storeId: string, storeName: string, month: string, report: PaymentReport | null, sample: boolean, coverage?: string) {
  if (!report) return paymentResponse({ error: "This month’s report is awaiting Income Released data." }, 404);
  const buffer = await paymentGatewayExcel(storeName, report, sample, coverage);
  const safe = storeId.replace(/[^a-z0-9_-]/gi, "-");
  return new Response(new Uint8Array(buffer), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safe}-payment-gateway-${month}.xlsx"`,
    "Cache-Control": "private, no-store",
  } });
}
