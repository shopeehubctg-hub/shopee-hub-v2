import {marketFromPlatform,priceMarket} from '../../../markets';
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { deploymentTarget } from "../../../deployment-isolation";
import { packageAuditLog, packagePlatformSkus, packagePrices, packages, packageVersions, stores } from "../../../../db/schema";
import { validSyncJobSignature } from "../sync-job-auth";
import { versionChangeSummary } from "../version-change-summary";
import { storedChangeSummary } from "../email-change-summary";
import { marketToday, packageLifecycleStatus } from "../../../package-lifecycle";
import { packageHistoryAction } from "../../../package-ending";
import {pendingPackageVersionIsExpired} from "../history-publish-eligibility";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A signed Apps Script job may only deliver existing pending versions and
// acknowledge delivery. It cannot create/edit a version or publish a draft.
function eligibleVersion() {
  return and(
    isNull(packages.deletedAt),
    inArray(packages.status, ["approved", "active", "scheduled", "expired"]),
    inArray(packageVersions.sheetSyncStatus, ["pending", "failed"]),
    sql`(${packages.status}<>'expired' or ${packageVersions.calculatorSettings}->>'_packageEnded'='true')`,
    lt(packageVersions.createdAt, new Date(Date.now() - 120000).toISOString()),
    sql`not exists (select 1 from package_versions newer where newer.package_id = ${packages.id} and newer.version > ${packageVersions.version})`,
  );
}

function metadata(value: Record<string, unknown> | null) {
  const candidate = value?._packageMetadata as Record<string, unknown> | undefined;
  if (!candidate || ["name", "market", "channel", "packageSku"].some(key => typeof candidate[key] !== "string")) return null;
  return candidate as {name:string;market:string;channel:string;packageSku:string};
}

function formatComponents(lines: typeof packageVersions.$inferSelect.components) {
  return lines.map(item => `${item.inventorySku} ${item.name} ×${item.quantity} (${item.kind})`).join(" | ");
}

