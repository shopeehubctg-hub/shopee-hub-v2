export const brandIpStatuses = ["Approved", "Partially Approved", "Rejected", "Under Review", "Withdrawn"] as const;
type BrandIpStatus = typeof brandIpStatuses[number];

export type BrandIpCaseInput = {
  caseId: string;
  storeId: string;
  brand: string;
  project: string;
  registrationNo: string;
  createdAt: string;
  updatedAt: string;
  status: BrandIpStatus;
  sellerCount: number;
  listingCount: number;
  approvedListings: number;
  rejectedListings: number;
};

const keys = new Set([
  "caseId", "storeId", "brand", "project", "registrationNo", "createdAt", "updatedAt",
  "status", "sellerCount", "listingCount", "approvedListings", "rejectedListings",
]);
const statuses = new Set<string>(brandIpStatuses);
const malaysiaTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/;
const isName = (value: unknown) => typeof value === "string" && value === value.trim()
  && value.length > 0 && value.length <= 100 && !/[\x00-\x1f\x7f]/.test(value);
const isCount = (value: unknown, min: number, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !malaysiaTimestamp.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time + 8 * 3600000).toISOString().slice(0, 19) === value.slice(0, 19);
}

function isCase(value: unknown): value is BrandIpCaseInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.size || Object.keys(row).some(key => !keys.has(key))) return false;
  if (typeof row.caseId !== "string" || !/^\d{1,32}$/.test(row.caseId)
    || typeof row.storeId !== "string" || !/^[a-z0-9][a-z0-9-]{0,199}$/.test(row.storeId)
    || !isName(row.brand) || !isName(row.project)
    || typeof row.registrationNo !== "string" || !/^[A-Z0-9][A-Z0-9 -]{0,39}$/.test(row.registrationNo)
    || typeof row.status !== "string" || !statuses.has(row.status)
    || !isTimestamp(row.createdAt) || !isTimestamp(row.updatedAt) || row.updatedAt < row.createdAt) return false;
  const { listingCount, sellerCount, approvedListings, rejectedListings } = row;
  return typeof listingCount === "number" && isCount(listingCount, 1, 1000)
    && isCount(sellerCount, 1, listingCount)
    && typeof approvedListings === "number" && isCount(approvedListings, 0, listingCount)
    && typeof rejectedListings === "number" && isCount(rejectedListings, 0, listingCount)
    && approvedListings + rejectedListings <= listingCount;
}

export function parseBrandIpCaseBatch(value: unknown): BrandIpCaseInput[] | null {
  if (!value || typeof value !== "object" || !("cases" in value) || Object.keys(value).length !== 1
    || !Array.isArray(value.cases) || !value.cases.length || value.cases.length > 200
    || !value.cases.every(isCase)) return null;
  const cases = value.cases as BrandIpCaseInput[];
  return new Set(cases.map(row => row.caseId)).size === cases.length ? cases : null;
}
