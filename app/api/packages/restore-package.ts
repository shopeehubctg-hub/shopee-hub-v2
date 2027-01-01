import { and, desc, eq, isNull, lt } from "drizzle-orm";
import type { getDb } from "../../../db";
import { packageAuditLog, packagePlatformSkus, packagePrices, packages, packageVersions, stores } from "../../../db/schema";
import { marketFromPlatform } from "../../markets";
import { canAccessStore } from "../../module-access";
import { marketToday, publishedPackageIsExpired } from "../../package-lifecycle";
import { canEditRestoredDates, readRestoreDraft, replaceRestoreDates, restoredDraftIsPublishing, restoredEditorPeriods } from "../../package-restore";
import { listingSkuConflict } from "./listing-sku-conflict";

type Db = Awaited<ReturnType<typeof getDb>>;
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Membership = Parameters<typeof canAccessStore>[1];
type Version = typeof packageVersions.$inferSelect;
type Price = typeof packagePrices.$inferSelect;
type Listing = typeof packagePlatformSkus.$inferSelect;
type RestoreAction = { action: "restore" | "restore-dates"; expectedVersion: unknown; dates?: unknown; setLongTerm?: unknown; campaignChoices?: unknown };

class RestoreError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

async function appendDraft(
  tx: Transaction, item: typeof packages.$inferSelect, version: Version, prices: Price[], skus: Listing[],
  details: Pick<Version,"effectiveFrom"|"effectiveTo"|"calculatorSettings"|"changeNote"|"promotionType">, versionNumber: number, actor: string,
) {
  const versionId = crypto.randomUUID();
  const now = new Date().toISOString();
  await tx.insert(packageVersions).values({
    id:versionId, packageId:item.id, version:versionNumber, components:version.components,
    addedComponents:[], removedComponents:[], sheetSyncStatus:"not_sent",
    createdBy:actor, createdAt:now, ...details,
  });
  await tx.insert(packagePrices).values(prices.map(({id,versionId:oldVersion,createdBy,createdAt,...price}) => ({
    ...price, id:crypto.randomUUID(), versionId, createdBy:actor,
  })));
  if (skus.length) await tx.insert(packagePlatformSkus).values(skus.map(({id,versionId:oldVersion,createdAt,...sku}) => ({
    ...sku, id:crypto.randomUUID(), versionId,
  })));
  await tx.update(packages).set({status:"draft",updatedAt:now}).where(eq(packages.id,item.id));
  await tx.insert(packageAuditLog).values({
    packageId:item.id, action:"restored_draft", detail:`Version ${versionNumber}: ${details.changeNote}`, actor,
  });
}