export async function POST(request: Request) {
  if (deploymentTarget() === "staging") return Response.json({ok:false,error:"Staging Apps Script sync is disabled"},{status:503});
  const bodyText = await request.text();
  if (bodyText.length > 4096 || !validSyncJobSignature(bodyText, request.headers.get("x-package-sync-time"), request.headers.get("x-package-sync-signature"), process.env.GOOGLE_SHEETS_HISTORY_SECRET)) {
    return Response.json({ok:false,error:"Authentication required"}, {status:401});
  }
  let body: {action?:string;versionIds?:string[];changeId?:string};
  try { body = JSON.parse(bodyText); } catch { return Response.json({ok:false,error:"Invalid request"},{status:400}); }
  if (!body || !["pull", "confirm", "changes"].includes(body.action ?? "")) return Response.json({ok:false,error:"Invalid action"},{status:400});
  try {
    const db = await getDb();
    if (body.action === "changes") {
      const match = typeof body.changeId === "string" && body.changeId.length < 200 ? /^(.*)-v(\d+)$/.exec(body.changeId) : null;
      if (!match || !Number.isSafeInteger(Number(match[2]))) return Response.json({ok:false,error:"Invalid Change ID"},{status:400});
      const [current] = await db.select().from(packageVersions).where(and(eq(packageVersions.packageId,match[1]),eq(packageVersions.version,Number(match[2])))).limit(1);
      if (!current) return Response.json({ok:false,error:"Package version not found"},{status:404});
      const wasStored = Boolean(storedChangeSummary(current.calculatorSettings));
      const summary = await versionChangeSummary(db,current);
      return Response.json({ok:true,summary,version:current.version,source:wasStored ? "saved" : "backfilled"},{headers:{"Cache-Control":"no-store"}});
    }
    if (body.action === "pull") {
      const entries: {versionId:string; payload:Record<string,unknown>}[] = [];
      // Skip expired versions without allowing them to delay newer History work.
      for (let offset=0;entries.length<10;offset+=10) {
        const rows = await db.select({item:packages,version:packageVersions,storeName:stores.name,storePlatform:stores.platform})
          .from(packageVersions).innerJoin(packages,eq(packages.id,packageVersions.packageId))
          .innerJoin(stores,eq(stores.id,packages.storeId)).where(eligibleVersion())
          .orderBy(asc(packageVersions.createdAt),asc(packageVersions.id)).limit(10).offset(offset);
        const batch = await Promise.all(rows.map(async ({item,version,storeName,storePlatform}) => {
          const [prices, skus] = await Promise.all([
            db.select().from(packagePrices).where(eq(packagePrices.versionId,version.id)).orderBy(asc(packagePrices.market),asc(packagePrices.priceType),asc(packagePrices.effectiveFrom)),
            db.select().from(packagePlatformSkus).where(eq(packagePlatformSkus.versionId,version.id)).orderBy(asc(packagePlatformSkus.platform),asc(packagePlatformSkus.packageSku)),
          ]);
          if(await pendingPackageVersionIsExpired(db,item,version,prices,marketToday(marketFromPlatform(storePlatform))))return null;
          const meta = metadata(version.calculatorSettings);
          const ended = version.calculatorSettings?._packageEnded === true;
          const firstMarket = (meta?.market ?? item.market).split(",")[0];
          const label = (type:string) => type === "campaign" ? "Campaign" : "Non-Campaign";
          const sku = (platform:string) => skus.filter(row=>row.platform===platform).map(row=>row.packageSku).join(" | ");
          return {versionId:version.id,payload:{
            timestamp:version.createdAt,changeId:`${item.id}-v${version.version}`,projectOwner:version.createdBy,
            store:storeName,packageName:meta?.name ?? item.name,version:version.version,
            action:packageHistoryAction(version.calculatorSettings,version.version),
            promotionType:ended?"Ended":prices.map(row=>`${priceMarket(row.market,row.currency)} ${label(row.priceType)}: ${row.promotionType==="custom"?"Custom":"Monthly"}`).join(" | "),
            startDate:ended?version.effectiveFrom:prices.filter(row=>priceMarket(row.market,row.currency)===firstMarket).map(row=>`${label(row.priceType)} ${row.effectiveFrom}`).join(" | "),
            endDate:ended?version.effectiveTo:prices.filter(row=>priceMarket(row.market,row.currency)===firstMarket).map(row=>`${label(row.priceType)} ${row.effectiveTo}`).join(" | "),
            shopeeSku:sku("Shopee"),lazadaSku:sku("Lazada"),tiktokSku:sku("TikTok Shop"),
            addedComponents:formatComponents(version.addedComponents),removedComponents:formatComponents(version.removedComponents),
            currentComponents:formatComponents(version.components),changedBy:version.createdBy,syncStatus:"Synced",
            changeSummary:await versionChangeSummary(db,version),
          }};
        }));
        for(const entry of batch)if(entry)entries.push(entry);
        if(rows.length<10)break;
      }
      return Response.json({ok:true,entries:entries.slice(0,10)},{headers:{"Cache-Control":"no-store"}});
    }
    if (!Array.isArray(body.versionIds) || body.versionIds.length > 10 || body.versionIds.some(id=>typeof id!=="string" || id.length>100)) return Response.json({ok:false,error:"Invalid version IDs"},{status:400});
    const confirmed: string[] = [];
    // Revalidate eligibility under a package row lock to avoid reverting a
    // newer version, restoring a deleted package, or publishing a draft.
    for (const id of [...new Set(body.versionIds)]) await db.transaction(async tx => {
      const [candidate] = await tx.select({item:packages,version:packageVersions,storePlatform:stores.platform}).from(packageVersions)
        .innerJoin(packages,eq(packages.id,packageVersions.packageId)).innerJoin(stores,eq(stores.id,packages.storeId))
        .where(and(eq(packageVersions.id,id),eligibleVersion())).for("update",{of:packages});
      if (!candidate) return;
      const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId,candidate.item.id)).orderBy(desc(packageVersions.version)).limit(1);
      if (latest?.id !== id || !["pending","failed"].includes(latest.sheetSyncStatus)) return;
      const meta = metadata(candidate.version.calculatorSettings);
      const prices = await tx.select().from(packagePrices).where(eq(packagePrices.versionId,id));
      if (!prices.length) throw new Error("Package version has no price periods");
      const today=marketToday(marketFromPlatform(candidate.storePlatform));
      if(await pendingPackageVersionIsExpired(tx,candidate.item,candidate.version,prices,today))return;
      const status = packageLifecycleStatus(prices,candidate.version.calculatorSettings,today);
      await tx.update(packageVersions).set({sheetSyncStatus:"synced"}).where(and(eq(packageVersions.id,id),inArray(packageVersions.sheetSyncStatus,["pending","failed"])));
      await tx.update(packages).set({...meta,status,updatedAt:new Date().toISOString()}).where(eq(packages.id,candidate.item.id));
      await tx.insert(packageAuditLog).values({packageId:candidate.item.id,action:"sheet_sync_recovered",detail:`Version ${candidate.version.version} confirmed by Apps Script`,actor:"Apps Script Package Sync"});
      confirmed.push(id);
    });
    return Response.json({ok:true,confirmed});
  } catch {
    console.error("Package background sync job failed");
    return Response.json({ok:false,error:"Package sync temporarily unavailable"},{status:503});
  }
}
