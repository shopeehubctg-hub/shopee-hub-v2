import { and, desc, eq, isNull } from "drizzle-orm";
import type { getDb } from "../../../db";
import { packageAuditLog, packagePlatformSkus, packagePrices, packages, packageVersions, stores } from "../../../db/schema";
import { isMarket, marketFromPlatform, marketMoney, priceMarket } from "../../markets";
import { canAccessStore } from "../../module-access";
import { marketToday, packageLifecycleStatus } from "../../package-lifecycle";
import { normalPeriodAmounts, readNormalMonthlyRule } from "../../pricing-periods";
import { readRecurringCampaign, type RecurringCampaignRule } from "../../recurring-campaign";

type Db = Awaited<ReturnType<typeof getDb>>;
type Membership = Parameters<typeof canAccessStore>[1];
type Adjustment = { expectedVersion?: unknown; market?: unknown; originalPrice?: unknown };

export function canAdjustOriginalPrice(role: unknown) {
  return role === "superadmin" || role === "manager";
}

function failure(error: string, status = 409) {
  return Response.json({ error }, { status });
}

export async function adjustOriginalPrice(db: Db, member: Membership, packageId: string, actor: string, request: Adjustment) {
  if (!canAdjustOriginalPrice(member.role)) return failure("Only Super Admins and Managers can edit Original Price.", 403);
  const { expectedVersion, market, originalPrice } = request;
  if (!Number.isSafeInteger(expectedVersion) || Number(expectedVersion) < 1)
    return failure("Refresh the package list before editing Original Price.", 400);
  if (!isMarket(market)) return failure("Choose a saved selling market.", 400);
  const units = typeof originalPrice === "string" && /^\d{1,8}(?:\.\d{1,2})?$/.test(originalPrice) ? Number(originalPrice) : NaN;
  if (!(units > 0 && units <= 10_000_000)) return failure("Enter a positive Original Price with up to two decimal places.", 400);
  const cents = Math.round(units * 100);

  return db.transaction(async tx => {
    const [item] = await tx.select().from(packages).where(and(
      eq(packages.id, packageId), eq(packages.tenantId, member.tenantId), isNull(packages.deletedAt),
    )).for("update").limit(1);
    if (!item || !await canAccessStore(tx, member, item.storeId)) return failure("Package not found or store access denied.", 404);
    if (item.status !== "active" && item.status !== "scheduled") return failure("Choose an active or scheduled package.");
    const [latest] = await tx.select().from(packageVersions).where(eq(packageVersions.packageId, item.id))
      .orderBy(desc(packageVersions.version)).limit(1);
    if (!latest) return failure("This package has no saved version.");
    const settings = latest.calculatorSettings;
    const receipt = settings?._packageOriginalPriceEdit as { previousVersion: number; actor: string; market: string; cents: number } | undefined;
    if (latest.version === Number(expectedVersion) + 1 && receipt && receipt.previousVersion === expectedVersion
      && receipt.actor === actor && receipt.market === market && receipt.cents === cents) {
      return { version: latest.version, needsSync: latest.sheetSyncStatus !== "synced" };
    }
    if (latest.version !== expectedVersion) return failure("This package changed. Refresh the package list and try again.");
    if (latest.sheetSyncStatus !== "synced") return failure("Finish syncing the latest package version before editing Original Price.");

    const [prices, listings, [store]] = await Promise.all([
      tx.select().from(packagePrices).where(and(eq(packagePrices.versionId, latest.id), eq(packagePrices.packageId, item.id))),
      tx.select().from(packagePlatformSkus).where(and(
        eq(packagePlatformSkus.versionId, latest.id), eq(packagePlatformSkus.packageId, item.id), eq(packagePlatformSkus.storeId, item.storeId),
      )),
      tx.select({ platform: stores.platform }).from(stores).where(and(eq(stores.id, item.storeId), eq(stores.tenantId, member.tenantId))).limit(1),
    ]);
    const marketOf = (row: typeof prices[number]) => priceMarket(row.market, row.currency);
    const selected = prices.filter(row => marketOf(row) === market);
    if (!selected.length) return failure("Choose a saved selling market.", 400);
    const markets = [...new Set(prices.map(marketOf))];
    const recurring = settings?._recurringCampaign;
    const recurringRule = readRecurringCampaign(recurring, markets);
    if (recurring != null && !recurringRule) return failure("The saved recurring Campaign prices could not be verified.");
    let normalRule;
    let status;
    try {
      normalRule = readNormalMonthlyRule(settings);
      status = packageLifecycleStatus(prices, settings, marketToday(marketFromPlatform(store?.platform)));
    } catch {
      return failure("The saved pricing periods could not be verified.");
    }
    if (normalRule && selected.some(row => row.priceType === "non_campaign") && !normalRule.prices[market])
      return failure("The saved Normal prices could not be verified.");
    if (!store || (status !== "active" && status !== "scheduled")) return failure("Choose an active or scheduled package.");

    const mirrored = [...normalPeriodAmounts(normalRule, market), ...(recurringRule?.events ?? []).flatMap(event => {
      const price = event.prices[market];
      return price ? [price] : [];
    })];
    const minimum = Math.max(...selected.map(row => row.sellingPrice), ...mirrored.map(price => Math.round(price.sellingPrice * 100)));
    if (cents < minimum) return failure(`Original Price must be at least ${marketMoney(minimum, market, true)}, the highest saved selling price in this market.`, 400);
    const previous = [...new Set([...selected.map(row => row.originalPrice), ...mirrored.map(price => Math.round(price.originalPrice * 100))])].sort((a, b) => a - b);
    if (previous.every(amount => amount === cents)) return { version: latest.version, needsSync: false, unchanged: true };

    const summary = `${market} Original Price · ${previous.map(amount => marketMoney(amount, market, true)).join(" / ")} → ${marketMoney(cents, market, true)}`;
    const nextSettings: Record<string, unknown> = {
      ...settings,
      _packageOriginalPriceEdit: { previousVersion: latest.version, actor, market, cents },
      _packageHistorySummary: { schema: 1, summary },
    };
    const normal = normalRule?.prices[market];
    if (normalRule && normal) nextSettings._normalMonthlyRule = { ...normalRule, prices: {
      ...normalRule.prices, [market]: { ...normal, early: { ...normal.early, originalPrice: units }, late: { ...normal.late, originalPrice: units } },
    } };
    if (recurringRule) {
      const saved = recurring as RecurringCampaignRule;
      nextSettings._recurringCampaign = { ...saved, events: saved.events.map(event => ({
        ...event, prices: { ...event.prices, [market]: { ...event.prices[market], originalPrice: units } },
      })) };
    }
    const evidence = settings?._pricingEvidence as { finalPrices?: unknown } | undefined;
    if (Array.isArray(evidence?.finalPrices)) {
      nextSettings._pricingEvidence = { ...evidence, finalPrices: evidence.finalPrices.map(row =>
        row?.market === market ? { ...row, originalPrice: units } : row,
      ) };
    }

    const version = latest.version + 1;
    const versionId = crypto.randomUUID();
    await tx.insert(packageVersions).values({
      id: versionId, packageId, version, components: latest.components, changeNote: summary,
      addedComponents: [], removedComponents: [],
      calculatorSettings: nextSettings, promotionType: latest.promotionType, sheetSyncStatus: "pending",
      effectiveFrom: latest.effectiveFrom, effectiveTo: latest.effectiveTo, createdBy: actor,
    });
    await tx.insert(packagePrices).values(prices.map(({ id, versionId: previousId, createdAt, ...row }) => ({
      ...row, id: crypto.randomUUID(), versionId, createdBy: actor,
      originalPrice: priceMarket(row.market, row.currency) === market ? cents : row.originalPrice,
    })));
    if (listings.length) await tx.insert(packagePlatformSkus).values(listings.map(({ id, versionId: previousId, createdAt, ...row }) => ({
      ...row, id: crypto.randomUUID(), versionId,
    })));
    await tx.insert(packageAuditLog).values({ packageId, action: "original_price_updated", detail: `Version ${version}: ${summary}`, actor });
    return { version, needsSync: true };
  });
}
