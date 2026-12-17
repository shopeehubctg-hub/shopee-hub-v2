import {monthlyDDayLeadInPrices, savedMonthlyDDayAnchor} from '../../../package-dday';
import {eq} from 'drizzle-orm';
import type {getDb} from '../../../../db';
import {packages,packageVersions,packagePrices,packagePlatformSkus,packageAuditLog} from '../../../../db/schema';
import type {CalculatorSnapshot} from '../../../calculator-types';
import type {RecurringCampaignRule} from '../../../recurring-campaign';
import type {MarketCode} from '../../../markets';
import {endedPackagePeriods,endedPackageSettings} from '../../../package-ending';
import {packageLifecycleStatus} from '../../../package-lifecycle';
import {repriceReplacement,replacementEvidence,replacementListings,threeRepriceTypes} from '../../../package-repricing';
import {listingSkuConflict} from '../listing-sku-conflict';

type Transaction = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>['transaction']>[0]>[0];
type Package = typeof packages.$inferSelect;
type Version = typeof packageVersions.$inferSelect;
type Price = typeof packagePrices.$inferSelect;
type Listing = typeof packagePlatformSkus.$inferSelect;

export type ReplacementInput = {originalPrice:number; listingSkus:string[]};
export function readReplacement(value: unknown): ReplacementInput | undefined {
  if (value === undefined) return;
  const input = value as Partial<ReplacementInput> | null;
  if (!input || typeof input.originalPrice !== 'number' || !Number.isFinite(input.originalPrice)
      || !Array.isArray(input.listingSkus) || !input.listingSkus.length || input.listingSkus.length > 100
      || input.listingSkus.some(sku => typeof sku !== 'string' || !sku.trim() || sku.trim().length > 150)) {
    throw Error('Enter an Original Price and one new Listing SKU for each listing.');
  }
  return {originalPrice:input.originalPrice, listingSkus:input.listingSkus.map(sku=>sku.trim())};
}

