import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { caseResubmissionRatio, caseResubmissions, fakeSellerAnnualCases, fakeSellerHistoryScope, fakeSellerOwnerIndex, findFakeSellerCases, genericMizinoCaseOwners, markReportedAppeals, mizinoReportStores, reportCaseOutcomeCounts, reportListingProgress, reportListingTotals, reportSellerCoverage, reportedCasesCsv, reportedListingApprovals, reportedListingsCsv,
  reportedSellerCount, reportedShop, safeFakeSellerLink, trademarkExpiry, trademarkExpiryOverview } from "../app/fake-seller-history.ts";
import { lookupPublicShopNames, verifiedPublicShopName } from "../app/fake-seller-shop-lookup.ts";

const smile = "shopee-dr-smile-whitening-by-ctg4u";
const moesie = "shopee-moesie-malaysia";
const preview = "preview-fake-20261017-drsmile";
const stores = new Map([[smile, "Dr Smile Store"], [moesie, "Moesie Store"], [preview, "Dr Smile preview"]]);

async function loadAnnualModule() {
  const {outputFiles} = await build({
    entryPoints:[fileURLToPath(new URL("../app/fake-seller-annual.ts",import.meta.url))],
    bundle:true, write:false, format:"esm", platform:"node",
  });
  return import("data:text/javascript;base64,"
    + Buffer.from(outputFiles[0].contents).toString("base64"));
}

test("annual capture keeps nonoverlapping cases and counts each known shop once", async () => {
  const {annualSellerOverview,existingAnnualObservations} = await loadAnnualModule();
  const captured = [{
    createdOn:"2026-01-01", status:"Approved", reported:2, approved:2, rejected:0,
    shopIds:["101","102"], shopIdsComplete:true,
  }];
  const current = [
    {caseId:"10",createdOn:"2026-01-01",status:"Approved",links:[],
      summary:{listings:2,approved:2,rejected:0,sellers:2}},
    {caseId:"20",createdOn:"2026-12-29",status:"Partially Approved",links:[
      {url:"https://shopee.com.my/product/101/1005",reviewStatus:"Pending"},
      {url:"https://shopee.com.my/product/103/1006",reviewStatus:"Rejected"},
    ]},
    {caseId:"30",createdOn:"2025-12-29",status:"Rejected",links:[]},
  ];
  const existing = existingAnnualObservations(current,"2026",new Set(["10"]));
  const all = [...captured,...existing];
  assert.equal(existing.length,1);
  const restricted = annualSellerOverview(all,"2026","2026-12-29",false);
  assert.equal(restricted.submitted,2);
  assert.equal(restricted.approvedOrPartial,2);
  assert.deepEqual(restricted.totals,{reported:4,approved:2,rejected:1,underReview:1});
  assert.deepEqual(restricted.sellers,{count:3,incompleteCases:0,source:"shops"});
  assert.equal("weeks" in restricted,false);
  const admin = annualSellerOverview(all,"2026","2026-12-29",true);
  assert.deepEqual(admin.weeks.map(week=>[new Date(week.week).toISOString().slice(0,10),week.reported]),
    [["2025-12-29",2],["2026-12-28",2]]);
});

test("annual case store allocations use scoped outcomes and merge only authorized disjoint parts", async () => {
  const {annualSellerOverview,combineCapturedCaseObservations} = await loadAnnualModule();
  const observation = {
    caseId:"9001",createdOn:"2026-12-26",status:"Partially Approved",
    reported:12,approved:4,rejected:7,shopIds:["101","102","103"],shopIdsComplete:true,
    allocated:true,storeComponent:false,
  };
  const a = {...observation,storeComponent:true,reported:4,approved:4,rejected:0,shopIds:["101","102"]};
  const b = {...observation,storeComponent:true,reported:3,approved:0,rejected:3,shopIds:["101"]};
  const scope = rows => annualSellerOverview(combineCapturedCaseObservations(rows),"2026","2026-12-29",false);
  assert.deepEqual([scope([a]).submitted,scope([a]).totals.reported,scope([a]).approvedOrPartial],[1,4,1]);
  assert.deepEqual([scope([b]).submitted,scope([b]).totals.reported,scope([b]).approvedOrPartial],[1,3,0]);
  assert.deepEqual([scope([a,b]).submitted,scope([a,b]).totals.reported,scope([a,b]).sellers.count],[1,7,2]);
  assert.deepEqual([scope([observation]).submitted,scope([observation]).totals.reported,scope([observation]).sellers.count],[1,12,3]);
});

