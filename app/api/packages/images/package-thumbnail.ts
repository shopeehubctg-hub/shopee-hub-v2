import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { customerUsers, packagePrices, packages, packageVersions, stores, tenants } from "../../../../db/schema";
import { packageDriveTenant, packageDriveUploadsEnabled, packageImageDriveToken } from "../image-drive";
import { canAccessModule, canAccessStore } from "../../../module-access";
import { canOpenDashboardUpload } from "../../../package-folder-shortcut";
import { packageImageDestination } from "../../../package-image-destination";
import { packageImageIssue, packageImageMaxBytes } from "../../../package-image-validation";
import { isMarket, priceMarket } from "../../../markets";
import { draftExpiredVersion, draftImageSourceIds } from "../../../package-restore";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const unavailable = () => new Response(null, { status: 404, headers });

async function readImage(response: Response, mimeType: string) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(packageImageMaxBytes);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length >= packageImageMaxBytes) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  const image = new Blob([bytes.subarray(0,size)], { type: mimeType });
  return await packageImageIssue(image) ? null : image;
}

export async function packageThumbnail(request: Request, email: string | undefined, packageId: string, query: URLSearchParams) {
  const openUploadFolder = query.get("open") === "drive";
  const missing = openUploadFolder
    ? () => new Response("Dashboard Upload folder unavailable.", { status: 404, headers })
    : unavailable;
  const market = query.get("market");
  const version = Number(query.get("version"));
  const kind = query.get("kind") ?? "package";
  if (!email || !packageDriveUploadsEnabled() || !/^[a-zA-Z0-9_-]{1,160}$/.test(packageId) ||
      !Number.isSafeInteger(version) || version < 1 || !isMarket(market) ||
      (kind !== "package" && (kind !== "main" || openUploadFolder))) return missing();

  try {
    const db = await getDb();
    const [member] = await db.select().from(customerUsers)
      .where(and(eq(customerUsers.email,email.toLowerCase()),eq(customerUsers.tenantId,packageDriveTenant),
        eq(customerUsers.active,true))).limit(1);
    if (!member || (openUploadFolder && !canOpenDashboardUpload(member)) ||
        !await canAccessModule(db,member,"packages")) return missing();

    const [target] = await db.select({ storeId:packages.storeId, name:stores.name, status:packages.status })
      .from(packages)
      .innerJoin(stores,and(eq(stores.id,packages.storeId),eq(stores.tenantId,packages.tenantId),eq(stores.serviceStatus,"active")))
      .innerJoin(tenants,and(eq(tenants.id,packages.tenantId),eq(tenants.active,true)))
      .where(and(eq(packages.tenantId,member.tenantId),eq(packages.id,packageId),isNull(packages.deletedAt))).limit(1);
    if (!target || !await canAccessStore(db,member,target.storeId)) return missing();

    const [latest] = await db.select({
      id:packageVersions.id, version:packageVersions.version, settings:packageVersions.calculatorSettings,
      sync:packageVersions.sheetSyncStatus,
    }).from(packageVersions).where(eq(packageVersions.packageId,packageId)).orderBy(desc(packageVersions.version)).limit(1);
    if (!latest) return missing();
    let displayed:Pick<typeof latest,"id"|"version"|"settings">=latest;
    if (!latest.settings?._packageEnded && !draftExpiredVersion(latest.settings) && latest.sync!=="synced" && ["active","scheduled","expired"].includes(target.status)) {
      const [published]=await db.select({id:packageVersions.id,version:packageVersions.version,settings:packageVersions.calculatorSettings}).from(packageVersions)
        .where(and(eq(packageVersions.packageId,packageId),eq(packageVersions.sheetSyncStatus,"synced")))
        .orderBy(desc(packageVersions.version)).limit(1);
      displayed=published??latest;
    }
    if (displayed.version!==version) return missing();
    const markets=await db.selectDistinct({market:packagePrices.market,currency:packagePrices.currency}).from(packagePrices)
      .where(and(eq(packagePrices.packageId,packageId),eq(packagePrices.versionId,displayed.id)));
    if (!markets.some(price=>priceMarket(price.market,price.currency)===market)) return missing();

    const inherited = draftImageSourceIds(displayed.settings);
    const inheritedVersions = inherited.length ? sql`or v.id in (${sql.join(inherited.map(id=>sql`${id}`),sql`, `)})` : sql``;
    const receipts=await db.execute<{folder_id:string;project_name:string;drive_file_id:string;mime_type:string;byte_size:number}>(sql`
      with image_version as (
        select v.id
        from public.package_versions v
        where v.package_id = ${packageId} and v.version <= ${displayed.version}
          and (v.id = ${displayed.id} or v.sheet_sync_status = 'synced' ${inheritedVersions})
          and exists (
            select 1 from public.package_image_versions r
            where r.package_version_id = v.id and r.market = ${market} and r.kind = ${kind}
              and r.uploaded_at is not null
          )
        order by v.version desc
        limit 1
      )
      select distinct on (folder_id, project_name) folder_id, project_name, drive_file_id, mime_type, byte_size
      from public.package_image_versions
      where package_version_id = (select id from image_version)
        and market = ${market} and kind = ${kind} and uploaded_at is not null
      order by folder_id, project_name, uploaded_at desc, id desc
      limit 2`);
    if (receipts.length!==1) return missing();
    const receipt=receipts[0];
    if (!["image/jpeg","image/png"].includes(receipt.mime_type) || receipt.byte_size>=packageImageMaxBytes ||
        packageImageDestination({id:target.storeId,name:target.name},market,receipt.project_name)!==receipt.folder_id ||
        !/^[a-zA-Z0-9_-]{1,180}$/.test(receipt.drive_file_id)) return missing();

    if (openUploadFolder) {
      return new Response(null, {
        status: 302,
        headers: {
          ...headers,
          "Referrer-Policy": "no-referrer",
          Location: "https://drive.google.com/drive/folders/" + encodeURIComponent(receipt.folder_id),
        },
      });
    }
    const token=await packageImageDriveToken();
    const response=await fetch(`https://www.googleapis.com/drive/v3/files/${receipt.drive_file_id}?alt=media&supportsAllDrives=true`,{
      headers:{Authorization:`Bearer ${token}`}, cache:"no-store", redirect:"error",
      signal:AbortSignal.any([request.signal,AbortSignal.timeout(6000)]),
    });
    if (!response.ok || response.headers.get("content-type")?.split(";")[0]!==receipt.mime_type) return missing();
    const image=await readImage(response,receipt.mime_type);
    return image ? new Response(image,{headers:{...headers,"Content-Type":receipt.mime_type}}) : unavailable();
  } catch {
    return missing();
  }
}
