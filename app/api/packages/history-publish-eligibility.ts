import {and,desc,eq,lt} from 'drizzle-orm';
import type {getDb} from '../../../db';
import {packagePrices,packageVersions} from '../../../db/schema';
import {publishedPackageIsExpired} from '../../package-lifecycle';

type DatabaseRead = Pick<Awaited<ReturnType<typeof getDb>>, 'select'>;
type PackageVersion = Pick<typeof packageVersions.$inferSelect, 'version'|'calculatorSettings'>;
type Price = typeof packagePrices.$inferSelect;

export async function pendingPackageVersionIsExpired(
  db: DatabaseRead, item: {id:string; status:string}, version: PackageVersion, prices: Price[], today: string,
) {
  // An ended version is a final History receipt and never reactivates the package.
  if (version.calculatorSettings?._packageEnded === true) return false;
  if (publishedPackageIsExpired(item.status, prices, version.calculatorSettings, today)) return true;
  if (item.status === 'draft' || item.status === 'review') return false;

  const [published] = await db.select().from(packageVersions).where(and(
    eq(packageVersions.packageId,item.id),eq(packageVersions.sheetSyncStatus,'synced'),
    lt(packageVersions.version,version.version),
  )).orderBy(desc(packageVersions.version)).limit(1);
  if (!published) return false;
  const publishedPrices = await db.select().from(packagePrices).where(eq(packagePrices.versionId,published.id));
  return publishedPackageIsExpired(item.status,publishedPrices,published.calculatorSettings,today);
}
