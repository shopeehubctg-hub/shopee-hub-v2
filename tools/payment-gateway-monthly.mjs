import { parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { normalizePaymentReport, previousMalaysiaMonth, validReportMonth } from "../app/payment-gateway-model.mjs";
import { signPaymentJob } from "../app/payment-gateway-signature.mjs";
import { loadLocalReports, readIncomeReleased, selectUniqueReports, sourceUsername } from "./payment-gateway-source.mjs";
import { downloadIncomeFile, driveIncomeFiles, expectedUsernames, googleClient, openMonthlyWorkbook,
  readStoreSheet, updateMonthlySummary, writeStoreSheet } from "./payment-gateway-google.mjs";

const production = "https://shopee-hub-v2-260731.vercel.app/api/admin/payment-gateway";
const same = (left,right) => JSON.stringify(normalizePaymentReport(left)) === JSON.stringify(normalizePaymentReport(right));
const message = (error) => error instanceof Error ? error.message : String(error);
const tally = (reports) => ({
  stores:reports.length,
  orders:reports.reduce((sum,x)=>sum+x.report.totalOrders,0),
  spayLaterOrders:reports.reduce((sum,x)=>sum+x.report.spayLaterOrders,0),
});

async function chunks(items, size, action) {
  const results = [];
  for (let i=0; i<items.length; i+=size) results.push(...await Promise.all(items.slice(i,i+size).map(action)));
  return results;
}

async function dashboard(body) {
  const secret = process.env.PAYMENT_GATEWAY_IMPORT_SECRET;
  if (!secret) throw new Error("The authorized Dashboard import secret is unavailable");
  const payload = JSON.stringify(body), time = String(Date.now());
  const response = await fetch(production, {method:"POST",headers:{"Content-Type":"application/json","x-payment-time":time,
    "x-payment-signature":signPaymentJob(secret,"production",time,payload)},body:payload,redirect:"error",signal:AbortSignal.timeout(35_000)});
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || `Dashboard returned HTTP ${response.status}`);
  return value;
}

async function sources(google, month) {
  const files = await driveIncomeFiles(google, month);
  const records = await chunks(files,6,async(file)=>{
    try {
      return {...readIncomeReleased(await downloadIncomeFile(google,file.id),month),source:file.id,updatedAt:file.modifiedTime};
    } catch(error) { return {source:file.id,error:message(error)}; }
  });
  return selectUniqueReports(records);
}

async function run() {
  const { values } = parseArgs({ options:{
    month:{type:"string"}, "raw-dir":{type:"string"}, store:{type:"string"}, publish:{type:"boolean",default:false},
  }});
  const month = values.month ?? previousMalaysiaMonth();
  if (!validReportMonth(month) || month > previousMalaysiaMonth()) throw new Error("Choose a completed Malaysian report month");
  const selected = values.store ? sourceUsername(values.store) : null;
  if (values["raw-dir"] && values.publish) throw new Error("Local workbooks are supported for a read-only dry run");
  const google = values["raw-dir"] ? null : await googleClient(process.env.PAYMENT_GOOGLE_CREDENTIALS);
  const raw = google ? await sources(google,month) : await loadLocalReports(values["raw-dir"],month);
  const reports = raw.reports.filter((row)=>!selected||row.username===selected);
  if (!values.publish) {
    console.log(JSON.stringify({mode:"dry-run",month,...tally(reports),errors:raw.errors},null,2));
    if (raw.errors.length || !reports.length) process.exitCode=2;
    return;
  }

  if (!google) throw new Error("Google Drive access is required for publication");
  const leaseOwner = randomUUID();
  await dashboard({ action:"acquire", month, leaseOwner });
  try {
    await publishMonthly(google, month, selected, reports, raw, leaseOwner);
  } finally {
    try { await dashboard({ action:"release", month, leaseOwner }); }
    catch (error) { console.error("Could not release the publication lease. It will expire automatically.", message(error)); process.exitCode ||= 2; }
  }
}

