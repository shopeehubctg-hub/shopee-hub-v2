export type FakeSellerHistoryLink = {
  url: string;
  reportedOn: string | null;
  pendingDetails: boolean;
  reviewStatus: string | null;
  listingStatus: string | null;
  shopName: string | null;
  shopId: string | null;
  productId: string | null;
  appeal?: ReportedAppeal;
  laterCaseIds?: string[];
  earlierRejectedCaseIds?: string[];
  resubmissionMatchable?: boolean;
};

export type ReportedAppeal = "success" | "resubmitted";

type AppealAttempt = {
  caseId: string;
  storeId: string;
  brand: string;
  brandIpId: string;
  createdOn: string;
  link: FakeSellerHistoryLink;
};

export function markReportedAppeals(attempts: readonly AppealAttempt[]) {
  const listings=new Map<string,AppealAttempt[]>();
  for(const attempt of attempts) {
    const {shopId,productId}=attempt.link;
    if(!shopId||!productId||!attempt.brandIpId) continue;
    const key=JSON.stringify([attempt.storeId,fakeSellerBrandKey(attempt.brand),attempt.brandIpId,shopId,productId]);
    const group=listings.get(key)??[];
    group.push(attempt);
    listings.set(key,group);
  }
  for(const group of listings.values()) {
    group.sort((a,b)=>a.createdOn.localeCompare(b.createdOn));
    let rejections:AppealAttempt[]=[];
    for(const attempt of group) {
      const earlier=rejections.filter(rejection=>rejection.createdOn<attempt.createdOn && rejection.caseId!==attempt.caseId);
      if(earlier.length) {
        const result=attempt.link.reviewStatus==="Approved" ? "success" : "resubmitted";
        attempt.link.appeal=result;
        attempt.link.earlierRejectedCaseIds=[...new Set(earlier.map(rejection=>rejection.caseId))];
        for(const rejection of earlier) {
          rejection.link.appeal=result;
          const caseIds=rejection.link.laterCaseIds??(rejection.link.laterCaseIds=[]);
          if(!caseIds.includes(attempt.caseId))caseIds.push(attempt.caseId);
        }
        if(result==="success") rejections=rejections.filter(rejection=>!earlier.includes(rejection));
      }
      if(attempt.link.reviewStatus==="Rejected") rejections.push(attempt);
    }
  }
}

export function caseResubmissions(links: readonly FakeSellerHistoryLink[]) {
  const earlier = new Set<string>();
  const later = new Set<string>();
  const resubmittedListings = new Set<string>();
  for (const link of links) {
    for (const id of link.earlierRejectedCaseIds ?? []) earlier.add(id);
    if (link.reviewStatus !== "Rejected" || !link.laterCaseIds?.length) continue;
    resubmittedListings.add(JSON.stringify([link.shopId, link.productId]));
    for (const id of link.laterCaseIds) later.add(id);
  }
  return {resubmittedListings:resubmittedListings.size, earlier:[...earlier], later:[...later]};
}

export function caseResubmissionRatio(links: readonly FakeSellerHistoryLink[], rejected: number, unknown: number,
  resubmitted: number): {label: string; description: string; note?: string} {
  const rejectedLinks = links.filter(link => link.reviewStatus === "Rejected");
  if (resubmitted > rejected || rejectedLinks.length > rejected) {
    return { label: "—", description: "Listing decisions and case totals disagree" };
  }
  if (!rejected) {
    return { label: "—", description: unknown ? "Rejected listing count unavailable" : "No rejected listings" };
  }

  const matchableListings = new Set(rejectedLinks.filter(link => link.resubmissionMatchable)
    .map(link => JSON.stringify([link.shopId, link.productId])));
  const complete = !unknown && matchableListings.size === rejected;
  if (!complete && !resubmitted) {
    return { label: `— / ${rejected}`, description: `Resubmission details unavailable for ${rejected} confirmed rejected listings` };
  }
  return {
    label: `${resubmitted} / ${rejected}`,
    description: `${resubmitted} of ${rejected} rejected listings matched to later reports in the available Shopee records${complete ? "" : ". Some listing evidence is unavailable."}`,
    note: complete ? undefined : "Confirmed Matches",
  };
}

