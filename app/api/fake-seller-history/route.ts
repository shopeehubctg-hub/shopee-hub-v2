import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../../../db";
import { customerUsers, stores, tenants } from "../../../db/schema";
import { getChatGPTUser } from "../../chatgpt-auth";
import { deploymentTarget } from "../../deployment-isolation";
import { annualSellerOverview, combineCapturedCaseObservations, existingAnnualObservations,
  type CapturedCaseObservation } from "../../fake-seller-annual";
import { fakeSellerBrandKey, fakeSellerHistoryScope, fakeSellerHistoryTenant, fakeSellerOwnerIndex, genericMizinoCaseOwners, markReportedAppeals, mizinoReportStores, reportedCasesCsv, safeFakeSellerLink,
  mergeBrandIpCaseSummaries, type BrandIpCaseSummary, type FakeSellerHistoryCase, type FakeSellerHistoryLink, type FakeSellerOwnership, type FakeSellerRegistration } from "../../fake-seller-history";
import { lookupPublicShopNames } from "../../fake-seller-shop-lookup";
import { canAccessModule } from "../../module-access";
import { dbStoreAccessIds } from "../../store-access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const maxHistoryRows = 5_000;

type HistoryRow = {
  case_id: string;
  brand_name: string;
  case_creation_date: string | null;
  creation_date_basis: string | null;
  case_status: string | null;
  status_observed_on: string | null;
  listing_url: string;
  reported_date: string | null;
  evidence_status: string;
  review_status: string | null;
  listing_status: string | null;
  portal_brand: string | null;
  brand_ip_id: string | null;
  shop_name: string | null;
  product_name: string | null;
  shop_id: string | null;
  product_id: string | null;
  can_backfill: boolean;
};

const markKey = (name: string) => name.trim().toLowerCase().replace(/\s*\((word|figurative) mark\)$/, "").replace(/[^a-z0-9]/g, "");
const auditedAliases = new Map([
  ["drsmilewhitening",{mark:"drsmile",caseBrand:"drsmile"}],
  ["iladymy",{mark:"ilady",caseBrand:"iladymy"}],
  ["katamalaysia",{mark:"kata",caseBrand:"katamalaysia"}],
]);