// The caller has checked the account's active role and Packages permission.
export async function restorePackage(
  db: Db, membership: Membership, packageId: string, actor: string, request: RestoreAction,
) {
  if (!Number.isSafeInteger(request.expectedVersion) || Number(request.expectedVersion) < 1)
    return Response.json({error:"Refresh the package list before continuing."},{status:400});
  try {
    return await db.transaction(async tx => {
      const [item] = await tx.select().from(packages).where(and(
        eq(packages.id,packageId),eq(packages.tenantId,membership.tenantId),isNull(packages.deletedAt),
      )).for("update").limit(1);
      if (!item || !await canAccessStore(tx,membership,item.storeId)) throw new RestoreError("Package not found.",404);
      const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId,item.id))
        .orderBy(desc(packageVersions.version)).limit(1);
      if (!latest) throw new RestoreError("This package has no saved version.");
      const draft = readRestoreDraft(latest.calculatorSettings);
      if (request.action === "restore" && item.status === "draft" && draft?.expiredVersion === request.expectedVersion)
        return Response.json({ok:true,status:"draft",version:latest.version,duplicate:true});
      if (request.expectedVersion !== latest.version) throw new RestoreError("This package changed. Reload the list and try again.");
      const [store] = await tx.select({platform:stores.platform}).from(stores).where(and(
        eq(stores.id,item.storeId), eq(stores.tenantId,membership.tenantId),
      )).limit(1);
      if (!store) throw new RestoreError("Store not found.",404);
      const today = marketToday(marketFromPlatform(store.platform));

      let source = latest;
      if (request.action === "restore") {
        if (["draft","review"].includes(item.status) || latest.sheetSyncStatus !== "synced")
          throw new RestoreError("Restore is available for expired packages whose latest version is synced.");
        const latestPrices = await tx.select().from(packagePrices).where(eq(packagePrices.versionId,latest.id));
        if (!latestPrices.length || !publishedPackageIsExpired(item.status,latestPrices,latest.calculatorSettings,today))
          throw new RestoreError("Only expired packages can be restored.");
        if (latest.calculatorSettings?._packageEnded === true) {
          const [beforeEnd] = await tx.select().from(packageVersions).where(and(
            eq(packageVersions.packageId,item.id),lt(packageVersions.version,latest.version),
          )).orderBy(desc(packageVersions.version)).limit(1);
          if (!beforeEnd || beforeEnd.sheetSyncStatus !== "synced" || beforeEnd.calculatorSettings?._packageEnded === true)
            throw new RestoreError("The published version before this package ended could not be verified.");
          source = beforeEnd;
        }
      } else if (item.status !== "draft" || !draft) {
        throw new RestoreError("This package is no longer a restored draft.");
      }

      const [prices,skus] = await Promise.all([
        tx.select().from(packagePrices).where(and(eq(packagePrices.versionId,source.id),eq(packagePrices.packageId,item.id))),
        tx.select().from(packagePlatformSkus).where(and(eq(packagePlatformSkus.versionId,source.id),
          eq(packagePlatformSkus.packageId,item.id),eq(packagePlatformSkus.storeId,item.storeId))),
      ]);
      if (!prices.length) throw new RestoreError("The saved package has no selling dates.");
      if (!skus.length) throw new RestoreError("The saved Listing SKUs could not be verified.");
      const conflict = await listingSkuConflict(tx,item.storeId,skus,item.id);
      if (conflict) throw new RestoreError("A saved Listing SKU is assigned to another package in this store.");

      const versionNumber = latest.version + 1;
      if (request.action === "restore") {
        const changeNote = `Restored as Draft from version ${source.version}`;
        await appendDraft(tx,item,source,prices,skus,{
          effectiveFrom:source.effectiveFrom,effectiveTo:source.effectiveTo,promotionType:source.promotionType,changeNote,
          calculatorSettings:{
            ...source.calculatorSettings,
            _packageRestore:{expiredVersion:latest.version,sourceVersion:source.version,datesSet:false},
            _packageHistorySummary:{schema:1,summary:changeNote},
          },
        },versionNumber,actor);
      } else {
        if (!draft || !canEditRestoredDates(draft,latest.sheetSyncStatus,prices,latest.calculatorSettings,today))
          throw new RestoreError("Finish publishing this restored version before editing dates.");
        if (request.setLongTerm !== undefined && typeof request.setLongTerm !== "boolean")
          throw new RestoreError("Choose a valid selling schedule type.",400);
        const setLongTerm = request.setLongTerm === true;
        let updated;
        try { updated = replaceRestoreDates(restoredEditorPeriods(prices,draft),request.dates,today,latest.calculatorSettings,setLongTerm,request.campaignChoices); }
        catch (error) { throw new RestoreError((error as Error).message,400); }
        if (updated.effectiveTo && updated.effectiveTo < latest.effectiveFrom)
          throw new RestoreError("End the package on or after its original start date.",400);
        const changeNote = setLongTerm ? "Set restored package as Long-term" : "Updated selling dates for restored package";
        await appendDraft(tx,item,source,updated.rows,skus,{
          effectiveFrom:latest.effectiveFrom,effectiveTo:updated.effectiveTo,promotionType:setLongTerm?"custom":latest.promotionType,changeNote,
          calculatorSettings:{
            ...updated.settings,
            _packageRestore:{
              expiredVersion:draft.expiredVersion, sourceVersion:draft.sourceVersion, datesSet:true,
              ...(updated.monthlyExtensions.length ? {monthlyExtensions:updated.monthlyExtensions} : {}),
            },
            _packageHistorySummary:{schema:1,summary:changeNote},
          },
        },versionNumber,actor);
      }
      return Response.json({ok:true,status:"draft",version:versionNumber});
    });
  } catch (error) {
    if (error instanceof RestoreError) return Response.json({error:error.message},{status:error.status});
    throw error;
  }
}

export async function claimRestoredDraftPublication(db: Db, item: {id:string;tenantId:string}, versionId: string) {
  return db.transaction(async tx => {
    const [locked] = await tx.select({status:packages.status}).from(packages).where(and(
      eq(packages.id,item.id),eq(packages.tenantId,item.tenantId),isNull(packages.deletedAt),
    )).for("update").limit(1);
    const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId,item.id))
      .orderBy(desc(packageVersions.version)).limit(1);
    const draft=readRestoreDraft(latest?.calculatorSettings);
    if (locked?.status !== "draft" || latest?.id !== versionId || !draft?.datesSet || restoredDraftIsPublishing(draft,latest.sheetSyncStatus)) return false;
    await tx.update(packageVersions).set({
      sheetSyncStatus:"pending",
      calculatorSettings:{...latest.calculatorSettings,_packageRestore:{...draft,publishingAt:new Date().toISOString()}},
    }).where(eq(packageVersions.id,versionId));
    return true;
  });
}