test("store-scoped history follows canonical store grants and never maps preview stores", () => {
  assert.deepEqual([...fakeSellerHistoryScope("j-packaging", "customer", "all", stores)], [
    ["Dr Smile", "Dr Smile Store"], ["Moesie", "Moesie Store"],
  ]);
  assert.deepEqual([...fakeSellerHistoryScope("j-packaging", "superadmin", smile, stores)], [
    ["Dr Smile", "Dr Smile Store"],
  ]);
  assert.equal(fakeSellerHistoryScope("j-packaging", "customer", preview, stores).size, 0);
  assert.equal(fakeSellerHistoryScope("j-packaging", "customer", moesie, new Map([[smile, "Dr Smile Store"]])).size, 0);
});

test("unassigned rows are visible only to the owning superadmin in All Stores", () => {
  const scope = fakeSellerHistoryScope("j-packaging", "superadmin", "all", stores);
  assert.deepEqual([...scope].filter(([, owner]) => owner === null).map(([brand]) => brand),
    ["Mizino", "Mizino Mix Enzyme", "Mizino Premium Chocolate SlimPro"]);
  assert.equal(fakeSellerHistoryScope("test-staging", "superadmin", "all", stores).size, 0);
  assert.equal(fakeSellerHistoryScope("j-packaging", "manager", "all", stores).has("Mizino"), false);
});

test("only HTTPS Shopee Malaysia listing links are returned", () => {
  assert.equal(safeFakeSellerLink("https://shopee.com.my/product/1/2"), "https://shopee.com.my/product/1/2");
  for (const link of ["javascript:alert(1)", "http://shopee.com.my", "https://shopee.com.my.example.com",
    "https://other.example@shopee.com.my/product/1/2", "broken"]) {
    assert.equal(safeFakeSellerLink(link), null);
  }
});

test("case history starts with all records and combines inclusive dates with case status", () => {
  const row = (caseId, createdOn, status) => ({caseId, createdOn, status, brand: "Moesie", links: []});
  const cases = [row("101", "2026-12-29", "Rejected"), row("102", "2026-12-01", "Rejected"),
    row("103", "2026-12-15", "Approved"), row("104", "2026-11-30", "Rejected"), row("105", null, "Rejected")];
  const all = {from: "", to: "", status: "", query: ""};
  const ids = filters => findFakeSellerCases(cases, filters).results.map(({item}) => item.caseId);
  assert.deepEqual(ids(all), ["101", "102", "103", "104", "105"]);
  assert.deepEqual(ids({...all, from: "2026-12-01", to: "2026-12-29", status: "Rejected"}), ["101", "102"]);
  assert.deepEqual(ids({...all, query: "#105"}), ["105"]);
});

test("case history matches a Shopee listing regardless of link format and preserves resubmitted cases", () => {
  const matched = {url: "https://shopee.com.my/product-i.123.456?original=1"};
  const other = {url: "https://shopee.com.my/product/789/456"};
  const cases = [
    {caseId: "101", brand: "Example", createdOn: "2026-12-29", status: "Approved", links: [matched, other]},
    {caseId: "102", brand: "Example", createdOn: "2026-12-03", status: "Rejected", links: [matched]},
    {caseId: "103", brand: "Example", createdOn: "2026-12-01", status: "Rejected", links: [other]},
  ];
  const filters = {from: "", to: "", status: "", query: "shopee.com.my/product/123/456?tracking=1"};
  const {results, listingSearch} = findFakeSellerCases(cases, filters);
  assert.equal(listingSearch, true);
  assert.deepEqual(results.map(({item, links}) => [item.caseId, links]), [["101", [matched]], ["102", [matched]]]);
  assert.deepEqual(findFakeSellerCases(cases, {...filters, status: "Rejected"}).results.map(({item}) => item.caseId), ["102"]);
  assert.equal(findFakeSellerCases(cases, {...filters, from: "2026-12-30"}).results.length, 0);
});