async function loadHistory(requestedStore: string | null) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401, headers });
  const target = deploymentTarget();
  if (target === "local") return Response.json({ error: "Report unavailable" }, { status: 404, headers });
  // Production uses the existing historical case evidence and canonical imported summaries.
  const hasStoreMappings = target === "staging";

  if (!requestedStore) return Response.json({ error: "Select a store" }, { status: 400, headers });

  try {
    const db = await getDb();
    const [member] = await db.select({
      id: customerUsers.id, tenantId: customerUsers.tenantId, role: customerUsers.role,
      active: customerUsers.active, moduleAccessMode: customerUsers.moduleAccessMode,
      permissionsVersion: customerUsers.permissionsVersion,
    })
      .from(customerUsers)
      .innerJoin(tenants, and(eq(tenants.id, customerUsers.tenantId), eq(tenants.active, true)))
      .where(and(eq(customerUsers.email, user.email.toLowerCase()), eq(customerUsers.active, true)))
      .limit(1);
    if (!member || !await canAccessModule(db, member, "protection")) {
      return Response.json({ error: "Module access denied" }, { status: 403, headers });
    }

    const verified = new Set<string>();
    if (member.tenantId !== fakeSellerHistoryTenant) {
      return {db,member,cases:[],assignedRegistrations:[],verified,requestedIds:new Set<string>()};
    }

    const [grantedIds, registry, ownership, trademarks] = await Promise.all([
      dbStoreAccessIds(db, member),
      db.select({ id: stores.id, name: stores.name, displayName: stores.displayName, serviceStatus:stores.serviceStatus }).from(stores)
        .where(eq(stores.tenantId, member.tenantId)),
      hasStoreMappings ? db.execute<FakeSellerOwnership>(sql`
        select b.brand_name, b.store_id, null::text as canonical_url
        from public.fake_seller_brands b
        join public.stores s on s.id=b.store_id and s.tenant_id=b.tenant_id
        where b.tenant_id=${member.tenantId}
        union all
        select b.brand_name, l.store_id, l.canonical_url
        from public.fake_seller_report_links l
        join public.fake_seller_report_batches b on b.id=l.batch_id and b.tenant_id=l.tenant_id and b.store_id=l.store_id
        join public.stores s on s.id=l.store_id and s.tenant_id=l.tenant_id
        where l.tenant_id=${member.tenantId}
      `) : [],
      db.execute<{trademark: string; trademark_id: string; expiry_date: string | null}>(sql`
        select distinct on (trademark_id_key) trademark, trademark_id, expiry_date::text
        from private.trademark_registrations where tenant_id=${member.tenantId} and jurisdiction='MY'
        order by trademark_id_key, version desc
      `),
    ]);
    const allowed = new Map(registry.filter(store => store.serviceStatus!=="ended" && grantedIds.has(store.id))
      .map(store => [store.id, store.displayName ?? store.name]));
    if (requestedStore !== "all" && !allowed.has(requestedStore)) {
      return Response.json({ error: "Store access denied" }, { status: 403, headers });
    }
    const requestedIds = new Set(requestedStore === "all" ? allowed.keys() : [requestedStore]);
    const visibleStores = new Map([...allowed].filter(([id]) => requestedIds.has(id)));
    const summaries = requestedIds.size ? Array.from(await db.execute<BrandIpCaseSummary>(sql`
      select case_id as "caseId", store_id as "storeId", project as brand, status,
        (created_at at time zone 'Asia/Kuala_Lumpur')::date::text as "createdOn",
        (source_updated_at at time zone 'Asia/Kuala_Lumpur')::date::text as "observedOn",
        jsonb_build_array(jsonb_build_object('number',registration_no,'mark',brand,'expiresOn',null)) as registrations,
        jsonb_build_object('sellers',seller_count,'listings',listing_count,
          'approved',approved_listings,'rejected',rejected_listings) as summary
      from private.brand_ip_case_summaries where tenant_id=${member.tenantId}
      order by created_at desc,case_id desc limit ${maxHistoryRows + 1}
    `)) : [];
    if (summaries.length > maxHistoryRows) return Response.json({ error: "Too many case summaries." }, { status: 422, headers });
    const importedCaseOwners = new Map(summaries.map(item=>[item.caseId,item.storeId]));
    const scopedImportedCases = new Set(summaries.filter(item=>requestedIds.has(item.storeId)).map(item=>item.caseId));
    const assignments = hasStoreMappings && requestedIds.size ? Array.from(await db.execute<FakeSellerRegistration & {storeId:string}>(sql`
      select r.trademark_id as number,r.trademark as mark,r.expiry_date::text as "expiresOn",a.store_id as "storeId"
      from private.active_trademark_store_assignments a
      join lateral (
        select trademark_id,trademark,expiry_date from private.trademark_registrations r
        where r.tenant_id=a.tenant_id and r.jurisdiction=a.jurisdiction and r.trademark_id_key=a.trademark_id_key
        order by r.version desc limit 1
      ) r on true
      where a.tenant_id=${member.tenantId} and a.jurisdiction='MY'
    `)) : [];
    const assignedRegistrations = [...new Map(assignments.filter(assignment=>requestedIds.has(assignment.storeId))
      .map(({number,mark,expiresOn})=>[number,{number,mark,expiresOn}])).values()];
    const assignmentStores = new Map<string,Set<string>>();
    for (const {number,storeId} of assignments) {
      const storeSet=assignmentStores.get(number)??new Set<string>();
      storeSet.add(storeId);
      assignmentStores.set(number,storeSet);
    }

    const scope = fakeSellerHistoryScope(member.tenantId, member.role, requestedStore, allowed);
    const legacyOwners = fakeSellerHistoryScope(member.tenantId,member.role,"all",new Map(registry
      .map(store=>[store.id,store.id])));
    const ownerFor = fakeSellerOwnerIndex([...ownership]);
    const candidateBrands = new Set([...scope.keys()].map(fakeSellerBrandKey));
    if (Object.values(mizinoReportStores).some(id=>requestedIds.has(id))) candidateBrands.add("mizino");
    for (const owner of ownership) if (allowed.has(owner.store_id) && (requestedStore === "all" || requestedStore === owner.store_id))
      candidateBrands.add(fakeSellerBrandKey(owner.brand_name));
    const marks = new Set(assignedRegistrations.map(entry=>markKey(entry.mark)));
    for (const [alias,{mark}] of auditedAliases) if(marks.has(mark)) marks.add(alias);
    if (!candidateBrands.size&&!marks.size&&!scopedImportedCases.size) {
      return {db,member,cases:mergeBrandIpCaseSummaries([],summaries,visibleStores),assignedRegistrations,verified,requestedIds};
    }

    const inSet = (column:ReturnType<typeof sql>, values:Set<string>) => values.size
      ? sql`${column} in (${sql.join([...values].map(value=>sql`${value}`),sql`, `)})` : sql`false`;
    const rows = await db.execute<HistoryRow>(sql`
      select l.case_id, l.brand_name, c.case_creation_date::text, c.creation_date_basis, c.case_status,
        c.status_observed_on::text, l.listing_url, l.reported_date::text, l.evidence_status,
        d.review_status, d.listing_status, d.portal_brand, d.brand_ip_id, d.product_name, nullif(btrim(d.shop_name),'') as shop_name,
        listing.ids[1] as shop_id, listing.ids[2] as product_id, d.case_id is not null as can_backfill
      from public.fake_seller_reported_links_history l
      join public.fake_seller_case_history c on c.case_id = l.case_id
      left join lateral (
        select coalesce(
          regexp_match(split_part(split_part(l.listing_url, '?', 1), '#', 1),
            '^https://shopee[.]com[.]my/product/([0-9]+)/([0-9]+)/?$'),
          regexp_match(split_part(split_part(l.listing_url, '?', 1), '#', 1),
            '^https://shopee[.]com[.]my/[^/]+-i[.]([0-9]+)[.]([0-9]+)/?$')
        ) as ids
      ) listing on true
      left join public.fake_seller_case_item_details d on d.case_id = l.case_id
        and d.shop_id = listing.ids[1] and d.product_id = listing.ids[2]
        and d.region = 'MY' and (
          (d.source = 'shopee_case_export' and l.evidence_status = 'portal_export_verified')
          or (d.source = 'shopee_portal_case_management' and l.evidence_status = 'portal_case_management_verified')
        )
      where ${inSet(sql`lower(btrim(l.brand_name))`,candidateBrands)} or
        ${inSet(sql`regexp_replace(regexp_replace(lower(btrim(d.portal_brand)), '[[:space:]]*[(](word|figurative) mark[)]$', ''), '[^a-z0-9]', '', 'g')`,marks)}
        or (d.case_id is not null and l.evidence_status = 'portal_case_management_verified'
          and ${inSet(sql`l.case_id`,scopedImportedCases)})
      order by c.case_creation_date desc nulls last, l.case_id desc, l.brand_name,
        l.reported_date desc nulls last, l.listing_url
      limit ${maxHistoryRows + 1}
    `);
    if (rows.length > maxHistoryRows) {
      return Response.json({ error: "Too many records. Select an individual store." }, { status: 422, headers });
    }
    const registrationsByMark = new Map<string, FakeSellerRegistration[]>();
    for (const entry of trademarks) {
      const mark=markKey(entry.trademark);
      registrationsByMark.set(mark,[...(registrationsByMark.get(mark)??[]),
        {mark:entry.trademark,number:entry.trademark_id,expiresOn:entry.expiry_date}]);
    }
    const cases = new Map<string, FakeSellerHistoryCase>();
    const attempts: Parameters<typeof markReportedAppeals>[0][number][]=[];
    const mizinoCaseOwners = genericMizinoCaseOwners(rows);
    for (const row of rows) {
      const url = safeFakeSellerLink(row.listing_url);
      if (!url) continue;
      const recordedOwner = ownerFor(row.brand_name,url);
      const managementEvidence = row.evidence_status === "portal_case_management_verified";
      const importedOwner = importedCaseOwners.get(row.case_id);
      const legacyOwner = legacyOwners.get(row.brand_name);
      if (managementEvidence && (!row.can_backfill || !importedOwner || !requestedIds.has(importedOwner)
        || (recordedOwner !== undefined && recordedOwner !== importedOwner)
        || (legacyOwner && legacyOwner !== importedOwner))) continue;
      const genericMizinoOwner = fakeSellerBrandKey(row.brand_name)==="mizino"
        ? importedOwner ?? mizinoCaseOwners.get(row.case_id) ?? undefined : undefined;
      const owner = managementEvidence ? importedOwner : recordedOwner === undefined ? genericMizinoOwner : recordedOwner;
      if (owner === null || (owner && !requestedIds.has(owner))) continue;
      const portalMark = row.portal_brand && markKey(row.portal_brand);
      const caseMark = markKey(row.brand_name);
      const alias = portalMark && auditedAliases.get(portalMark);
      const knownMark = alias && alias.caseBrand===caseMark ? alias.mark : portalMark;
      const registrations = (knownMark && registrationsByMark.get(knownMark)) || [];
      const legacyStore = scope.get(row.brand_name);
      // Do not let an assignment override an authoritative listing or a legacy canonical store.
      const mappedStores = !owner && !legacyOwners.get(row.brand_name) && registrations.length===1
        ? assignmentStores.get(registrations[0].number) : undefined;
      const mappedStore = mappedStores?.size===1 ? [...mappedStores][0] : undefined;
      const storeName = owner ? allowed.get(owner)
        : mappedStore && requestedIds.has(mappedStore) ? allowed.get(mappedStore) : legacyStore;
      if (storeName === undefined) continue;
      const knownStoreId=owner ?? (mappedStore&&requestedIds.has(mappedStore) ? mappedStore : legacyOwners.get(row.brand_name));
      const key = JSON.stringify([row.case_id, row.brand_name, storeName]);
      const item = cases.get(key) ?? {
        caseId: row.case_id, brand: row.brand_name, storeName, storeId: knownStoreId, createdOn: row.case_creation_date,
        status: row.case_status, observedOn: row.status_observed_on, links: [], registrations: [],
      };
      for (const registration of registrations)
        if (!item.registrations.some(entry => entry.number === registration.number)) item.registrations.push(registration);
      const link:FakeSellerHistoryLink={
        url, reportedOn: row.reported_date, pendingDetails: row.evidence_status === "submitted_file_pending_case_detail",
        reviewStatus: row.review_status, listingStatus: row.listing_status,
        shopName:row.shop_name, shopId:row.shop_id, productId:row.product_id,
      };
      item.links.push(link);
      if(knownStoreId && requestedIds.has(knownStoreId) && row.can_backfill && row.brand_ip_id?.trim()
        && row.creation_date_basis==="portal_creation_date" && row.case_creation_date) {
        attempts.push({caseId:item.caseId,storeId:knownStoreId,brand:item.brand,brandIpId:row.brand_ip_id.trim(),createdOn:row.case_creation_date,link});
        if (link.reviewStatus === "Rejected" && row.shop_id && row.product_id) link.resubmissionMatchable = true;
      }
      if(row.can_backfill) verified.add(JSON.stringify([row.case_id,url]));
      cases.set(key, item);
    }
    const historical = Array.from(cases.values());
    const visibleCases = mergeBrandIpCaseSummaries(historical,summaries,visibleStores);
    const visibleLinks = new Set(visibleCases.flatMap(item=>item.links));
    markReportedAppeals(attempts.filter(attempt=>visibleLinks.has(attempt.link)));
    return {db,member,cases:visibleCases,assignedRegistrations,verified,requestedIds};
  } catch (error) {
    console.error("Fake Seller history unavailable", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "Fake Seller Reports are temporarily unavailable" }, { status: 503, headers });
  }
}