export type FakeSellerRegistration = {number: string; mark: string; expiresOn: string | null};

export type FakeSellerHistoryCase = {
  caseId: string;
  brand: string;
  storeName: string | null;
  createdOn: string | null;
  status: string | null;
  observedOn: string | null;
  registrations: FakeSellerRegistration[];
  links: FakeSellerHistoryLink[];
  storeId?: string | null;
  summary?: { sellers: number; listings: number; approved: number; rejected: number };
};

export type BrandIpCaseSummary = Omit<FakeSellerHistoryCase, "links" | "storeName" | "storeId"> & { storeId: string };

// An imported Case ID has a canonical store owner. Retain legacy listing evidence
// only when it belongs to that same store and is already visible to the viewer.
export function mergeBrandIpCaseSummaries(legacy: FakeSellerHistoryCase[], summaries: BrandIpCaseSummary[],
  visibleStores: ReadonlyMap<string, string>) {
  const importedIds = new Set(summaries.map(item => item.caseId));
  const legacyByCase = new Map(legacy.map(item => [JSON.stringify([item.caseId, item.storeId]), item]));
  const summariesInScope = summaries.flatMap(item => {
    const storeName = visibleStores.get(item.storeId);
    if (storeName === undefined) return [];
    const links = legacyByCase.get(JSON.stringify([item.caseId, item.storeId]))?.links ?? [];
    return [{ ...item, storeName, links }];
  });
  return [...legacy.filter(item => !importedIds.has(item.caseId)), ...summariesInScope].sort((a,b) =>
    (b.createdOn ?? "").localeCompare(a.createdOn ?? "") || b.caseId.localeCompare(a.caseId, undefined, { numeric: true }));
}

export function caseReportCounts(item: FakeSellerHistoryCase) {
  if (item.summary) return { ...item.summary, unknown: 0 };
  return { sellers: reportedSellerCount(item.links), listings: item.links.length, ...reportedListingApprovals(item.links) };
}

export function reportCaseOutcomeCounts(cases: readonly Pick<FakeSellerHistoryCase, "status">[]) {
  const byStatus = new Map<string, number>();
  for (const { status } of cases) {
    if (status) byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
  }
  const approvedOrPartial = (byStatus.get("Approved") ?? 0) + (byStatus.get("Partially Approved") ?? 0);
  const decided = approvedOrPartial + (byStatus.get("Rejected") ?? 0);
  return { byStatus, submitted: cases.length, decided, approvedOrPartial };
}

export function reportListingTotals(cases: readonly FakeSellerHistoryCase[]) {
  let reported = 0;
  let approved = 0;
  let rejected = 0;
  for (const item of cases) {
    const counts = caseReportCounts(item);
    if (![counts.listings, counts.approved, counts.rejected].every(count => Number.isSafeInteger(count) && count >= 0)
      || counts.approved + counts.rejected > counts.listings) return null;
    reported += counts.listings;
    approved += counts.approved;
    rejected += counts.rejected;
  }
  return { reported, approved, rejected, underReview: reported - approved - rejected };
}

export type ReportListingTotals = NonNullable<ReturnType<typeof reportListingTotals>>;
export const reportWeekMilliseconds = 7 * 86_400_000;

export function fakeSellerAnnualCases(cases: readonly FakeSellerHistoryCase[], year: string) {
  const annual = cases.filter(item => item.createdOn?.slice(0, 4) === year);
  const dates = annual.flatMap(item => item.createdOn ? [item.createdOn] : []).sort();
  return { cases: annual, first: dates.at(0), last: dates.at(-1) };
}

