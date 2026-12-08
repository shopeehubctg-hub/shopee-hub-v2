import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { normalizePaymentReport, PAYMENT_METHOD_ORDER, reportPeriod, reportShare } from "../app/payment-gateway-model.mjs";
import auditedRoster from "../app/account-roster-data.json" with { type: "json" };

export const sourceFolder = "1wJ_rMC0ujB5EQ_3GwsrDx4CT2-dk2Mc_";
export const reportFolder = "1-BHUtQj03LbtyAW0rZVMl_XAa41oyDtU";
const templateId = "1VGmrHTwVjNxqQfGBX6lPMLMT7fc6TQvjnqnHDYUY8Y8";
const rosterId = "10UsGESr3gu87Lx2AASt82kqOyBXL1uru5AJsETzzrAY";
const drive = "https://www.googleapis.com/drive/v3";
const sheets = "https://sheets.googleapis.com/v4/spreadsheets";
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const slice = (title, range) => encodeURIComponent(`${quote(title)}!${range}`);
const meta = "paymentGatewayStoreId";
const exemplar = "MCS Skincare by CTG4u";
const zero = "Funffy by CTG4u";
const asJson = (body, method = "POST") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const tokenEndpoint = "https://oauth2.googleapis.com/token";

function credentialGrant(credentials) {
  if (credentials.type === "authorized_user") {
    const { client_id, client_secret, refresh_token } = credentials;
    if (!client_id || !client_secret || !refresh_token) throw new Error("Invalid Google user OAuth credential");
    return new URLSearchParams({ grant_type: "refresh_token", client_id, client_secret, refresh_token });
  }
  if (credentials.type !== "service_account" || !credentials.client_email || !credentials.private_key)
    throw new Error("Invalid Google service account credential");
  const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const assertion = base64({ alg: "RS256", typ: "JWT" }) + "." + base64({
    iss: credentials.client_email, scope: "https://www.googleapis.com/auth/drive",
    aud: tokenEndpoint, iat: now, exp: now + 3600,
  });
  const sign = createSign("RSA-SHA256"); sign.update(assertion); sign.end();
  return new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: assertion + "." + sign.sign(credentials.private_key, "base64url") });
}

export async function googleClient(credentialFile) {
  if (!credentialFile) throw new Error("Configure the approved Google credential path");
  const credentials = JSON.parse(await readFile(credentialFile, "utf8"));
  let accessToken, expiresAt = 0, pendingExchange;
  async function exchange() {
    const token = await fetch(tokenEndpoint, { method: "POST", body: credentialGrant(credentials),
      signal: AbortSignal.timeout(30_000), redirect: "error" });
    if (!token.ok) throw new Error(`Google credential exchange failed (HTTP ${token.status})`);
    const { access_token, expires_in } = await token.json();
    if (typeof access_token !== "string" || !access_token || !Number.isFinite(expires_in) || expires_in <= 0)
      throw new Error("Google credential exchange returned an invalid token");
    accessToken = access_token;
    expiresAt = Date.now() + expires_in * 1000;
    return accessToken;
  }
  function tokenForRequest() {
    if (Date.now() + 30_000 < expiresAt) return accessToken;
    pendingExchange ??= exchange().finally(() => { pendingExchange = undefined; });
    return pendingExchange;
  }
  await tokenForRequest();
  return async (url, options = {}) => {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, {
        ...options, headers: { Authorization: "Bearer " + await tokenForRequest(), ...options.headers },
        signal: AbortSignal.timeout(40_000), redirect: "error",
      });
      if (response.status === 429 && attempt < 4) {
        const retryAfter = Number(response.headers.get("retry-after")) * 1000;
        await response.body?.cancel();
        await pause(Math.min(60_000, Math.max(retryAfter || 0, 5000 * 2 ** attempt)) + Math.random() * 1000);
        continue;
      }
      if (!response.ok) throw new Error(`Google ${options.method ?? "GET"} failed (HTTP ${response.status})`);
      if (options.binary) return Buffer.from(await response.arrayBuffer());
      if (response.status === 204) return null;
      return response.json();
    }
  };
}