async function publishMonthly(google, month, selected, reports, raw, leaseOwner) {
  const renew = () => dashboard({ action:"renew", month, leaseOwner });
  const expected = selected ? [selected] : await expectedUsernames(google);
  const names = [...new Set([...expected,...reports.map(row=>row.username)])];
  const identities = new Map(await chunks(names,5,async(username)=>{
    try { return [username,await dashboard({action:"resolve",username,month})]; }
    catch(error) { return [username,{error:message(error)}]; }
  }));
  const present = new Set(reports.map(row=>row.username));
  const missing = expected.filter(username => !present.has(username) && identities.get(username)?.storeId);
  const review = [...raw.errors,...names.filter(username=>identities.get(username)?.error)
    .map(username=>({username,error:identities.get(username).error}))];
  const mapped = new Map();
  for(const row of reports) {
    const identity=identities.get(row.username);
    if(!identity?.storeId) {
      if(identity?.excluded) review.push({username:row.username,error:"A Malaysia report matched a non-Malaysia store"});
      continue;
    }
    if(identity.fingerprint && identity.fingerprint!==row.fingerprint
      && Date.parse(row.updatedAt)<=Date.parse(identity.sourceUpdatedAt)) {
      review.push({username:row.username,error:"A newer Dashboard version already exists"});
      continue;
    }
    const group=mapped.get(identity.storeId)??[];
    group.push({...row,identity});
    mapped.set(identity.storeId,group);
  }
  const ready=[];
  for(const group of mapped.values()){
    if(group.length===1)ready.push(group[0]);
    else for(const row of group)review.push({username:row.username,error:"Multiple files map to one Dashboard store"});
  }
  if(!ready.length){
    console.log(JSON.stringify({month,missing,review,published:[],note:"No stores passed source and identity checks"},null,2));
    process.exitCode=2;
    return;
  }

  await renew();
  const workbook=await openMonthlyWorkbook(google,month), prepared=[];
  for (const row of ready) {
    await renew();
    try {
      const tab=await writeStoreSheet(google,workbook,row.identity,row.report);
      if (!same(await readStoreSheet(google,workbook,tab),row.report)) throw new Error("Store tab read-back differs from source");
      prepared.push({...row,tab});
    } catch(error) { review.push({username:row.username,error:message(error)}); }
  }
  // Verify the master workbook before publishing any store represented in this run.
  await renew();
  const summary=await updateMonthlySummary(google,workbook,
    selected ? "Single-store update. See the monthly run log for source coverage."
      : `Expected stores awaiting Income Released: ${missing.length}. See the monthly run log for other exceptions.`);
  const published=[];
  review.push(...summary.errors);
  for (const row of prepared) {
    const {username,identity,report,fingerprint,updatedAt,tab}=row;
    if (!summary.verifiedStoreIds.has(identity.storeId)) continue;
    await renew();
    const key={username,month,storeId:identity.storeId};
    try {
      const saved=await dashboard({...key,action:"publish",report,fingerprint,updatedAt,expectedVersion:identity.version,leaseOwner,
        workbookId:workbook.id,sheetGid:tab.sheetId});
      const live=await dashboard({...key,action:"read"});
      const sheet=await readStoreSheet(google,workbook,tab);
      if(live.storeId!==identity.storeId||live.month!==month||live.fingerprint!==fingerprint
        || live.version!==saved.version||!same(live.report,report)||!same(sheet,report))
        throw new Error("Dashboard or Google Sheet cross-check failed");
      published.push({username,storeId:identity.storeId,orders:report.totalOrders,spayLater:report.spayLaterOrders,outcome:saved.outcome});
    } catch(error) { review.push({username,error:message(error)}); }
  }
  console.log(JSON.stringify({month,workbook:`https://docs.google.com/spreadsheets/d/${workbook.id}/edit`,
    workbookStores:summary.count,published,missing,review},null,2));
  if(missing.length||review.length)process.exitCode=2;
}

run().catch(error=>{ console.error(message(error));process.exitCode=1; });