export function reportListingProgress(cases: readonly FakeSellerHistoryCase[]) {
  const byWeek = new Map<number | null, FakeSellerHistoryCase[]>();
  for (const item of cases) {
    // The source is a Malaysia calendar date. UTC here represents that calendar day,
    // so the weekday stays the same in every viewer's time zone.
    const date = new Date((item.createdOn ?? "") + "T00:00:00Z");
    const week = Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === item.createdOn
      ? date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7) : null;
    const group = byWeek.get(week) ?? [];
    group.push(item);
    byWeek.set(week, group);
  }

  const totals = { reported: 0, approved: 0, rejected: 0, underReview: 0 };
  const weeks: Array<ReportListingTotals & { week: number }> = [];
  let undated = { ...totals };
  for (const [week, group] of byWeek) {
    const counts = reportListingTotals(group);
    if (!counts) return null;
    totals.reported += counts.reported;
    totals.approved += counts.approved;
    totals.rejected += counts.rejected;
    totals.underReview += counts.underReview;
    if (week === null) undated = counts;
    else weeks.push({ week, ...counts });
  }
  return { totals, weeks: weeks.sort((a, b) => a.week - b.week), undated };
}

export function reportedListingApprovals(links: readonly Pick<FakeSellerHistoryLink, "reviewStatus">[]) {
  let approved = 0;
  let rejected = 0;
  let unknown = 0;
  for (const { reviewStatus } of links) {
    if (reviewStatus === "Approved") approved++;
    else if (reviewStatus === "Rejected") rejected++;
    else if (reviewStatus !== "Under Review" && reviewStatus !== "Pending") unknown++;
  }
  return {approved, rejected, unknown};
}

export function trademarkExpiry(expiresOn: string, today: string) {
  const [year,month,day] = expiresOn.split("-").map(Number);
  const lastDayInPreviousMonth = new Date(Date.UTC(year,month-1,0)).getUTCDate();
  const warningFrom = new Date(Date.UTC(year,month-2,Math.min(day,lastDayInPreviousMonth))).toISOString().slice(0,10);
  const days = (Date.parse(expiresOn) - Date.parse(today)) / 86_400_000;
  return {days, status:days < 0 ? "expired" : days === 0 ? "today" : today >= warningFrom ? "soon" : "scheduled"};
}

export function trademarkExpiryOverview(registrations: readonly FakeSellerRegistration[], today: string) {
  const dates = registrations.flatMap(reg => reg.expiresOn
    ? [{...reg,expiresOn:reg.expiresOn,...trademarkExpiry(reg.expiresOn,today)}] : [])
    .sort((a,b) => a.expiresOn.localeCompare(b.expiresOn));
  return {
    dates,
    next: dates.find(reg => reg.status !== "expired"),
    alerts: dates.filter(reg => reg.status !== "scheduled"),
  };
}

export function reportedListingsCsv(caseId: string, links: readonly FakeSellerHistoryLink[]) {
  return reportedCasesCsv([{caseId,links}]);
}

