import { createHash } from "node:crypto";
import { packageThumbnail } from "./package-thumbnail";
import { packageDriveFolderStatus, packageDriveOrigin, packageDriveOwner, packageDriveTenant, packageDriveUploadsEnabled, packageImageDriveToken, uploadPackageImage } from "../image-drive";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { customerUsers, packagePlatformSkus, packagePrices, packages, packageVersions, stores } from "../../../../db/schema";
import { getChatGPTUser } from "../../../chatgpt-auth";
import { canAccessModule, canAccessStore } from "../../../module-access";
import { canOpenDashboardUpload } from "../../../package-folder-shortcut";
import { packageImageExtensions, packageImageIssue, packageImageMaxBytes } from "../../../package-image-validation";
import { packageImageDestination, packageImageDestinations } from "../../../package-image-destination";
import { draftExpiredVersion, readRestoreDraft } from "../../../package-restore";

import { marketDate, priceMarket } from "../../../markets";
import { bulkImageIdentity, imageListingKey, matchNamedPackageImage, packageImageMarkets, packageImageName, packageMainImageDate, packageMainImageName } from "../../../package-image-markets";

const requestLimit = 2 * packageImageMaxBytes + 100_000;

function folderError(status: Awaited<ReturnType<typeof packageDriveFolderStatus>>, project: string) {
  if (status === "unavailable") return "Google Drive is temporarily unavailable. Try again.";
  if (status === "invalid_folder") return `${project}: The Dashboard Upload folder is unavailable. Ask your Dashboard administrator to check the project setup.`;
  return `${project}: Google Drive access is required for its Dashboard Upload folder. Ask your Dashboard administrator to connect it.`;
}