test("reported sellers deduplicate shop IDs across cases and retain unknown coverage", () => {
  const links = [
    { url: "https://shopee.com.my/first-product-i.123.446" },
    { url: "https://shopee.com.my/product/123/447" },
    { url: "https://shopee.com.my/other-product-i.987.448?campaign=1" },
  ];
  assert.equal(reportedSellerCount(links), 2);
  assert.equal(reportedSellerCount([]), 0);
  assert.equal(reportedSellerCount([...links, { url: "https://shopee.com.my/?url=-i.456.999" }]), null);
});

test("partial seller totals count only distinct known shops, without including summary-only estimates", () => {
  const detail = (shop, item) => ({url:`https://shopee.com.my/product/${shop}/${item}`});
  const known = [{links:[detail(11,1),detail(12,2)]},{links:[detail(11,3)]}];
  const summaryOnly = {links:[],summary:{sellers:3,listings:4}};
  assert.deepEqual(reportSellerCoverage(known),{count:2,incompleteCases:0,source:"shops"});
  assert.deepEqual(reportSellerCoverage([...known,summaryOnly]),{count:2,incompleteCases:1,source:"verified"});
  assert.deepEqual(reportSellerCoverage([summaryOnly]),{count:3,incompleteCases:1,source:"case"});
  assert.deepEqual(reportSellerCoverage([{links:[detail(11,1)],summary:{sellers:2,listings:4}}]),
    {count:1,incompleteCases:1,source:"verified"});
  assert.deepEqual(reportSellerCoverage([{links:[{url:"https://shopee.com.my/unknown"}]}]),
    {count:0,incompleteCases:1,source:"verified"});
});

test("shop links use the listing's numeric Shopee Malaysia shop ID", () => {
  assert.deepEqual(reportedShop("https://shopee.com.my/product-i.1373074571.57752811131?campaign=1"),
    {id:"1373074571", href:"https://shopee.com.my/shop/1373074571"});
  assert.equal(reportedShop("https://shopee.com.my/product/123/456")?.href, "https://shopee.com.my/shop/123");
  assert.equal(reportedShop("https://example.com/product/123/456"), null);
  assert.equal(reportedShop("https://shopee.com.my/?url=-i.123.456"), null);
});

test("exact listing ownership wins over shared brands and ambiguous listings fail closed", () => {
  const url = "https://shopee.com.my/product/123/456";
  const owner = fakeSellerOwnerIndex([
    {brand_name:"Shared", store_id:"a", canonical_url:null},
    {brand_name:"Shared", store_id:"b", canonical_url:null},
    {brand_name:"Shared", store_id:"b", canonical_url:"https://shopee.com.my/product-i.123.456"},
    {brand_name:"Other", store_id:"d", canonical_url:url},
    {brand_name:"Other", store_id:"e", canonical_url:url},
  ]);
  assert.equal(owner("Shared",url),"b");
  assert.equal(owner("SHARED","https://shopee.com.my/product/123/789"),null);
  assert.equal(owner("Other",url),null);
  assert.equal(owner("Unmapped",url),undefined);
});

test("verified generic Mizino titles map a case only when its listings agree", () => {
  const row = (case_id,product_name,brand_name="Mizino")=>({case_id,product_name,brand_name});
  const owners = genericMizinoCaseOwners([
    row("1","MI ZNO Mix Enzyme 酵素"),
    row("1","Mizino Enzyme Blend"),
    row("2","Mizino SlimPro Premium Chocolate"),
    row("3","Mizino Mixed Enzyme"),
    row("3","Mizino SlimPro"),
    row("4","Mizino Mix Enzyme"),
    row("4",null),
    row("5","Mizino Enzyme"),
    row("6","Mizino Placenta","Another Brand"),
    row("7","Mizino"),
  ]);
  assert.equal(owners.get("1"),mizinoReportStores.mixEnzyme);
  assert.equal(owners.get("2"),mizinoReportStores.other);
  assert.equal(owners.get("3"),null);
  assert.equal(owners.get("4"),null);
  assert.equal(owners.get("5"),null);
  assert.equal(owners.has("6"),false);
  assert.equal(owners.get("7"),null);
});

test("approved listings count only verified approvals and keep missing review statuses unknown", () => {
  const mixed = [{reviewStatus:"Approved"}, {reviewStatus:"Approved"}, {reviewStatus:"Rejected"}];
  assert.deepEqual(reportedListingApprovals(mixed), {approved:2, rejected:1, unknown:0});
  assert.deepEqual(reportedListingApprovals([...mixed, {reviewStatus:null}, {reviewStatus:"Unavailable"}]),
    {approved:2, rejected:1, unknown:2});
  assert.deepEqual(reportedListingApprovals([{reviewStatus:"Rejected"}]), {approved:0, rejected:1, unknown:0});
  assert.deepEqual(reportedListingApprovals([{reviewStatus:null}]), {approved:0, rejected:0, unknown:1});
});

