export type FakeSellerHistoryLink = {
  url: string;
  reportedOn: string | null;
  pendingDetails: boolean;
  reviewStatus: string | null;
  listingStatus: string | null;
};

export type FakeSellerHistoryCase = {
  caseId: string;
  brand: string;
  storeName: string | null;
  createdOn: string | null;
  status: string | null;
  observedOn: string | null;
  registrationNumbers: string[];
  links: FakeSellerHistoryLink[];
};

export function reportedListingApprovals(links: readonly Pick<FakeSellerHistoryLink, "reviewStatus">[]) {
  let approved = 0;
  let unknown = 0;
  for (const { reviewStatus } of links) {
    if (reviewStatus === "Approved") approved++;
    else if (reviewStatus !== "Rejected" && reviewStatus !== "Under Review" && reviewStatus !== "Pending") unknown++;
  }
  return {approved, unknown};
}

// The historical import predates tenant and store columns. Scope only these
// audited brands to the owning tenant and use exact canonical store IDs.
export const fakeSellerHistoryTenant = "j-packaging";
const historyOwners = [
  { brand: "Dr Smile", storeId: "shopee-dr-smile-whitening-by-ctg4u" },
  { brand: "MFormula", storeId: "shopee-mformula-official" },
  { brand: "Mizino", storeId: null },
  { brand: "Mizino Mix Enzyme", storeId: null },
  { brand: "Mizino Premium Chocolate SlimPro", storeId: null },
  { brand: "Moesie", storeId: "shopee-moesie-malaysia" },
  { brand: "Ninoko", storeId: "shopee-ninoko-official-store" },
  { brand: "Recovit", storeId: "shopee-naturelish-recovit-by-ctg4u" },
] as const;

export function fakeSellerHistoryScope(
  tenantId: string, role: string, requestedStore: string,
  allowedStores: ReadonlyMap<string, string>,
) {
  const scope = new Map<string, string | null>();
  if (tenantId !== fakeSellerHistoryTenant) return scope;
  const all = requestedStore === "all";
  for (const { brand, storeId } of historyOwners) {
    const storeName = storeId ? allowedStores.get(storeId) : undefined;
    if (storeName && (all || requestedStore === storeId)) scope.set(brand, storeName);
    if (!storeId && all && role === "superadmin") scope.set(brand, null);
  }
  return scope;
}

function shopeeListingUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.origin !== "https://shopee.com.my" || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function safeFakeSellerLink(value: string) {
  return shopeeListingUrl(value)?.href ?? null;
}

export function reportedListingIdentity(value: string) {
  const path = shopeeListingUrl(value)?.pathname;
  const match = path?.match(/-i\.(\d+)\.(\d+)\/?$/)
    ?? path?.match(/^\/product\/(\d+)\/(\d+)\/?$/);
  return match ? {shopId:match[1], productId:match[2]} : null;
}

export function reportedShop(value: string) {
  const id = reportedListingIdentity(value)?.shopId;
  return id ? { id, href: `https://shopee.com.my/shop/${id}` } : null;
}

export const fakeSellerBrandKey = (name: string) => name.trim().toLowerCase();

export type FakeSellerOwnership = { brand_name: string; store_id: string; canonical_url: string | null };

export function fakeSellerOwnerIndex(rows: FakeSellerOwnership[]) {
  const index = new Map<string, Set<string>>();
  const keyFor = (brand: string, url: string | null) => {
    const identity = url && reportedListingIdentity(url);
    return identity
      ? JSON.stringify([fakeSellerBrandKey(brand),identity.shopId,identity.productId])
      : fakeSellerBrandKey(brand);
  };
  for (const row of rows) {
    if (row.canonical_url !== null && !reportedListingIdentity(row.canonical_url)) continue;
    const key = keyFor(row.brand_name,row.canonical_url);
    const matches = index.get(key) ?? new Set();
    matches.add(row.store_id);
    index.set(key,matches);
  }
  return (brand: string, url: string): string | null | undefined => {
    const matches = index.get(keyFor(brand,url)) ?? index.get(keyFor(brand,null));
    if (!matches) return undefined;
    return matches.size === 1 ? [...matches][0] : null;
  };
}

export function reportedShops(links: FakeSellerHistoryLink[]) {
  const shops = new Map<string, { shop: ReturnType<typeof reportedShop>; count: number; results: Map<string, number> }>();
  for (const link of links) {
    const shop = reportedShop(link.url);
    const key = shop?.id ?? link.url;
    const group = shops.get(key) ?? {shop, count:0, results:new Map<string,number>()};
    const status = link.reviewStatus ?? (link.pendingDetails ? "Pending" : "Unavailable");
    group.count++;
    group.results.set(status,(group.results.get(status) ?? 0)+1);
    shops.set(key,group);
  }
  return [...shops].map(([key, group]) => ({key,...group}));
}

export function reportedSellerCount(links: readonly { url: string }[]) {
  const shops = new Set<string>();
  for (const { url } of links) {
    const shop = reportedShop(url);
    if (!shop) return null;
    shops.add(shop.id);
  }
  return shops.size;
}