export function reportedCasesCsv(cases: readonly {caseId:string;links:readonly FakeSellerHistoryLink[]}[]) {
  const rows = [["Case ID","Shop Name","Shop ID","Product ID","Listing Link","Shop Link","Review Status"]];
  for (const {caseId,links} of cases) for (const link of links) {
    const shop = reportedShop(link.url);
    rows.push([caseId,link.shopName ?? "",link.shopId ?? "",link.productId ?? "",
      safeFakeSellerLink(link.url) ?? "",shop?.href ?? "",link.reviewStatus ?? ""]);
  }
  return "\uFEFF" + rows.map(row=>row.map(value=>{
    const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"','""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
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

export function findFakeSellerCases(cases: readonly FakeSellerHistoryCase[], filters: {
  from: string; to: string; status: string; query: string;
}) {
  const { from, to, status } = filters;
  const query = filters.query.trim();
  const text = query.replace(/^#(?=\d)/, "").toLowerCase();
  const urlInput = /^shopee\.com\.my\//i.test(query) ? "https://" + query : query;
  const listingUrl = safeFakeSellerLink(urlInput);
  const identity = listingUrl ? reportedListingIdentity(listingUrl) : null;
  const results = cases.flatMap(item => {
    if (status && item.status !== status) return [];
    if ((from || to) && !item.createdOn) return [];
    if (item.createdOn && ((from && item.createdOn < from) || (to && item.createdOn > to))) return [];
    if (listingUrl) {
      const links = item.links.filter(link => {
        if (safeFakeSellerLink(link.url) === listingUrl) return true;
        const candidate = identity && reportedListingIdentity(link.url);
        return candidate && candidate.shopId === identity.shopId && candidate.productId === identity.productId;
      });
      return links.length ? [{ item, links }] : [];
    }
    const label = [item.caseId, item.brand, item.storeName ?? ""].join(" ").toLowerCase();
    return label.includes(text) ? [{ item, links: item.links }] : [];
  });
  return { results, listingSearch: listingUrl !== null };
}

export function reportedShop(value: string) {
  const id = reportedListingIdentity(value)?.shopId;
  return id ? { id, href: `https://shopee.com.my/shop/${id}` } : null;
}

export const fakeSellerBrandKey = (name: string) => name.trim().toLowerCase();

export const mizinoReportStores = {
  mixEnzyme: "shopee-mizino-official-store",
  other: "shopee-mizino-premium",
} as const;

// A generic Mizino label can cover either store. Use the verified listing titles
// only when every listing in the generic case points to the same store.
export function genericMizinoCaseOwners(rows: Iterable<{case_id:string;brand_name:string;product_name:string|null}>) {
  const owners = new Map<string, string | null>();
  for (const row of rows) {
    if (fakeSellerBrandKey(row.brand_name) !== "mizino") continue;
    const title = row.product_name?.normalize("NFKC").trim().toLowerCase() ?? "";
    const compact = title.replace(/[^a-z0-9]/g, "");
    const mixEnzyme = /mix(?:ed)?enzyme|enzyme(?:mix|blend)|blendedenzyme/.test(compact);
    const premiumProduct = /slimpro|chocolate|placenta/.test(compact) && !/enzyme|酵素/.test(title);
    const owner = mixEnzyme ? mizinoReportStores.mixEnzyme : premiumProduct ? mizinoReportStores.other : null;
    if (!owners.has(row.case_id)) owners.set(row.case_id, owner);
    else if (owners.get(row.case_id) !== owner) owners.set(row.case_id, null);
  }
  return owners;
}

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

export function reportedSellerCount(links: readonly { url: string }[]) {
  const shops = new Set<string>();
  for (const { url } of links) {
    const shop = reportedShop(url);
    if (!shop) return null;
    shops.add(shop.id);
  }
  return shops.size;
}

export function reportSellerCoverage(cases: readonly FakeSellerHistoryCase[]) {
  const shops = new Set<string>();
  let incompleteCases = 0;
  for (const item of cases) {
    const caseShops = new Set<string>();
    let hasUnknownShop = false;
    for (const link of item.links) {
      const shop = reportedShop(link.url);
      if (!shop) { hasUnknownShop = true; continue; }
      caseShops.add(shop.id);
      shops.add(shop.id);
    }
    const summary = item.summary;
    if (hasUnknownShop || (summary && (summary.listings !== item.links.length || summary.sellers !== caseShops.size))) {
      incompleteCases++;
    }
  }
  if (cases.length === 1 && cases[0].summary && !cases[0].links.length) {
    return {count:cases[0].summary.sellers, incompleteCases, source:"case" as const};
  }
  return {count:shops.size, incompleteCases, source:incompleteCases ? "verified" as const : "shops" as const};
}
