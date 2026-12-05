import { assertDeploymentIsolation, deploymentTarget } from "../../../deployment-isolation";
import { supabaseRest } from "../../../supabase-rest";
import type { SourceStore } from "../../../source-store-mapping";
import { currentPaymentVersion, paymentResponse, paymentStoreMarket, resolvePaymentUsername } from "../../../payment-gateway-server";
import { normalizePaymentReport, previousMalaysiaMonth, validReportMonth } from "../../../payment-gateway-model.mjs";
import { validPaymentJob } from "../../../payment-gateway-signature.mjs";

export const dynamic = "force-dynamic";

type RequestBody = {
  action: "resolve" | "publish" | "read" | "acquire" | "renew" | "release";
  month: string; username: string; storeId?: string; synthetic?: boolean;
  fingerprint?: string; updatedAt?: string; expectedVersion?: number; report?: unknown;
  workbookId?: string; sheetGid?: number;
  leaseOwner?: string;
};

export async function POST(request: Request) {
  try {
    const environment = deploymentTarget();
    if (environment === "local") return paymentResponse({ error: "Import is disabled in this environment." }, 503);
    const staging = environment === "staging";
    const tenant = staging ? process.env.PAYMENT_GATEWAY_STAGING_TENANT_ID : process.env.PAYMENT_GATEWAY_TENANT_ID;
    const secret = staging ? process.env.PAYMENT_GATEWAY_STAGING_IMPORT_SECRET : process.env.PAYMENT_GATEWAY_IMPORT_SECRET;
    const actor = staging ? process.env.PAYMENT_GATEWAY_STAGING_ACTOR_EMAIL : process.env.PAYMENT_GATEWAY_ACTOR_EMAIL;
    if (!tenant || !secret || !actor) return paymentResponse({ error: "Payment import is not configured." }, 503);
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > 24_000) return paymentResponse({ error: "Payment summary is too large." }, 413);
    const raw = await request.text();
    if (raw.length > 24_000 || !validPaymentJob(secret, environment, request.headers.get("x-payment-time"), raw, request.headers.get("x-payment-signature")))
      return paymentResponse({ error: "Authentication required." }, 401);
    assertDeploymentIsolation();
    let body: RequestBody;
    try { body = JSON.parse(raw); } catch { return paymentResponse({ error: "Invalid payment summary." }, 400); }
    if (!body || !["resolve", "publish", "read", "acquire", "renew", "release"].includes(body.action) || !validReportMonth(body.month)
        || body.month > previousMalaysiaMonth()
        || (staging ? body.synthetic !== true || body.workbookId !== undefined || body.sheetGid !== undefined : body.synthetic === true)) {
      return paymentResponse({ error: "Invalid report month, store username or import environment." }, 400);
    }
    const scope = encodeURIComponent(tenant);
    const [tenants, actors] = await Promise.all([
      supabaseRest<Array<{active:boolean}>>(`tenants?select=active&id=eq.${scope}&limit=1`),
      supabaseRest<Array<{active:boolean}>>(
        `customer_users?select=active&tenant_id=eq.${scope}&role=eq.superadmin&email=eq.${encodeURIComponent(actor.toLowerCase())}&limit=1`),
    ]);
    if (!actors[0]?.active || !tenants[0]?.active)
      return paymentResponse({ error: "The import administrator is inactive or unauthorized." }, 403);
    const monthAction = body.action === "acquire" || body.action === "renew" || body.action === "release";
    if ((monthAction || body.action === "publish")
      && (typeof body.leaseOwner !== "string" || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(body.leaseOwner)))
      return paymentResponse({ error: "Invalid publication lease." }, 400);
    if (monthAction) {
      const leased = await supabaseRest<boolean>("rpc/payment_gateway_month_lease", {
        method: "POST", body: JSON.stringify({ p_tenant: tenant, p_month: body.month + "-01", p_owner: body.leaseOwner, p_action: body.action }),
      });
      return leased ? paymentResponse({ outcome: body.action })
        : paymentResponse({ error: "Another publication holds this month, or this run’s lease ended." }, 409);
    }
    if (typeof body.username !== "string" || !/^[a-z0-9_.-]{1,80}$/i.test(body.username))
      return paymentResponse({ error: "Invalid store username." }, 400);
    const registry = await supabaseRest<Array<SourceStore & { service_status: string }>>(
      `stores?select=id,tenant_id,name,display_name,platform,service_status&tenant_id=eq.${scope}`);
    const store = resolvePaymentUsername(tenant, body.username, registry);
    if (!store
        || store.service_status !== "active"
        || (body.storeId && body.storeId !== store.id)) {
      return paymentResponse({ error: "Shop username has no unique active Shopee MY store match." }, 422);
    }
    const market = paymentStoreMarket(tenant, store);
    if (market && market !== "MY" && body.action === "resolve") return paymentResponse({ excluded: true, market });
    if (market !== "MY") return paymentResponse({ error: "This store has no verified Shopee Malaysia mapping." }, 422);
    const current = () => currentPaymentVersion(tenant, store.id, body.month);
    const existing = await current();
    const identity = { storeId: store.id, storeName: store.display_name || store.name, month: body.month };
    const receipt = (row: typeof existing) => ({
      ...identity, version: row?.version ?? 0, fingerprint: row?.source_hash ?? null, report: row?.report ?? null,
      sourceUpdatedAt: row?.source_updated_at ?? null,
    });
    if (body.action === "resolve" || body.action === "read") return paymentResponse(receipt(existing));

    let report;
    try { report = normalizePaymentReport(body.report); } catch { return paymentResponse({ error: "Report totals do not reconcile." }, 422); }
    if (report.month !== body.month || !body.fingerprint || !/^[a-f0-9]{64}$/.test(body.fingerprint)
        || !body.updatedAt || !Number.isFinite(Date.parse(body.updatedAt)) || (Date.parse(body.updatedAt) > Date.now() + 300_000)
        || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion! < 0
        || (!staging && (!body.workbookId || !/^[A-Za-z0-9_-]{10,120}$/.test(body.workbookId)
          || !Number.isInteger(body.sheetGid) || body.sheetGid! < 0))) {
      return paymentResponse({ error: "Missing or invalid report provenance." }, 400);
    }
    const [write] = await supabaseRest<Array<{ outcome: string; current_version: number }>>("rpc/publish_store_payment_report", {
      method: "POST",
      body: JSON.stringify({
        p_tenant: tenant, p_store: store.id, p_month: body.month + "-01", p_hash: body.fingerprint,
        p_updated: body.updatedAt, p_expected: body.expectedVersion,
        p_report: report,
        p_workbook: staging ? null : body.workbookId, p_gid: staging ? null : body.sheetGid, p_owner: body.leaseOwner,
      }),
    });
    if (write?.outcome === "conflict") return paymentResponse({ error: "A different or newer report already exists for this store and month." }, 409);
    const saved = await current();
    if (!saved || saved.source_hash !== body.fingerprint || saved.version !== write?.current_version
      || JSON.stringify(normalizePaymentReport(saved.report)) !== JSON.stringify(report)) {
      return paymentResponse({ error: "Dashboard read-back differs from the submitted report." }, 503);
    }
    return paymentResponse({ ...receipt(saved), outcome: write.outcome });
  } catch {
    return paymentResponse({ error: "Dashboard payment import could not be completed." }, 503);
  }
}
