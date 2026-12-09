import {and,eq,isNull} from 'drizzle-orm';
import type {getDb} from '../../../db';
import {packages,packagePlatformSkus} from '../../../db/schema';

type DatabaseRead = Pick<Awaited<ReturnType<typeof getDb>>, 'select'>;

export async function listingSkuConflict(
  db: DatabaseRead, storeId: string, lines: {platform:string;packageSku:string}[], exceptPackageId?: string,
) {
  const existing = await db.select({id:packages.id}).from(packages).where(and(
    eq(packages.storeId,storeId),eq(packages.packageSku,lines[0].packageSku),
    isNull(packages.deletedAt),
  )).limit(1);
  if (existing.some(row => row.id !== exceptPackageId)) return `Listing SKU ${lines[0].packageSku} is already used in this store. Enter a new SKU.`;
  for (const line of lines) {
    const matches = await db.select({packageId:packagePlatformSkus.packageId}).from(packagePlatformSkus)
      .innerJoin(packages,eq(packages.id,packagePlatformSkus.packageId)).where(and(
        eq(packagePlatformSkus.storeId,storeId),
        eq(packagePlatformSkus.platform,line.platform as typeof packagePlatformSkus.$inferSelect.platform),
        eq(packagePlatformSkus.packageSku,line.packageSku),isNull(packages.deletedAt),
      ));
    if (matches.some(row=>row.packageId!==exceptPackageId)) return `${line.platform} listing SKU ${line.packageSku} is already used in this store. Enter a new SKU.`;
  }
  return null;
}
