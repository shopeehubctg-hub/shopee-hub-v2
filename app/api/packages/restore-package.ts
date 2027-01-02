import { and, desc, eq, isNull, lt } from "drizzle-orm";
import type { getDb } from "../../../db";
import { packageAuditLog, packagePlatformSkus, packagePrices, packages, packageVersions, stores } from "../../../db/schema";
import { marketFromPlatform } from "../../markets";
import { canAccessStore } from "../../module-access";
import { marketToday, publishedPackageIsExpired } from "../../package-lifecycle";
import { packageRestoreBatchLimit, canEditRestoredDates, canExpirePackageDraft, canRestorePackage, draftExpiredVersion, draftImageSourceIds, draftPublicationClaim, readRestoreDraft, replaceRestoreDates, restoredDraftIsPublishing, restoredEditorPeriods } from "../../package-restore";
import { blocksNewVersionForUnsyncedSheet } from "../../package-version-policy";
import { listingSkuConflict } from "./listing-sku-conflict";

type Db = Awaited<ReturnType<typeof getDb>>;
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Membership = Parameters<typeof canAccessStore>[1];
type Version = typeof packageVersions.$inferSelect;
type Price = typeof packagePrices.$inferSelect;
type Listing = typeof packagePlatformSkus.$inferSelect;
type RestoreAction = { action: "restore" | "restore-dates" | "expire-draft"; expectedVersion: unknown; dates?: unknown; setLongTerm?: unknown; campaignChoices?: unknown };

class RestoreError extends Error {
  constructor(message: string, readonly status = 409, readonly failedPackageId?:string) { super(message); }
}

async function appendDraft(
  tx: Transaction, item: typeof packages.$inferSelect, version: Version, prices: Price[], skus: Listing[],
  details: Pick<Version,"effectiveFrom"|"effectiveTo"|"calculatorSettings"|"changeNote"|"promotionType">,
  versionNumber: number, actor: string, status:"draft"|"expired" = "draft",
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
  await tx.update(packages).set({status,updatedAt:now}).where(eq(packages.id,item.id));
  await tx.insert(packageAuditLog).values({
    packageId:item.id, action:status==="expired"?"draft_expired":"restored_draft", detail:`Version ${versionNumber}: ${details.changeNote}`, actor,
  });
}

async function changeDraftInTransaction(
  tx: Transaction, membership: Membership, packageId: string, actor: string, request: RestoreAction,
) {
  const [item] = await tx.select().from(packages).where(and(
    eq(packages.id,packageId),eq(packages.tenantId,membership.tenantId),isNull(packages.deletedAt),
  )).for("update").limit(1);
  if (!item || !await canAccessStore(tx,membership,item.storeId)) throw new RestoreError("Package not found.",404);
  const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId,item.id))
    .orderBy(desc(packageVersions.version)).limit(1);
  if (!latest) throw new RestoreError("This package has no saved version.");
  const draft = readRestoreDraft(latest.calculatorSettings);
  if (request.action==="expire-draft" && membership.role==="customer" && draft)
    throw new RestoreError("Contact your Shopee Hub Specialist to move this restored draft.",403);
  const movedDraft = item.status==="expired" && draftExpiredVersion(latest.calculatorSettings);
  if (request.action==="expire-draft" && movedDraft && movedDraft===request.expectedVersion)
    return {ok:true,status:"expired",version:latest.version,duplicate:true};
  if (request.action === "restore" && item.status === "draft" && (draft?.expiredVersion === request.expectedVersion
    || latest.calculatorSettings?._packageDraftReopenedFrom===request.expectedVersion))
    return {ok:true,status:"draft",version:latest.version,duplicate:true};
  if (request.expectedVersion !== latest.version) throw new RestoreError("This package changed. Reload the list and try again.");
  const [store] = await tx.select({platform:stores.platform}).from(stores).where(and(
    eq(stores.id,item.storeId), eq(stores.tenantId,membership.tenantId),
  )).limit(1);
  if (!store) throw new RestoreError("Store not found.",404);
  const today = marketToday(marketFromPlatform(store.platform));

  let source = latest;
  const moving = request.action==="expire-draft" || request.action==="restore" && movedDraft;
  const status = request.action==="expire-draft" ? "expired" : "draft";
  if (moving) {
    if (latest.sheetSyncStatus!=="not_sent" || status==="expired" && item.status!=="draft")
      throw new RestoreError("Only saved drafts that have not started publishing can be moved.");
  } else if (request.action === "restore") {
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
  if (status==="draft" && await listingSkuConflict(tx,item.storeId,skus,item.id))
    throw new RestoreError("A saved Listing SKU is assigned to another package in this store.");
  if (moving) {
    const {_packageDraftExpired:_expired,_packageDraftReopenedFrom:_reopened,_packageDraftPublishingAt:_publishing,...settings}=latest.calculatorSettings??{};
    const changeNote=status==="expired"?"Moved Draft to Expired":"Returned expired draft to Draft";
    const version=latest.version+1;
    await appendDraft(tx,item,latest,prices,skus,{
      effectiveFrom:latest.effectiveFrom,effectiveTo:latest.effectiveTo,promotionType:latest.promotionType,changeNote,
      calculatorSettings:{
        ...settings,
        ...(status==="expired"?{_packageDraftExpired:latest.version}:{_packageDraftReopenedFrom:latest.version}),
        _packageDraftImageVersions:[latest.id,...draftImageSourceIds(settings)],
        _packageHistorySummary:{schema:1,summary:changeNote},
      },
    },version,actor,status);
    return {ok:true,status,version};
  }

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
  return {ok:true,status:"draft",version:versionNumber};
}