async function loadAnnualOverview(history: Exclude<Awaited<ReturnType<typeof loadHistory>>, Response>, allStores: boolean) {
  if (history.member.tenantId !== fakeSellerHistoryTenant) return undefined;
  const canViewWeeks = history.member.role === "superadmin";
  const allTenantStores = allStores && canViewWeeks;
  if (!history.requestedIds.size && !allTenantStores) return undefined;
  try {
    const [schema] = await history.db.execute<{ available: boolean }>(sql`
      select to_regclass('private.brand_ip_annual_captures') is not null as available
    `);
    if (!schema?.available) return undefined;
    const [capture] = await history.db.execute<{ captureId: string; year: string; observedOn: string }>(sql`
      select capture_id::text as "captureId", report_year::text as year,
        (observed_at at time zone 'Asia/Kuala_Lumpur')::date::text as "observedOn"
      from private.brand_ip_annual_captures where tenant_id=${history.member.tenantId}
      order by report_year desc, observed_at desc, capture_id desc limit 1
    `);
    if (!capture) return undefined;
    const ids = [...history.requestedIds];
    const allowedStores = ids.length ? sql`(${sql.join(ids.map(id => sql`${id}`), sql`, `)})` : sql`(null)`;
    const rows = await history.db.execute<CapturedCaseObservation>(sql`
      with observed as (
        select c.*, exists (
          select 1 from private.brand_ip_annual_case_store_observations s
          where (s.tenant_id,s.capture_id,s.case_id)=(c.tenant_id,c.capture_id,c.case_id)
        ) as allocated
        from private.brand_ip_annual_case_observations c
        where c.tenant_id=${history.member.tenantId} and c.capture_id=${capture.captureId}::uuid
      )
      select case_id as "caseId", created_on::text as "createdOn", case_status as status,
        reported_count as reported, approved_count as approved, rejected_count as rejected,
        shop_ids as "shopIds", shop_ids_complete as "shopIdsComplete",
        allocated, false as "storeComponent"
      from observed
      where ${allTenantStores} or (not allocated and store_id in ${allowedStores})
      ${allTenantStores ? sql`` : sql`
        union all
        select c.case_id, c.created_on::text, '', s.reported_count, s.approved_count, s.rejected_count,
          s.shop_ids, s.shop_ids_complete, true, true
        from observed c
        join private.brand_ip_annual_case_store_observations s
          using (tenant_id,capture_id,case_id)
        where s.store_id in ${allowedStores}
      `}
    `);
    const currentIds = [...new Set(history.cases.filter(item => item.createdOn?.slice(0, 4) === capture.year)
      .map(item => item.caseId))];
    const overlap = currentIds.length ? await history.db.execute<{ caseId: string }>(sql`
      select case_id as "caseId" from private.brand_ip_annual_case_observations
      where tenant_id=${history.member.tenantId} and capture_id=${capture.captureId}::uuid
        and case_id in (${sql.join(currentIds.map(id => sql`${id}`), sql`, `)})
    `) : [];
    const existing = existingAnnualObservations(history.cases, capture.year, new Set(Array.from(overlap, row => row.caseId)));
    const captured = combineCapturedCaseObservations([...rows]);
    const sharedCases = captured.flatMap(row => row.allocated && row.reported !== null
      ? [{ caseId: row.caseId, reported: row.reported }] : [])
      .sort((a, b) => b.caseId.localeCompare(a.caseId, undefined, { numeric: true }));
    return {
      ...annualSellerOverview([...captured, ...existing], capture.year, capture.observedOn, canViewWeeks),
      ...(sharedCases.length ? { sharedCases } : {}),
    };
  } catch (error) {
    console.error("Fake Seller annual overview unavailable", error instanceof Error ? error.name : "Unknown error");
    return undefined;
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const requestedStore = params.get("storeId");
  const history=await loadHistory(requestedStore);
  if(history instanceof Response) return history;
  let fixture: Awaited<ReturnType<typeof loadAnnualOverview>>;
  if (deploymentTarget() === "staging" && params.get("annualStoreQa") === "1"
    && history.member.tenantId === fakeSellerHistoryTenant && history.member.role === "superadmin") {
    const base = { caseId: "9900001", createdOn: "2026-12-21", status: "Partially Approved",
      reported: 12, approved: 4, rejected: 5, shopIds: ["9911", "9912", "9913"],
      shopIdsComplete: true, allocated: true, storeComponent: false };
    const components = [
      { ...base, store: "shopee-mizino-official-store", reported: 4, approved: 4, rejected: 0,
        shopIds: ["9911", "9912"], storeComponent: true },
      { ...base, store: "shopee-mizino-premium", reported: 3, approved: 0, rejected: 3,
        shopIds: ["9911"], storeComponent: true },
    ];
    const scoped = combineCapturedCaseObservations(requestedStore === "all" ? [base]
      : components.filter(row => history.requestedIds.has(row.store)));
    fixture = { ...annualSellerOverview(scoped, "2026", "2026-12-29", true),
      sharedCases: scoped.map(row => ({ caseId: row.caseId, reported: row.reported ?? 0 })) };
  }
  return Response.json({cases:history.cases.map(item=>({...item,links:item.links.map(link=>({...link,shopName:null}))})),
    assignedRegistrations:history.assignedRegistrations,
    annualOverview:fixture ?? await loadAnnualOverview(history, requestedStore === "all"),
    canImportCaseStatus:history.member.tenantId===fakeSellerHistoryTenant&&history.member.role==="superadmin"}, {headers});
}

type SelectedListing = {caseId:string;link:FakeSellerHistoryLink;id:string};
type VerifiedName = {name:string;source:"case_export_shop_id"|"shopee_public_shop"};

function selectExportListings(cases:FakeSellerHistoryCase[], ids:Set<string>) {
  const selected = new Map<string,SelectedListing>();
  for (const item of cases) for (const link of item.links) {
    const id=JSON.stringify([item.caseId,link.url]);
    if(ids.has(id)) selected.set(id,{id,caseId:item.caseId,link});
  }
  return [...selected.values()];
}

const exportError = (error:string,status:number) => Response.json({error},{status,headers});

function exportedListings(selected: readonly SelectedListing[], restricted: boolean) {
  const grouped = new Map<string, FakeSellerHistoryLink[]>();
  for (const { caseId, link } of selected) {
    const links = grouped.get(caseId) ?? [];
    links.push(link);
    grouped.set(caseId, links);
  }
  const csv = reportedCasesCsv([...grouped].map(([caseId, links]) => ({ caseId, links })));
  const missing = selected.filter(item => !item.link.shopName).length;
  return Response.json({ csv, missing, restricted }, { headers });
}

export async function POST(request: Request) {
  if(request.headers.get("origin")!==new URL(request.url).origin) return exportError("Invalid request origin.",403);
  try {
    const input:unknown=await request.json().catch(()=>null);
    if(!input || typeof input!=="object" || !("storeId" in input) || typeof input.storeId!=="string" || input.storeId.length>200
      || !("listings" in input) || !Array.isArray(input.listings) || !input.listings.length || input.listings.length>maxHistoryRows
      || !input.listings.every((entry:unknown)=>Array.isArray(entry) && entry.length===2 && typeof entry[0]==="string"
        && /^\d{1,32}$/.test(entry[0]) && typeof entry[1]==="string" && entry[1].length<=1024 && safeFakeSellerLink(entry[1])===entry[1])) {
      return exportError("Select at least one listing to export.",400);
    }
    const ids=new Set<string>(input.listings.map(entry=>JSON.stringify(entry)));
    const history=await loadHistory(input.storeId);
    if(history instanceof Response) return history;
    const initial=selectExportListings(history.cases,ids);
    if(initial.length!==ids.size) return exportError("Some listings are no longer available. Refresh the report and select them again.",403);

    // The live history schema supports the existing names, but has no enrichment audit columns.
    if (deploymentTarget() === "production") return exportedListings(initial, false);

    const missingShopIds=new Set(initial.flatMap(({id,link})=>history.verified.has(id)&&!link.shopName&&link.shopId?[link.shopId]:[]));
    const names=new Map<string,VerifiedName>();
    let restricted=false;
    if(missingShopIds.size) {
      const imported=new Map<string,Set<string>>();
      for(const item of history.cases) for(const link of item.links) {
        if(!link.shopId || !link.shopName || !missingShopIds.has(link.shopId)
          || !history.verified.has(JSON.stringify([item.caseId,link.url]))) continue;
        const known=imported.get(link.shopId)??new Set<string>();
        known.add(link.shopName);
        imported.set(link.shopId,known);
      }
      for(const [shopId,known] of imported) {
        if(known.size===1) names.set(shopId,{name:[...known][0],source:"case_export_shop_id"});
      }
      const publicIds=[...missingShopIds].filter(id=>!imported.has(id));
      if(publicIds.length) {
        const lookup=await lookupPublicShopNames(publicIds,AbortSignal.any([request.signal,AbortSignal.timeout(8000)]));
        restricted=lookup.restricted;
        for(const [id,name] of lookup.names) names.set(id,{name,source:"shopee_public_shop"});
      }
    }
    const current=await loadHistory(input.storeId);
    if(current instanceof Response) return current;
    const {db,member}=current;
    if(member.id!==history.member.id || member.permissionsVersion!==history.member.permissionsVersion) {
      return exportError("Report access changed. Refresh and try again.",403);
    }
    const selected=selectExportListings(current.cases,ids);
    if(selected.length!==ids.size) return exportError("Some listings are no longer available. Refresh the report and select them again.",403);
    const fillable=selected.flatMap(({id,caseId,link})=>{
      const value=link.shopId && !link.shopName && current.verified.has(id) && names.get(link.shopId);
      return value && link.shopId && link.productId
        ? [{caseId,shopId:link.shopId,productId:link.productId,url:link.url,...value}] : [];
    });
    type PersistedName={case_id:string;shop_id:string;product_id:string;shop_name:string};
    const [result]=await db.execute<{actor_allowed:boolean;names:PersistedName[]}>(sql`
      with actor as materialized (
        select u.id from public.customer_users u join public.tenants t on t.id=u.tenant_id and t.active
        where u.id=${member.id} and u.tenant_id=${member.tenantId} and u.active
          and u.permissions_version=${member.permissionsVersion}
          and 'protection'=any(public.permission_effective_modules(u.tenant_id,u.id))
        for share of u,t
      ), selected as (
        select * from jsonb_to_recordset(${JSON.stringify(fillable)}::jsonb)
        as x("caseId" text,"shopId" text,"productId" text,url text,name text,source text)
      ), updated as (
        update public.fake_seller_case_item_details d set
          shop_name=x.name,shop_name_source=x.source,shop_name_verified_at=now()
        from selected x
        where d.case_id=x."caseId" and d.shop_id=x."shopId" and d.product_id=x."productId"
          and exists(select 1 from actor)
          and d.region='MY' and d.source='shopee_case_export' and nullif(btrim(d.shop_name),'') is null
          and exists(select 1 from public.fake_seller_reported_links_history l
            where l.case_id=d.case_id and l.listing_url=x.url and l.evidence_status='portal_export_verified')
        returning d.case_id,d.shop_id,d.product_id,d.shop_name
      )
      select exists(select 1 from actor) as actor_allowed,coalesce((select jsonb_agg(updated) from updated),'[]') as names
    `);
    if(!result?.actor_allowed) return exportError("Report access changed. Refresh and try again.",403);
    const persisted=new Map(result.names.map(row=>[JSON.stringify([row.case_id,row.shop_id,row.product_id]),row.shop_name]));

    for(const item of selected) {
      const {caseId,link}=item;
      const name=persisted.get(JSON.stringify([caseId,link.shopId,link.productId]));
      if(name) item.link={...link,shopName:name};
    }
    return exportedListings(selected, restricted);
  } catch(error) {
    console.error("Fake Seller export unavailable",error instanceof Error ? error.name : "Unknown error");
    return exportError("Could not prepare the CSV. Try exporting again.",503);
  }
}