export async function replaceActivePackage(
  tx: Transaction, item: Package, previous: Version, prices: Price[], savedListings: Listing[],
  scenarios: CalculatorSnapshot[], input: ReplacementInput, options: {
    today:string; market:MarketCode; requestId:string; hash:string; actor:string;
    reference:{id:string;createdAt:string;actor:string};
  },
) {
  const {today,market,requestId,hash,actor,reference} = options;
  const listings = replacementListings(savedListings);
  const lower = (value:string)=>value.toLowerCase();
  const inputs = input.listingSkus.map(lower);
  if (inputs.length !== listings.length || new Set(inputs).size !== inputs.length
      || listings.some(line => inputs.includes(lower(line.packageSku)))) {
    throw Error('Enter a different new Listing SKU for every existing listing.');
  }
  const newListings = listings.map((row,index)=>({platform:row.platform,packageSku:input.listingSkus[index]}));
  const primary = newListings[listings.findIndex(row=>row.packageSku===item.packageSku)] ?? newListings[0];
  const conflict = await listingSkuConflict(tx,item.storeId,[primary,...newListings.filter(line=>line!==primary)]);
  if (conflict) throw Error(conflict);

  const futurePrices = prices.filter(price=>price.effectiveTo===null||price.effectiveTo>=today).map(price=>price.effectiveFrom<today
    ? {...price,effectiveFrom:today,promotionType:'custom' as const} : price);
  // Keep elapsed periods on the old package. Keep current and upcoming dates on the new one.
  const sourceSettings = previous.calculatorSettings;
  const state = repriceReplacement(futurePrices,sourceSettings,scenarios,input.originalPrice);
  const recurring = state.recurring as RecurringCampaignRule | null;
  const newRecurring = recurring && (!recurring.endDate || recurring.endDate>=today)
    ? {...recurring,startDate:recurring.startDate<today?today:recurring.startDate} : null;
  const evidence = replacementEvidence({...state.splitSettings,scenarios},scenarios,[...threeRepriceTypes],{...reference,...state.amounts},state.prices,actor);
  const metadata = {name:item.name,market:item.market,channel:item.channel,packageSku:primary.packageSku};
  const summary = `Replaces ${item.packageSku} · Calculator prices for all three periods`;
  const leadIns=[...new Set(monthlyDDayLeadInPrices(state.prices,sourceSettings?._monthlyDDayLeadIns).map(savedMonthlyDDayAnchor))];
  const settings = {
    ...Object.fromEntries(Object.entries(state.splitSettings).filter(([key])=>!key.startsWith('_'))),
    _packageMetadata:metadata,_pricingMode:'split_normal',_samePricing:false,_packageEnded:false,
    _normalMonthlyRule:state.normalRule,_recurringCampaign:newRecurring,
    _longTermLifecycle:sourceSettings?._longTermLifecycle===true,
    ...(leadIns.length?{_monthlyDDayLeadIns:leadIns}:{}),
    scenarios:evidence.scenarios,_pricingEvidence:{...evidence,recommendations:scenarios},
    _packageHistorySummary:{schema:1,summary},
  };
  const newStatus = packageLifecycleStatus(state.prices,settings,today);
  if (newStatus !== 'active') throw Error('The replacement needs an active pricing period.');
  const now = new Date().toISOString();
  const newVersionId = crypto.randomUUID(), oldVersionId = crypto.randomUUID();
  const version = previous.version + 1;
  const endedPrices = endedPackagePeriods(prices,today);
  const endedSettings = {...endedPackageSettings(previous.calculatorSettings,now,today,actor,market),
    _calculatorReprice:{requestId,hash,actor,exportId:reference.id,replacementPackageId:requestId},
    _packageHistorySummary:{schema:1,summary:`Package ended and replaced by Listing SKU ${primary.packageSku}`},
  };
  const primaryPeriod = state.prices.find(price=>price.effectiveTo===null) ?? state.prices.find(price=>price.priceType==='campaign')!;
  await tx.insert(packages).values({
    id:requestId,tenantId:item.tenantId,storeId:item.storeId,...metadata,status:newStatus,createdBy:actor,updatedAt:now,
  });
  await tx.insert(packageVersions).values([
    {id:newVersionId,packageId:requestId,version:1,components:previous.components,promotionType:primaryPeriod.promotionType,
      addedComponents:previous.components,sheetSyncStatus:'pending',calculatorSettings:settings,
      changeNote:summary,effectiveFrom:primaryPeriod.effectiveFrom,effectiveTo:primaryPeriod.effectiveTo,createdBy:actor},
    {id:oldVersionId,packageId:item.id,version,components:previous.components,promotionType:'custom',sheetSyncStatus:'pending',
      calculatorSettings:endedSettings,changeNote:endedSettings._packageHistorySummary.summary,
      effectiveFrom:endedPrices.reduce((first,price)=>price.effectiveFrom<first?price.effectiveFrom:first,today),effectiveTo:today,createdBy:actor},
  ]);
  const copyPrice = (price:Price,packageId:string,versionId:string) => ({
    ...price,id:crypto.randomUUID(),packageId,versionId,createdBy:actor,createdAt:now,
  });
  await tx.insert(packagePrices).values([
    ...state.prices.map(price=>copyPrice(price,requestId,newVersionId)),
    ...endedPrices.map(price=>copyPrice(price,item.id,oldVersionId)),
  ]);
  await tx.insert(packagePlatformSkus).values([
    ...newListings.map(line=>({...line,id:crypto.randomUUID(),packageId:requestId,versionId:newVersionId,storeId:item.storeId})),
    ...listings.map(line=>({...line,id:crypto.randomUUID(),versionId:oldVersionId,createdAt:now})),
  ]);
  await tx.update(packages).set({status:'expired',updatedAt:now}).where(eq(packages.id,item.id));
  await tx.insert(packageAuditLog).values([
    {packageId:requestId,action:'created',detail:summary,actor},
    {packageId:item.id,action:'ended',detail:endedSettings._packageHistorySummary.summary,actor},
  ]);
  return {packageId:item.id,version,sheetSyncStatus:'pending',replayed:false,
    replacementPackageId:requestId,replacementSheetSyncStatus:'pending'};
}