async function list(google, q) {
  const result = [];
  let pageToken;
  do {
    const params = new URLSearchParams({ q: "trashed = false and " + q,
      fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,parents,modifiedTime,appProperties)",
      pageSize: "100", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await google(`${drive}/files?${params}`);
    if (page.incompleteSearch) throw new Error("Google Drive reported an incomplete source search");
    result.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return result;
}

export async function driveIncomeFiles(google, month) {
  const { from, to } = reportPeriod(month);
  const prefix = `Income.released.my.${from.replaceAll("-", "")}_${to.replaceAll("-", "")}`;
  const files = await list(google, "name contains " + quote(prefix));
  const ancestry = new Map([[sourceFolder, Promise.resolve(true)]]);
  function isInside(id, route = new Set()) {
    if (route.has(id)) return Promise.resolve(false);
    if (!ancestry.has(id)) {
      const branch = new Set([...route, id]);
      ancestry.set(id, google(`${drive}/files/${id}?fields=parents&supportsAllDrives=true`).then(async (folder) => {
        for (const parent of folder.parents ?? []) if (await isInside(parent, branch)) return true;
        return false;
      }));
    }
    return ancestry.get(id);
  }
  const candidates = files.filter((file) => file.name.startsWith(prefix) && file.mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const checks = await Promise.all(candidates.map(async (file) => ({
    file, inside: (await Promise.all((file.parents ?? []).map(id => isInside(id)))).some(Boolean),
  })));
  return checks.filter(({ inside }) => inside).map(({ file }) => file);
}

export const downloadIncomeFile = (google, id) => google(`${drive}/files/${id}?alt=media&supportsAllDrives=true`, { binary: true });
export async function expectedUsernames(google) {
  const ranges = new URLSearchParams([["ranges","Internal!A2:C1000"],["ranges","'Shopee Hub'!A2:C1000"]]);
  const { valueRanges } = await google(`${sheets}/${rosterId}/values:batchGet?${ranges}`);
  const markets = new Map();
  for (const row of auditedRoster.rows) {
    for (const candidate of row.candidates) {
      const username = candidate.username.toLowerCase();
      const known = markets.get(username) ?? new Set();
      known.add(row.market);
      markets.set(username, known);
    }
  }
  const expected = new Set();
  for (const { values = [] } of valueRanges) {
    for (const [name, seller, archive] of values) {
      if (archive !== "All Statement" || typeof seller !== "string" || !seller.trim()) continue;
      const username = seller.trim().toLowerCase();
      const known = markets.get(username);
      const otherMarket = known ? !known.has("MY") : /\b(?:SG|Singapore)\s*$/i.test(name ?? "");
      if (!otherMarket) expected.add(username);
    }
  }
  return [...expected];
}

const batch = (google, id, requests) => google(`${sheets}/${id}:batchUpdate`, asJson({ requests }));
const grid = (sheetId, row, col, height, width) => ({ sheetId, startRowIndex: row, endRowIndex: row+height, startColumnIndex: col, endColumnIndex: col+width });
const dim = (sheetId, col, pixelSize) => ({updateDimensionProperties:{range:{sheetId,dimension:"COLUMNS",startIndex:col,endIndex:col+1},properties:{pixelSize},fields:"pixelSize"}});
const readValues = (google, id, title, range) => google(`${sheets}/${id}/values/${slice(title,range)}?valueRenderOption=UNFORMATTED_VALUE`).then((r)=>r.values ?? []);
const info = (google, id) => google(`${sheets}/${id}?fields=sheets(properties,charts,developerMetadata)`);
const rowFor = (template, index) => template.data?.[0]?.rowData?.[index - 1]?.values ?? [];
function styled(template, sourceRow, values, width, max = width) {
  const styles = rowFor(template, sourceRow);
  return { values: Array.from({ length: width }, (_, i) => {
    const value = values[i], cell = {};
    const format = styles[Math.min(i+1,max)-1]?.userEnteredFormat;
    if (format) cell.userEnteredFormat = format;
    if (typeof value === "number") cell.userEnteredValue = { numberValue: value };
    if (typeof value === "string") cell.userEnteredValue = { stringValue: value };
    return cell;
  }) };
}
const update = (id, rows, width) => ({ updateCells:{range:grid(id,0,0,rows.length,width),rows,fields:"userEnteredValue,userEnteredFormat"} });
const safeName = (name) => name.replace(/[\u0000-\u001f]/g, "").replace(/[\[\]*?/\\:]/g, "-").slice(0, 78).trim();
const monthTitle = (month) => new Date(month + "-01T00:00:00Z").toLocaleDateString("en", { month:"long",year:"numeric",timeZone:"UTC" });
const storePeriodLabel = (month) => {
  const { from, to } = reportPeriod(month);
  return "Payment Gateway Breakdown - " + monthTitle(month) + " (" + from + " to " + to + ")";
};

export async function openMonthlyWorkbook(google, month) {
  const title = "Shopee_Payment_Gateway_" + monthTitle(month).replace(" ", "");
  const files = await list(google, `${quote(reportFolder)} in parents and name = ${quote(title)}`);
  if (files.length > 1 || files[0] && files[0].appProperties?.paymentGatewayMonth !== month)
    throw new Error("Monthly workbook already exists without a verified automation marker; review it before writing");
  let id = files[0]?.id;
  if (!id) {
    const file = await google(`${drive}/files?supportsAllDrives=true&fields=id,parents,mimeType`, asJson({
      name:title, parents:[reportFolder], mimeType:"application/vnd.google-apps.spreadsheet", appProperties:{paymentGatewayMonth:month},
    }));
    if (file.mimeType !== "application/vnd.google-apps.spreadsheet" || !file.parents.includes(reportFolder))
      throw new Error("New monthly workbook is outside the requested Drive folder");
    id = file.id;
  }
  const { sheets: tabs } = await info(google, id);
  if (tabs.length === 1 && tabs[0].properties.title !== "Summary") {
    const sheetId = tabs[0].properties.sheetId;
    await batch(google, id, [{ updateSheetProperties:{properties:{sheetId,title:"Summary",gridProperties:{hideGridlines:true}},fields:"title,gridProperties.hideGridlines"} }]);
  }
  const params = new URLSearchParams([["ranges","Summary!A1:J37"],["ranges",`${quote(exemplar)}!A1:C22`],
    ["ranges",`${quote(zero)}!A1:C16`],["includeGridData","true"],["fields","properties(spreadsheetTheme),sheets(properties,data(rowData(values(userEnteredFormat))))"]]);
  const [template, chartMetadata] = await Promise.all([google(`${sheets}/${templateId}?${params}`), info(google, templateId)]);
  const [summary, store, empty] = ["Summary", exemplar, zero].map(title => template.sheets.find(sheet => sheet.properties.title === title));
  // Sheets omits charts anchored outside the requested cell ranges.
  const charts = chartMetadata.sheets.find(sheet => sheet.properties.title === exemplar)?.charts ?? [];
  const payment = charts.find(chart => chart.spec.title.startsWith("Payment Method"));
  const instalment = charts.find(chart => chart.spec.title.startsWith("SPayLater"));
  if (!summary || !store || !empty || !payment?.spec.pieChart || !instalment?.spec.pieChart)
    throw new Error("The approved monthly template is missing a required tab or pie chart");
  await batch(google, id, [{updateSpreadsheetProperties:{properties:{spreadsheetTheme:template.properties.spreadsheetTheme},fields:"spreadsheetTheme"}}]);
  return { id, month, summary, store, empty, charts:{ payment, instalment } };
}

function chartRequests(chartTemplate, existing, sheetId, title, header, count, column) {
  const given = existing.find((chart) => chart.position?.overlayPosition?.anchorCell?.columnIndex === column);
  const anchorCell = { sheetId, rowIndex: count ? 4 : 100, columnIndex:column };
  const move = given ? {updateEmbeddedObjectPosition:{objectId:given.chartId,
    newPosition:{overlayPosition:{anchorCell}},fields:"anchorCell"}} : null;
  if (!count) return move ? [move] : [];
  const chart = structuredClone(chartTemplate);
  const range = (col) => ({sourceRange:{sources:[grid(sheetId,header-1,col,count+1,1)]}});
  chart.spec.title = title;
  chart.spec.pieChart.domain = range(0);
  chart.spec.pieChart.series = range(1);
  chart.position.overlayPosition.anchorCell = anchorCell;
  return given ? [{updateChartSpec:{chartId:given.chartId,spec:chart.spec}},move]
    : [{addChart:{chart:{spec:chart.spec,position:chart.position}}}];
}

export async function writeStoreSheet(google, book, store, report) {
  const { sheets: tabs } = await info(google, book.id);
  const found = tabs.filter((t) => t.developerMetadata?.some((entry) => entry.metadataKey === meta && entry.metadataValue === store.storeId));
  if (found.length > 1) throw new Error("Multiple monthly tabs have the same Dashboard store ID");
  let tab = found[0];
  const create = [];
  if (!tab) {
    const original = safeName(store.storeName);
    const title = !original || original === "Summary" || tabs.some((t)=>t.properties.title===original)
      ? `${original || "Store"} (${store.storeId.slice(-15)})` : original;
    const ids = new Set(tabs.map(t=>t.properties.sheetId));
    let sheetId = 1;
    while (ids.has(sheetId)) sheetId++;
    create.push(
      {addSheet:{properties:{sheetId,title,gridProperties:{hideGridlines:true,rowCount:140,columnCount:26}}}},
      {createDeveloperMetadata:{developerMetadata:{metadataKey:meta,metadataValue:store.storeId,location:{sheetId},visibility:"DOCUMENT"}}},
      dim(sheetId,0,215),dim(sheetId,1,75),dim(sheetId,2,108),
    );
    tab = {properties:{sheetId,title},charts:[]};
  }
  const { sheetId, title } = tab.properties;
  const titleMonth = monthTitle(book.month);
  const rows = Array.from({length:110},()=>styled(book.store,0,[],3));
  const set = (index, style, values, template=book.store) => { rows[index-1] = styled(template,style,values,3); };
  set(1,1,[store.storeName]);
  set(2,2,[storePeriodLabel(book.month)]);
  set(3,3,["Total Orders:",report.totalOrders]);
  set(5,5,["Payment Method","Orders","% of Total"]);
  const methodTotal = 6+report.methods.length;
  report.methods.forEach(({label,orders},i)=>set(i+6,6,[label,orders,reportShare(orders,report.totalOrders)]));
  set(methodTotal,13,["Grand Total",report.totalOrders,report.totalOrders?1:null]);
  const planHeader = methodTotal+3;
  set(planHeader,16,["SPayLater Instalment Plan","Orders","% of SPayLater"]);
  report.installments.forEach(({label,orders},i)=>set(planHeader+i+1,17,[label,orders,reportShare(orders,report.spayLaterOrders)]));
  if (report.spayLaterOrders) set(planHeader+report.installments.length+1,22,["Grand Total",report.spayLaterOrders,1]);
  else set(planHeader+1,15,["No SPayLater orders this period"],book.empty);
  await batch(google,book.id,[...create,update(sheetId,rows,3),
    ...chartRequests(book.charts.payment,tab.charts??[],sheetId,"Payment Method - "+titleMonth,5,report.methods.length,4),
    ...chartRequests(book.charts.instalment,tab.charts??[],sheetId,"SPayLater Instalment Plan - "+titleMonth,planHeader,report.installments.length,12),
  ]);
  return { title, sheetId };
}

export async function readStoreSheet(google, book, tab) {
  const rows = await readValues(google,book.id,tab.title,"A1:C110");
  const split = rows.findIndex((row)=>row[0]==="SPayLater Instalment Plan");
  const methodTotal = rows.findIndex((row)=>row[0]==="Grand Total");
  const planTotal = rows.findIndex((row,i)=>i>split&&row[0]==="Grand Total");
  if (rows[1]?.[0] !== storePeriodLabel(book.month) || rows[2]?.[0] !== "Total Orders:"
      || rows[4]?.[0] !== "Payment Method" || methodTotal < 5 || split !== methodTotal + 3
      || rows[2][1] !== rows[methodTotal][1]) throw new Error("Google Sheet period or order totals could not be verified");
  const methods=rows.slice(5,methodTotal), installments=planTotal<0?[]:rows.slice(split+1,planTotal);
  const counts=(data)=>data.map(([label,orders])=>({label,orders}));
  const report=normalizePaymentReport({ month:book.month,totalOrders:rows[2][1],verifiedZero:rows[2][1]===0,
    methods:counts(methods),installments:counts(installments) });
  const shareMatches=(actual,expected)=>typeof actual==="number" && Math.abs(actual-expected)<1e-10;
  const sharesMatch=(data,total)=>data.every(([,orders,share])=>shareMatches(share,reportShare(orders,total)));
  const planMatches=report.spayLaterOrders
    ? planTotal>split && rows[planTotal][1]===report.spayLaterOrders && shareMatches(rows[planTotal][2],1)
    : planTotal<0 && rows[split+1]?.[0]==="No SPayLater orders this period";
  if (!planMatches || (report.totalOrders>0 && !shareMatches(rows[methodTotal][2],1))
      || !sharesMatch(methods,report.totalOrders) || !sharesMatch(installments,report.spayLaterOrders))
    throw new Error("Google Sheet percentages or SPayLater totals could not be verified");
  return report;
}

export async function updateMonthlySummary(google, book, coverage) {
  const { sheets: tabs } = await info(google,book.id);
  const summary = tabs.find((tab)=>tab.properties.title==="Summary");
  const managed=tabs.flatMap(tab=>tab.developerMetadata?.filter(entry=>entry.metadataKey===meta)
    .map(entry=>({tab,storeId:entry.metadataValue}))??[]);
  const duplicate=new Set(managed.filter(({storeId},i)=>managed.findIndex(item=>item.storeId===storeId)!==i).map(item=>item.storeId));
  const checked=[];
  for(let i=0;i<managed.length;i+=5) checked.push(...await Promise.all(managed.slice(i,i+5).map(async ({tab,storeId}) => {
    try {
      if(duplicate.has(storeId)) throw new Error("Multiple monthly tabs have the same Dashboard store ID");
      const report = await readStoreSheet(google,book,tab.properties);
      const name = await readValues(google,book.id,tab.properties.title,"A1");
      return {storeId,name:name[0]?.[0] ?? tab.properties.title,report};
    } catch(error) { return {storeId,error:error.message}; }
  })));
  const read=checked.filter(row=>row.report);
  const extra=[...new Set(read.flatMap(({report})=>report.methods.map(row=>row.label)).filter(label=>!PAYMENT_METHOD_ORDER.includes(label)))].sort();
  const methods=[...PAYMENT_METHOD_ORDER,...extra];
  const result=read.sort((a,b)=>a.name.localeCompare(b.name,"en")).map(({name,report})=>
    [name,report.totalOrders,...methods.map(method=>report.methods.find(row=>row.label===method)?.orders??0)]);
  if(result.some(row=>row.slice(2).reduce((sum,value)=>sum+value,0)!==row[1])) throw new Error("Summary payment counts do not match order totals");
  const month = monthTitle(book.month), period = reportPeriod(book.month), width=2+methods.length, style=book.summary;
  const rows = [styled(style,1,[`Shopee Payment Gateway Summary - ${month}`],width,10),
    styled(style,2,[`${period.from} to ${period.to} | Source: Shopee Income Released reports`],width,10),styled(style,0,[],width),
    styled(style,4,["Store","Total Orders",...methods.map(method=>method==="Credit / Debit Card"?"Credit/Debit Card":method)],width,10),
    ...result.map(row=>styled(style,5,row,width,10)),
    styled(style,0,[],width),styled(style,37,[coverage],width,10)];
  while(rows.length<145)rows.push(styled(style,0,[],width));
  const id=summary.properties.sheetId;
  const columnCount=Math.max(width,summary.properties.gridProperties.columnCount);
  const requests=[{updateSheetProperties:{properties:{sheetId:id,gridProperties:{columnCount}},fields:"gridProperties.columnCount"}},
    ...(columnCount>width?[{repeatCell:{range:grid(id,0,width,rows.length,columnCount-width),cell:{},fields:"userEnteredValue,userEnteredFormat"}}]:[]),
    update(id,rows,width),dim(id,0,235),dim(id,3,130),dim(id,5,130),dim(id,6,125),dim(id,9,205),dim(id,10,165)];
  await batch(google,book.id,requests);
  const a1Col=(index)=>index<=26?String.fromCharCode(64+index):a1Col(Math.floor((index-1)/26))+a1Col((index-1)%26+1);
  const saved=await readValues(google,book.id,"Summary",`A5:${a1Col(width)}${4+Math.max(1,result.length)}`);
  if (result.length&&JSON.stringify(saved)!==JSON.stringify(result)) throw new Error("Google Summary read-back did not match store reports");
  return {count:result.length, verifiedStoreIds:new Set(read.map(row=>row.storeId)), errors:checked.filter(row=>row.error)};
}