async function checkImageFolders(request: Request, db: Awaited<ReturnType<typeof getDb>>, membership: typeof customerUsers.$inferSelect) {
  const raw = await request.text();
  if (raw.length > 4096) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  if (!body || typeof body.storeId !== "string" || !Array.isArray(body.destinations) ||
      !body.destinations.length || body.destinations.length > 4) {
    return new Response(null, { status: 400 });
  }

  const [store] = await db.select().from(stores)
    .where(and(eq(stores.id, body.storeId), eq(stores.tenantId, membership.tenantId))).limit(1);
  if (!store || store.serviceStatus !== "active" || !await canAccessStore(db, membership, store.id)) {
    return new Response(null, { status: 404 });
  }

  const folders = new Map<string, string>();
  for (const destination of body.destinations) {
    if (!destination || typeof destination.project !== "string" ||
        (destination.market !== "MY" && destination.market !== "SG")) {
      return new Response(null, { status: 400 });
    }
    const folder = packageImageDestination(store, destination.market, destination.project || undefined);
    if (!folder) return Response.json({ error: `${store.name}: Choose a project with a configured Dashboard Upload folder.` }, { status: 422 });
    folders.set(folder, destination.project || store.name);
  }

  try {
    const token = await packageImageDriveToken();
    const checks = await Promise.all([...folders].map(async ([folder, project]) => ({
      project, status: await packageDriveFolderStatus(token, folder),
    } as const)));
    const issues = checks.filter(check => check.status !== "writable").map(check => folderError(check.status, check.project));
    if (issues.length) return Response.json({ error: issues.join(" ") }, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    return Response.json({ error: "Google Drive could not be checked. Try again or ask your Dashboard administrator to check the Drive connection." }, { status: 503 });
  }
}

export async function GET(request: Request) {
  if (new URL(request.url).origin !== packageDriveOrigin()) return new Response(null, { status: 404 });
  const user = await getChatGPTUser();
  const query = new URL(request.url).searchParams;
  const thumbnail = query.get("thumbnail");
  if (thumbnail!==null) return packageThumbnail(request,user?.email,thumbnail,query);
  const selectedStore = query.get("openFolder");
  if (selectedStore !== null) {
    const headers = {"Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer"};
    const unavailable = () => new Response("Dashboard Upload folder unavailable.", {status:404, headers});
    const project = query.get("project");
    if (!user || !packageDriveUploadsEnabled() || !selectedStore || selectedStore.length > 200 ||
        selectedStore === "all" || !project || project.length > 160) return unavailable();
    const db = await getDb();
    const [member] = await db.select().from(customerUsers).where(eq(customerUsers.email,user.email.toLowerCase())).limit(1);
    if (!member || !canOpenDashboardUpload(member) || member.tenantId !== packageDriveTenant ||
        !await canAccessModule(db,member,"packages") || !await canAccessStore(db,member,selectedStore)) return unavailable();
    const [store] = await db.select({id:stores.id,name:stores.name}).from(stores)
      .where(and(eq(stores.id,selectedStore),eq(stores.tenantId,member.tenantId))).limit(1);
    const destination = store && packageImageDestinations(store).find(folder => folder.project === project);
    return destination
      ? new Response(null,{status:302,headers:{...headers,Location:"https://drive.google.com/drive/folders/"+encodeURIComponent(destination.folder)}})
      : unavailable();
  }
  if (user?.email.toLowerCase() !== packageDriveOwner) {
    return new Response(null, { status: 404 });
  }
  const db = await getDb();
  const [membership] = await db.select().from(customerUsers)
    .where(eq(customerUsers.email, user.email.toLowerCase())).limit(1);
  if (!membership?.active || membership.role !== "superadmin" || membership.tenantId !== packageDriveTenant || !await canAccessModule(db, membership, "packages")) {
    return new Response(null, { status: 403 });
  }
  try {
    const [storage] = await db.execute<{ writable: boolean }>(sql`
      select has_table_privilege(current_user, 'public.package_image_versions', 'INSERT')
        and has_table_privilege(current_user, 'public.package_image_versions', 'UPDATE')
        and has_table_privilege(current_user, 'public.package_image_versions', 'SELECT') as writable
    `);
    const token = await packageImageDriveToken();
    const destinations = await Promise.all(packageImageDestinations().map(async ({ project, folder }) => ({
      project, folder, status: await packageDriveFolderStatus(token, folder),
    })));
    return Response.json({ tokenRefresh: "ok", databaseWriteAccess: storage?.writable === true, destinations },
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Drive diagnostics could not complete." },
      { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function HEAD(request: Request) {
  if (!packageDriveUploadsEnabled() || new URL(request.url).origin !== packageDriveOrigin()) {
    return new Response(null, { status: 404 });
  }
  const user = await getChatGPTUser();
  if (!user) return new Response(null, { status: 401 });
  const db = await getDb();
  const [membership] = await db.select().from(customerUsers)
    .where(eq(customerUsers.email, user.email.toLowerCase())).limit(1);
  if (!membership?.active || membership.tenantId !== packageDriveTenant || !await canAccessModule(db, membership, "packages")) {
    return new Response(null, { status: 403 });
  }
  try {
    await packageImageDriveToken();
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!packageDriveUploadsEnabled() || new URL(request.url).origin !== packageDriveOrigin()) {
    return new Response(null, { status: 404 });
  }
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const user = await getChatGPTUser();
  if (!user) return new Response(null, { status: 401 });

  const db = await getDb();
  const [membership] = await db.select().from(customerUsers)
    .where(eq(customerUsers.email, user.email.toLowerCase())).limit(1);
  if (!membership?.active || membership.tenantId !== packageDriveTenant || !await canAccessModule(db, membership, "packages")) {
    return new Response(null, { status: 403 });
  }
  const length = Number(request.headers.get("content-length"));
  if (new URL(request.url).searchParams.has("readiness")) {
    if (length > 4096) return new Response(null, { status: 413 });
    return checkImageFolders(request, db, membership);
  }
  if (length > requestLimit) return Response.json({ error: "Each image must be under 2 MB." }, { status: 413 });
  const form = await request.formData().catch(() => null);
  const packageId = form?.get("packageId");
  const version = Number(form?.get("version"));
  const project = form?.get("project");
  const requiresCurrent = form?.get("existing") === "1";
  const selectedSku = form?.get("listingSku");
  if (selectedSku !== null && selectedSku !== undefined && typeof selectedSku !== "string") {
    return Response.json({ error: "Choose a valid Listing SKU." }, { status: 400 });
  }
  if (typeof packageId !== "string" || !Number.isSafeInteger(version) || version < 1 || typeof project !== "string") {
    return new Response(null, { status: 400 });
  }

  const [row] = await db.select({ package: packages, store: stores, version: packageVersions })
    .from(packages)
    .innerJoin(stores, and(eq(stores.id, packages.storeId), eq(stores.tenantId, packages.tenantId)))
    .innerJoin(packageVersions, and(eq(packageVersions.packageId, packages.id), eq(packageVersions.version, version)))
    .where(and(eq(packages.id, packageId), eq(packages.tenantId, membership.tenantId), isNull(packages.deletedAt))).limit(1);
  if (!row || row.store.serviceStatus !== "active" || !await canAccessStore(db, membership, row.store.id)) {
    return new Response(null, { status: 404 });
  }
  if (row.package.status === "draft" || row.package.status === "expired") {
    const [latest] = await db.select({settings:packageVersions.calculatorSettings}).from(packageVersions)
      .where(eq(packageVersions.packageId,packageId)).orderBy(desc(packageVersions.version)).limit(1);
    if(row.package.status==="expired" && draftExpiredVersion(latest?.settings))
      return Response.json({error:"Restore this package to Draft before changing its images."},{status:409});
    if (row.package.status==="draft" && readRestoreDraft(latest?.settings))
      return Response.json({error:"Images are locked on restored drafts."},{status:409});
  }
  const prices = await db.selectDistinct({ market: packagePrices.market, currency: packagePrices.currency })
    .from(packagePrices)
    .where(and(eq(packagePrices.packageId, row.package.id), eq(packagePrices.versionId, row.version.id)));
  const markets = packageImageMarkets(prices.map(price => priceMarket(price.market, price.currency)));
  const requestedMarket = form?.get("market") ?? markets[0];
  const market = markets.find(value => value === requestedMarket);
  if (!market) return Response.json({ error: "Choose an image market on this package version." }, { status: 422 });
  const folder = packageImageDestination(row.store, market, project || undefined);
  if (!folder) return Response.json({ error: "Media Resources is not configured for this project." }, { status: 422 });

  const listings = await db.select({ sku: packagePlatformSkus.packageSku, platform: packagePlatformSkus.platform })
    .from(packagePlatformSkus).where(and(eq(packagePlatformSkus.packageId, row.package.id),
      eq(packagePlatformSkus.versionId, row.version.id), eq(packagePlatformSkus.storeId, row.store.id)));
  const skuOrder = { Shopee: 0, Lazada: 1, "TikTok Shop": 2 } as const;
  listings.sort((a, b) => skuOrder[a.platform] - skuOrder[b.platform] || a.sku.localeCompare(b.sku));
  const findSku = (value: string) => listings.find(listing => imageListingKey(listing.sku) === imageListingKey(value))?.sku;
  if (selectedSku && !findSku(selectedSku)) {
    return Response.json({ error: "The selected SKU changed. Reload the list and match the image again." }, { status: 409 });
  }
  const metadata = row.version.calculatorSettings?._packageMetadata;
  const packageName = metadata && typeof metadata === "object" && "name" in metadata &&
    typeof metadata.name === "string" && metadata.name.trim() ? metadata.name : row.package.name;
  const uploadDate = marketDate("MY");
  const filenameMarket = markets.length === 2 ? market : "MY";
  const listingSkus = listings.map(listing => listing.sku);
  const files: { kind: "main" | "package"; image: File; name: string }[] = [];
  for (const kind of ["main", "package"] as const) {
    const image = form?.get(kind);
    if (image == null) continue;
    if (typeof image === "string") return Response.json({ error: "Choose an image file." }, { status: 400 });
    const issue = await packageImageIssue(image).catch(() => "The image could not be read.");
    if (issue) return Response.json({ error: issue }, { status: image.size >= packageImageMaxBytes ? 413 : 400 });
    const extension = packageImageExtensions[image.type as keyof typeof packageImageExtensions];
    if (kind === "main") {
      const date = packageMainImageDate(image.name) ?? marketDate(market);
      files.push({ kind, image, name: packageMainImageName(date, extension, filenameMarket) });
      continue;
    }
    const sku = findSku(selectedSku || bulkImageIdentity(image.name, kind, false).identifier)
      ?? matchNamedPackageImage(image.name, packageName, listingSkus)?.sku
      ?? listingSkus[0];
    if (!sku) return Response.json({ error: "This package version has no Listing SKU." }, { status: 422 });
    files.push({ kind, image, name: packageImageName(packageName, sku, uploadDate, row.version.version, extension, market) });
  }
  if (!files.length) return new Response(null, { status: 400 });
  try {
    const token = await packageImageDriveToken();
    const folderStatus = await packageDriveFolderStatus(token, folder);
    if (folderStatus !== "writable") {
      return Response.json({ error: folderError(folderStatus, project || row.store.name) }, { status: 503 });
    }
    const saved: { kind: "main" | "package"; name: string; fileId: string }[] = [];
    for (const { kind, image, name } of files) {
      const hash = createHash("sha256").update(Buffer.from(await image.arrayBuffer())).digest("hex");
      const idsResponse = await fetch("https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive", {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      const ids = await idsResponse.json();
      const generatedId = ids.ids?.[0];
      if (!idsResponse.ok || typeof generatedId !== "string") throw new Error("Drive ID reservation failed");

      type ImageReservation = {drive_file_id: string; file_name: string; uploaded_at: string | null};
      const reservation = sql`
        insert into public.package_image_versions
          (package_version_id, market, kind, folder_id, project_name, sha256, drive_file_id, file_name, mime_type, byte_size, actor)
        values (${row.version.id}, ${market}, ${kind}, ${folder}, ${project}, ${hash}, ${generatedId}, ${name}, ${image.type}, ${image.size}, ${user.email})
        on conflict (package_version_id, market, kind, folder_id, sha256) do update
          set drive_file_id = package_image_versions.drive_file_id
        returning drive_file_id, file_name, uploaded_at
      `;
      const reserve = async (connection: Pick<typeof db, "execute">): Promise<ImageReservation | undefined> =>
        (await connection.execute<ImageReservation>(reservation))[0];
      const record: ImageReservation | undefined = await db.transaction(async (tx): Promise<ImageReservation | undefined> => {
        const [current] = await tx.execute<{id: string;status:string}>(sql`
          select id, status from public.packages where id = ${row.package.id} and tenant_id = ${membership.tenantId}
            and store_id = ${row.store.id} and deleted_at is null for update
        `);
        if (!current) return undefined;
        if (!requiresCurrent && !["draft","expired"].includes(current.status)) return reserve(tx);
        const [latest] = await tx.execute<{id: string;settings:Record<string,unknown>|null}>(sql`
          select id, calculator_settings as settings
          from public.package_versions where package_id = ${row.package.id} order by version desc limit 1
        `);
        if (current.status === "draft" && readRestoreDraft(latest?.settings)) return undefined;
        if (current.status === "expired" && draftExpiredVersion(latest?.settings)) return undefined;
        if (!requiresCurrent) return reserve(tx);
        if (latest?.id !== row.version.id) {
          const previous: ImageReservation[] = await tx.execute<ImageReservation>(sql`
            select drive_file_id, file_name, uploaded_at from public.package_image_versions
            where package_version_id = ${row.version.id} and market = ${market} and kind = ${kind}
              and folder_id = ${folder} and sha256 = ${hash}
          `);
          return previous[0];
        }
        if (selectedSku) {
          const [listing] = await tx.execute<{sku: string}>(sql`
            select package_sku as sku from public.package_platform_skus
            where package_id = ${row.package.id} and version_id = ${row.version.id}
              and store_id = ${row.store.id} and package_sku = ${findSku(selectedSku)}
            limit 1
          `);
          if (!listing) return undefined;
        }
        return reserve(tx);
      });
      if (!record) {
        return Response.json({ error: "The saved package version changed. Reload the list and match the image again." }, { status: 409 });
      }
      if (!record.uploaded_at) {
        try {
          await uploadPackageImage(token, folder, record.file_name, image, record.drive_file_id);
        } catch {
          const existing = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(record.drive_file_id)}?fields=id,name,parents,trashed&supportsAllDrives=true`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(10000),
          });
          const file = await existing.json();
          if (!existing.ok || file.trashed || file.id !== record.drive_file_id ||
              file.name !== record.file_name || !file.parents?.includes(folder)) throw new Error("Drive verification failed");
        }
        await db.execute(sql`update public.package_image_versions set uploaded_at = coalesce(uploaded_at, now())
          where drive_file_id = ${record.drive_file_id}`);
      }
      saved.push({ kind, name: record.file_name, fileId: record.drive_file_id });
    }
    return Response.json({ images: saved });
  } catch {
    return Response.json({ error: "Image upload could not be confirmed. Retry the same images." }, { status: 503 });
  }
}