test("trademark reminders start a calendar month before expiry, clamping the end of February", () => {
  assert.equal(trademarkExpiry("2027-04-05","2027-03-04").status,"scheduled");
  assert.deepEqual(trademarkExpiry("2027-04-05","2027-03-05"),{days:31,status:"soon"});
  assert.equal(trademarkExpiry("2027-03-31","2027-02-27").status,"scheduled");
  assert.deepEqual(trademarkExpiry("2027-03-31","2027-02-28"),{days:31,status:"soon"});
  assert.equal(trademarkExpiry("2028-03-31","2028-02-29").status,"soon");
  assert.equal(trademarkExpiry("2027-03-31","2027-03-31").status,"today");
  assert.equal(trademarkExpiry("2027-03-31","2027-04-01").status,"expired");
});

test("the next trademark remains visible before and during its warning window", () => {
  const nearest = {number:"2",mark:"Nearest",expiresOn:"2027-04-05"};
  const later = {number:"3",mark:"Later",expiresOn:"2028-11-22"};
  const previous = {number:"1",mark:"Earlier",expiresOn:"2026-12-30"};
  const undated = {number:"4",mark:"Undated",expiresOn:null};
  const registrations = [later,undated,nearest,previous];
  const initial = trademarkExpiryOverview(registrations,"2027-03-04");
  assert.equal(initial.next.number,nearest.number);
  assert.deepEqual(initial.dates.map(reg=>reg.number),["1","2","3"]);
  assert.deepEqual(initial.alerts.map(reg=>reg.status),["expired"]);

  const warning = trademarkExpiryOverview(registrations,"2027-03-05");
  assert.equal(warning.next.number,nearest.number);
  assert.deepEqual(warning.alerts.map(reg=>reg.status),["expired","soon"]);
  assert.equal(trademarkExpiryOverview(registrations,"2027-04-05").next.status,"today");
  assert.equal(trademarkExpiryOverview(registrations,"2027-04-06").next.number,later.number);
  assert.equal(trademarkExpiryOverview([previous,undated],"2027-04-06").next,undefined);
});

test("listing CSV preserves each selected row, quotes names and neutralizes spreadsheet formulas", () => {
  const csv = reportedListingsCsv("123",[
    {shopName:'=Test, "Shop"',shopId:"987",productId:"654",url:"https://shopee.com.my/product/987/654",reviewStatus:"Rejected"},
    {shopName:null,shopId:"987",productId:"321",url:"https://shopee.com.my/product/987/321",reviewStatus:"Approved"},
  ]);
  assert.equal(csv.split("\r\n").length,4);
  assert.match(csv,/"123","'=Test, ""Shop""","987","654","https:\/\/shopee.com.my\/product\/987\/654"/);
  assert.match(csv,/"123","","987","321"/);
});

test("cross-case export keeps both case IDs when they reference the same listing", () => {
  const link = {shopName:"Example",shopId:"987",productId:"654",url:"https://shopee.com.my/product/987/654",reviewStatus:"Approved"};
  const csv = reportedCasesCsv([{caseId:"123",links:[link]},{caseId:"456",links:[link]}]);
  assert.deepEqual(csv.split("\r\n").slice(1,-1).map(row=>row.split(",").slice(0,4)),[
    ['"123"','"Example"','"987"','"654"'],
    ['"456"','"Example"','"987"','"654"'],
  ]);
});

test("a public shop name must be identified as the exact Shopee MY shop in structured data", () => {
  const script=entry=>`<script type="application/ld+json">${JSON.stringify(entry)}</script>`;
  const shop={"@type":"Store",url:"https://shopee.com.my/shop/987",name:"Verified Shop"};
  assert.equal(verifiedPublicShopName(script(shop),"987"),"Verified Shop");
  assert.equal(verifiedPublicShopName(script(shop),"986"),null);
  assert.equal(verifiedPublicShopName(script({...shop,url:"https://other.example/shop/987"}),"987"),null);
  assert.equal(verifiedPublicShopName(script({...shop,name:"Shopee Malaysia"}),"987"),null);
  assert.equal(verifiedPublicShopName(script([shop,{...shop,name:"Conflicting Name"}]),"987"),null);
});

