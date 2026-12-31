import "server-only";
import type { PackageItem } from "../../package-control";

type DateRange = [string, string];
type Snapshot = {
  normal: DateRange[];
  campaign: DateRange[];
  sets: { name: string; version: number; original: number; early: number; campaign: number; late: number }[];
};

const isDate = (date: unknown): date is string =>
  typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date));

function isRange(value: unknown): value is DateRange {
  return Array.isArray(value) && value.length === 2 && isDate(value[0]) && isDate(value[1]) && value[0] <= value[1];
}

export function readPackageReviewSamples(raw: string | undefined): PackageItem[] | null {
  if (!raw) return null;
  let snapshot: Snapshot;
  try {
    snapshot = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!Array.isArray(snapshot?.sets) || snapshot.sets.length !== 2
    || !Array.isArray(snapshot.normal) || snapshot.normal.length !== 2 || !snapshot.normal.every(isRange)
    || !Array.isArray(snapshot.campaign) || snapshot.campaign.length !== 6 || !snapshot.campaign.every(isRange)
    || snapshot.sets.some(set => !set || typeof set.name !== "string" || !Number.isSafeInteger(set.version)
      || ![set.original, set.early, set.campaign, set.late].every(value => typeof value === "number" && Number.isFinite(value) && value > 0))) {
    return null;
  }

  return snapshot.sets.map((set, index) => ({
    id: `review-cny-${index + 1}`,
    storeId: "review-zeero",
    storeName: "Zeero Skincare Official",
    packageSku: "",
    name: set.name,
    market: "MY",
    status: "active",
    version: set.version,
    durationType: "monthly",
    promotionType: "monthly",
    originalPrice: Math.round(set.original * 100),
    sellingPrice: Math.round(set.early * 100),
    effectiveFrom: snapshot.normal[0][0],
    effectiveTo: snapshot.normal[1][1],
    components: [],
    platforms: [],
    calculatorSettings: {
      _pricingMode: "split_normal",
      _normalMonthlyRule: {
        schema: 1, prices: { MY: {
          early: { originalPrice: set.original, sellingPrice: set.early },
          late: { originalPrice: set.original, sellingPrice: set.late },
        } },
      },
    },
    priceSchedules: [
      ...snapshot.normal.map(([effectiveFrom, effectiveTo]) => ({
        market: "MY" as const, priceType: "non_campaign" as const, promotionType: "monthly" as const,
        originalPrice: set.original, sellingPrice: set.early, effectiveFrom, effectiveTo,
      })),
      ...snapshot.campaign.map(([effectiveFrom, effectiveTo]) => ({
        market: "MY" as const, priceType: "campaign" as const, promotionType: "custom" as const,
        originalPrice: set.original, sellingPrice: set.campaign, effectiveFrom, effectiveTo,
      })),
    ],
  }));
}