function restoreFailure(error: unknown) {
  if (error instanceof RestoreError)
    return Response.json({error:error.message,failedPackageId:error.failedPackageId},{status:error.status});
  throw error;
}

// The caller has checked the account's active role and Packages permission.
export async function restorePackage(
  db: Db, membership: Membership, packageId: string, actor: string, request: RestoreAction,
) {
  if (!Number.isSafeInteger(request.expectedVersion) || Number(request.expectedVersion) < 1)
    return Response.json({error:"Refresh the package list before continuing."},{status:400});
  try {
    return Response.json(await db.transaction(tx=>changeDraftInTransaction(tx,membership,packageId,actor,request)));
  } catch (error) {
    return restoreFailure(error);
  }
}

export async function changePackageDrafts(
  db: Db, membership: Membership, actor: string, targets: unknown, action:"restore"|"expire-draft", confirmed:unknown,
) {
  if (action==="restore" ? !canRestorePackage(membership.role) : !canExpirePackageDraft(membership.role))
    return Response.json({error:"You do not have permission to move these packages."},{status:403});
  if (action==="expire-draft" && membership.role==="customer" && confirmed!==true)
    return Response.json({error:"Review and confirm the move to Expired first."},{status:400});
  if (!Array.isArray(targets) || !targets.length || targets.length > packageRestoreBatchLimit)
    return Response.json({error:`Select up to ${packageRestoreBatchLimit} packages.`},{status:400});

  const versions = new Map<string,number>();
  for (const target of targets) {
    if (!target || typeof target.packageId !== "string" || !target.packageId.trim()
      || target.packageId.length > 256 || versions.has(target.packageId)
      || !Number.isSafeInteger(target.expectedVersion) || target.expectedVersion < 1)
      return Response.json({error:"Refresh the list and select each package once."},{status:400});
    versions.set(target.packageId,target.expectedVersion);
  }
  try {
    await db.transaction(async tx=>{
      // Overlapping requests acquire package locks in the same order.
      for (const packageId of [...versions.keys()].sort()) {
        try {
          await changeDraftInTransaction(tx,membership,packageId,actor,{
            action,expectedVersion:versions.get(packageId),
          });
        } catch (error) {
          if (error instanceof RestoreError) throw new RestoreError(error.message,error.status,packageId);
          throw error;
        }
      }
    });
    return Response.json({ok:true,status:action==="restore"?"draft":"expired",packageCount:versions.size});
  } catch (error) {
    return restoreFailure(error);
  }
}

export async function claimDraftPublication(db: Db, item: {id:string;tenantId:string}, versionId: string) {
  return db.transaction(async tx => {
    const [locked] = await tx.select({status:packages.status}).from(packages).where(and(
      eq(packages.id,item.id),eq(packages.tenantId,item.tenantId),isNull(packages.deletedAt),
    )).for("update").limit(1);
    const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId,item.id))
      .orderBy(desc(packageVersions.version)).limit(1);
    const draft=readRestoreDraft(latest?.calculatorSettings);
    if (!locked || !["draft","review"].includes(locked.status) || latest?.id!==versionId) return false;
    const timestamp=new Date().toISOString();
    if (draft ? locked.status!=="draft" || !draft.datesSet || restoredDraftIsPublishing(draft,latest.sheetSyncStatus)
      : latest.sheetSyncStatus==="pending" && (draftPublicationClaim(latest.calculatorSettings)
        ? Date.now()-Date.parse(draftPublicationClaim(latest.calculatorSettings)!)<90_000
        : blocksNewVersionForUnsyncedSheet(locked.status,latest.sheetSyncStatus,latest.createdAt,"publish"))) return false;
    await tx.update(packageVersions).set({
      sheetSyncStatus:"pending",
      calculatorSettings:{...latest.calculatorSettings,
        ...(draft?{_packageRestore:{...draft,publishingAt:timestamp}}:{_packageDraftPublishingAt:timestamp}),
      },
    }).where(eq(packageVersions.id,versionId));
    return true;
  });
}