test("a Shopee traffic challenge stops public name lookup without retrying other shops", async t => {
  const calls=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    calls.push([url,options.redirect]);
    return new Response(null,{status:302,headers:{location:"/verify/traffic/error"}});
  });
  const result=await lookupPublicShopNames(["987","986"],new AbortController().signal);
  assert.equal(result.restricted,true);
  assert.equal(result.names.size,0);
  assert.deepEqual(calls,[["https://shopee.com.my/shop/987","manual"]]);
});

test("appeal groups require a later case for the same listing, registration and authorized store", () => {
  const attempt=(caseId,createdOn,reviewStatus,extra={})=>({
    caseId, createdOn, storeId:"store-a", brand:"Example", brandIpId:"ip-a",
    link:{shopId:"1",productId:"2",reviewStatus}, ...extra,
  });
  const original=attempt("101","2026-10-01","Rejected");
  const sameDay=attempt("102","2026-10-01","Approved");
  const elsewhere=attempt("103","2026-10-02","Approved",{storeId:"store-b"});
  const differentMark=attempt("104","2026-10-02","Approved",{brandIpId:"ip-b"});
  const retry=attempt("105","2026-10-03","Rejected");
  markReportedAppeals([retry,sameDay,original,differentMark,elsewhere]);
  assert.equal(original.link.appeal,"resubmitted");
  assert.equal(retry.link.appeal,"resubmitted");
  assert.deepEqual(caseResubmissions([original.link]),{resubmittedListings:1, earlier:[], later:["105"]});
  assert.deepEqual(caseResubmissions([retry.link]),{resubmittedListings:0, earlier:["101"], later:[]});
  for(const unrelated of [sameDay,elsewhere,differentMark]) assert.equal(unrelated.link.appeal,undefined);

  const approved=attempt("106","2026-10-04","Approved");
  markReportedAppeals([retry,original,approved]);
  for(const report of [original,retry,approved]) assert.equal(report.link.appeal,"success");
  assert.equal(original.link.reviewStatus,"Rejected");
  assert.equal(approved.link.reviewStatus,"Approved");
  assert.deepEqual(caseResubmissions([retry.link]),{resubmittedListings:1, earlier:["101"], later:["106"]});
  assert.deepEqual(caseResubmissions([approved.link]),{resubmittedListings:0, earlier:["101","105"], later:[]});
});

test("the case ratio distinguishes zero matches from missing listing evidence", () => {
  const retry = { reviewStatus:"Rejected", shopId:"1", productId:"21", laterCaseIds:["105","106"], resubmissionMatchable:true };
  const noRetry = { reviewStatus:"Rejected", shopId:"1", productId:"22", resubmissionMatchable:true };
  const approved = { reviewStatus:"Approved", shopId:"1", productId:"23", earlierRejectedCaseIds:["101"] };
  assert.equal(caseResubmissionRatio([retry,noRetry,approved],2,0,caseResubmissions([retry,noRetry,approved]).resubmittedListings).label,"1 / 2");
  assert.equal(caseResubmissions([retry,{...retry},approved]).resubmittedListings,1);
  assert.equal(caseResubmissionRatio([noRetry],1,0,0).label,"0 / 1");
  assert.equal(caseResubmissionRatio([approved],0,0,0).description,"No rejected listings");
  assert.equal(caseResubmissionRatio([approved],0,1,0).description,"Rejected listing count unavailable");
  assert.equal(caseResubmissionRatio([],2,0,0).label,"— / 2");
  assert.equal(caseResubmissionRatio([{...noRetry,resubmissionMatchable:undefined}],1,0,0).label,"— / 1");
  assert.equal(caseResubmissionRatio([noRetry,{...noRetry}],2,0,0).label,"— / 2");
  assert.equal(caseResubmissionRatio([retry],2,0,1).note,"Confirmed Matches");
  assert.equal(caseResubmissionRatio([retry],0,0,1).description,"Listing decisions and case totals disagree");
});

test("listing totals count every listing without an approval or rejection as under review", () => {
  const approved = {url:"https://shopee.com.my/product/1/2",reviewStatus:"Approved"};
  const pending = {url:"https://shopee.com.my/product/1/3",shopId:"1",productId:"3",reviewStatus:"Pending"};
  const unknown = {url:"https://shopee.com.my/product/1/4",reviewStatus:null,pendingDetails:true};
  const summary = {sellers:2,listings:5,approved:2,rejected:1};
  const imported = {status:"Partially Approved",summary,links:[approved,pending]};
  const older = {status:"Under Review",links:[approved,pending,unknown]};

  assert.deepEqual(reportListingTotals([imported,older]), {
    reported:8, approved:3, rejected:1, underReview:4,
  });
  assert.deepEqual(reportListingTotals([]), {
    reported:0, approved:0, rejected:0, underReview:0,
  });
  assert.equal(reportListingTotals([{...imported,summary:{...summary,rejected:4}}]),null);
  assert.equal(reportListingTotals([{...older,links:[{...pending,reviewStatus:"Under Review"}]}]).underReview,1);
  assert.equal(reportListingTotals([{...older,links:[{...unknown,pendingDetails:false}]}]).underReview,1);
});

test("listing decisions split partially approved cases and balance to the reported total", () => {
  const example = (status,listings,approved,rejected) => ({status,links:[],summary:{listings,approved,rejected,sellers:1}});
  const result = reportListingTotals([
    example("Approved",912,912,0),
    example("Partially Approved",34,2,32),
    example("Rejected",32,0,32),
    example("Under Review",3,0,0),
    example("Withdrawn",5,0,0),
    example(null,6,0,0),
  ]);
  assert.deepEqual(result, {
    reported:992, approved:914, rejected:64, underReview:14,
  });
});

test("calendar year totals exclude other years and report available submission bounds", () => {
  const older = { createdOn: "2025-12-31" };
  const october = { createdOn: "2026-10-15" };
  const december = { createdOn: "2026-12-29" };
  assert.deepEqual(fakeSellerAnnualCases([december, older, { createdOn: null }, october, { createdOn: "2027-01-01" }], "2026"),
    { cases: [december, october], first: "2026-10-15", last: "2026-12-29" });
});

test("weekly listing progress uses Monday submission weeks and preserves undated outcomes", () => {
  const summary = (createdOn, listings, approved, rejected) => ({
    createdOn, links: [], summary: { sellers: 1, listings, approved, rejected },
  });
  const cases = [
    summary("2027-01-04", 3, 1, 1),
    summary("2026-12-31", 1, 1, 0),
    { createdOn: "2027-01-03", links: [{ reviewStatus: "Rejected" }, { reviewStatus: null }] },
    summary(null, 2, 1, 0),
    summary("2027-02-30", 1, 0, 1),
  ];

  const progress = reportListingProgress(cases);
  assert.deepEqual(progress.totals, reportListingTotals(cases));
  assert.deepEqual(progress.undated, { reported: 3, approved: 1, rejected: 1, underReview: 1 });
  assert.deepEqual(progress.weeks, [
    { week: Date.parse("2026-12-28"), reported: 3, approved: 1, rejected: 1, underReview: 1 },
    { week: Date.parse("2027-01-04"), reported: 3, approved: 1, rejected: 1, underReview: 1 },
  ]);
  assert.equal(reportListingProgress([summary("2027-01-04", 1, 1, 1)]), null);
});

test("case outcome metrics use case statuses and preserve non-decision states in the cohort", () => {
  const cases = ["Approved", "Partially Approved", "Rejected", "Under Review", "Withdrawn", "Pending", null]
    .map(status => ({ status, links: [{ reviewStatus: "Approved" }] }));
  const { byStatus, submitted, decided, approvedOrPartial } = reportCaseOutcomeCounts(cases);
  assert.equal(submitted, 7);
  assert.equal(decided, 3);
  assert.equal(approvedOrPartial, 2);
  assert.equal(byStatus.get("Under Review"), 1);
  assert.equal(byStatus.get("Withdrawn"), 1);

  const rejectedOnly = reportCaseOutcomeCounts(cases.filter(item => item.status === "Rejected"));
  assert.equal(rejectedOnly.decided, 1);
  assert.equal(rejectedOnly.approvedOrPartial, 0);

  const empty = reportCaseOutcomeCounts([]);
  assert.deepEqual([empty.submitted, empty.decided, empty.approvedOrPartial], [0, 0, 0]);
});
