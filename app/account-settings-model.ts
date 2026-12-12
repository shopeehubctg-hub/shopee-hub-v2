import {ACCOUNT_UNIT_CROSSWALK,projectAccountUnitCrosswalk} from './account-unit-crosswalk';
import {MARKET_CONFIG,MARKET_CODES} from './markets';
import { cents, previousMonth } from './account-ledger';
import type { AccountCurrency, AccountFeeRule, AccountResponse,AccountStoreRow } from './account-contract';
export type AccountSetting = {id:string;roster_key:string;roster_project:string;legal_entity:string;billing_registered_name?:string|null;currency:AccountCurrency;change_action:'mapping'|'fee_rule'|'company'|'setup';version:string;effective_month:string;store_id:string|null;fee_rule:AccountFeeRule|null;created_at:string;market?:AccountStoreRow['market'];input_currency?:AccountCurrency;client_type?:AccountStoreRow['clientType'];rate_card?:AccountStoreRow['rateCard'];fx_policy?:AccountStoreRow['fxPolicy'];fx_rate?:string|null};
const money=/^\d{1,16}(?:\.\d{1,2})?$/;
export function validateFeeRule(value:unknown,currency:AccountCurrency):AccountFeeRule {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('Choose a monthly fee rule');
  const r=value as Record<string,unknown>;
  if(r.currency!==currency) throw new Error(`Fee currency must be ${currency}`);
  if(!['fixed','percent','tiers'].includes(String(r.type))) throw new Error('Choose fixed, percentage or tiered fee');
  if(!['fixed_monthly','merchandise_subtotal','net_gmv','statement_amount','custom'].includes(String(r.basis))) throw new Error('Choose the fee calculation basis');
  const rule:AccountFeeRule={type:r.type as AccountFeeRule['type'],currency,basis:r.basis as AccountFeeRule['basis']};
  if(r.basis==='custom') { if(typeof r.basisLabel!=='string'||!r.basisLabel.trim()||r.basisLabel.length>120) throw new Error('Describe the custom fee basis'); rule.basisLabel=r.basisLabel.trim(); }
  const decimal=(v:unknown,label:string)=>{if(typeof v!=='string'||!money.test(v))throw new Error(`${label} must be an exact amount with up to 2 decimals`);return `${cents(v)/BigInt(100)}.${String(cents(v)%BigInt(100)).padStart(2,'0')}`;};
  const percentage=(v:unknown)=>{if(typeof v!=='string'||!/^\d{1,3}(?:\.\d{1,6})?$/.test(v)||Number(v)>100) throw new Error('Percentage must be between 0 and 100');return v;};
  if(r.type==='fixed') {if(r.basis!=='fixed_monthly')throw new Error('Fixed fee requires a monthly fixed basis');rule.fixedAmount=decimal(r.fixedAmount,'Monthly fee');}
  else {if(r.basis==='fixed_monthly')throw new Error('Percentage fees require a statement basis');if(r.type==='percent')rule.percent=percentage(r.percent);else{
    if(!Array.isArray(r.tiers)||!r.tiers.length||r.tiers.length>20)throw new Error('Add between 1 and 20 fee tiers');
    let previous=BigInt(-1);
    rule.tiers=r.tiers.map((entry,index)=>{if(!entry||typeof entry!=='object')throw new Error('Invalid fee tier');const from=decimal(entry.from,'Tier start');const amount=cents(from);if(index===0&&amount!==BigInt(0)||amount<=previous)throw new Error('Tiers must start at 0 and increase');previous=amount;return {from,percent:percentage(entry.percent),...(entry.cap!==undefined&&entry.cap!==''?{cap:decimal(entry.cap,'Tier fee cap')}:{})};});
  }}
  if(r.minimum!==undefined&&r.minimum!=='')rule.minimum=decimal(r.minimum,'Minimum fee');
  if(r.cap!==undefined&&r.cap!=='')rule.cap=decimal(r.cap,'Fee cap');
  if(rule.minimum&&rule.cap&&cents(rule.minimum)>cents(rule.cap))throw new Error('Minimum fee cannot exceed the cap');
  if(rule.minimum&&rule.tiers?.some(tier=>tier.cap!==undefined&&cents(rule.minimum!)>cents(tier.cap)))throw new Error('Minimum fee cannot exceed a tier cap');
  return rule;
}
/** Store-owned billing units retain their canonical identity; roster units may be manually remapped. */
export function billingUnitAcceptsStore(unitKey:string,storeId:string|null):boolean{return !unitKey.startsWith('store:')||storeId===unitKey.slice(6);}
export function applyAccountSettings(account:AccountResponse,settings:AccountSetting[],storeNames:Map<string,string>,tenantId=''):AccountResponse {
  const represented=new Set(account.stores.flatMap(row=>[row.rosterKey,row.sourceRosterKey].filter(Boolean)));
  const units=new Map<string,AccountSetting>();
  for(const setting of settings.filter(s=>s.effective_month.slice(0,7)<=account.invoiceMonth).sort((a,b)=>a.effective_month.localeCompare(b.effective_month)||(BigInt(a.version)<BigInt(b.version)?-1:1)))units.set(setting.roster_key,setting);
  for(const setting of units.values())if(!represented.has(setting.roster_key)){account.stores.push({id:setting.roster_key,rosterKey:setting.roster_key,project:setting.roster_project,entity:setting.legal_entity,billingEntity:setting.billing_registered_name??null,market:setting.market??MARKET_CODES.find(market=>MARKET_CONFIG[market].currency===setting.currency),storeId:null,storeName:setting.roster_project,currency:setting.currency,statementMonth:previousMonth(account.invoiceMonth),invoiceMonth:account.invoiceMonth,servicePeriodStart:null,servicePeriodEnd:null,status:'pending_terms',expectedNetFee:null,billed:null,collected:null,outstanding:null});}
  if (tenantId === 'j-packaging' && /^2026-0[1-9]$/.test(account.invoiceMonth)) {
    appendHistoricalClientIdentities(account, settings, storeNames);
  }
  projectAccountUnitCrosswalk(account,settings,storeNames,tenantId);
  for(const row of account.stores) {
    row.market??=MARKET_CODES.find(market=>MARKET_CONFIG[market].currency===row.currency);
    const history=settings.filter(s=>s.roster_key===row.rosterKey).sort((a,b)=>BigInt(a.version)<BigInt(b.version)?-1:1);
    const applicable=history.filter(s=>s.effective_month.slice(0,7)<=account.invoiceMonth).sort((a,b)=>a.effective_month.localeCompare(b.effective_month)||(BigInt(a.version)<BigInt(b.version)?-1:1));
    const mappingHistory=applicable.filter(s=>(s.change_action==='mapping'||s.change_action==='setup'));
    const currentMapping=mappingHistory.filter(s=>billingUnitAcceptsStore(row.rosterKey??row.id,s.store_id)).at(-1);
    if(mappingHistory.length&&!currentMapping&&row.rosterKey?.startsWith('store:')&&!(row.storeId===row.rosterKey.slice(6)&&storeNames.has(row.storeId))){row.storeId=null;row.storeName=row.project;row.mappingStatus='missing';row.mappingReason='Store mapping does not match this billing project.';row.candidates=[];row.status='pending_mapping';}
    const currentRule=applicable.filter(s=>(s.change_action==='fee_rule'||s.change_action==='setup')).at(-1);
    const currentCompany=applicable.filter(s=>s.change_action==='company'||s.change_action==='setup').at(-1);
    if(currentCompany)row.entity=currentCompany.legal_entity;
    const billingName=applicable.filter(s=>(s.change_action==='company'||s.change_action==='setup')&&typeof s.billing_registered_name==='string'&&s.billing_registered_name.trim()).at(-1)?.billing_registered_name;
    row.billingEntity=billingName??row.billingEntity??null;
    const current=applicable.at(-1);
    row.latestSettingsVersion=history.at(-1)?.version??'0';row.appliedSettingsVersion=current?.version??null;row.settingsEffectiveMonth=current?.effective_month.slice(0,7)??null;
    row.rateHistory=history.filter(s=>(s.change_action==='fee_rule'||s.change_action==='setup')).map(s=>({action:'fee_rule',version:s.version,effectiveMonth:s.effective_month.slice(0,7),rule:s.fee_rule,storeId:s.store_id,changedAt:s.created_at}));
    row.mappingEffectiveMonth=currentMapping?.effective_month.slice(0,7)??null;row.rateEffectiveMonth=currentRule?.effective_month.slice(0,7)??null;
    row.rateRule=currentRule?.fee_rule??null;row.calculatedFee=null;
    if(currentRule?.market)row.market=currentRule.market;
    const inputCurrency=currentRule?.input_currency??current?.input_currency;
    if(inputCurrency)row.salesCurrency=inputCurrency;
    row.clientType=currentRule?.client_type;row.rateCard=currentRule?.rate_card;
    const savedFx=currentRule?.fx_policy?currentRule:current;
    row.fxPolicy=savedFx?.fx_policy;row.fxRate=savedFx?.fx_rate;
    row.calculationStatus=row.rateRule?'pending_statement':'pending_rule';
    if(currentMapping?.store_id&&storeNames.has(currentMapping.store_id)) { row.storeId=currentMapping.store_id;row.storeName=storeNames.get(currentMapping.store_id)!;row.mappingStatus='resolved';row.mappingReason='Manually selected by Super Admin';row.candidates=[{mappingId:'',username:'',storeId:currentMapping.store_id,storeName:row.storeName}];if(row.status==='pending_mapping')row.status=row.rateRule?'pending_statement':'pending_terms'; }
  }
  for(const summary of account.summaries){summary.pendingStores=account.stores.filter(row=>!row.historicalIdentityOnly&&row.currency===summary.currency&&row.expectedNetFee===null).length;if(summary.pendingStores)summary.expectedNetFee=null;}
  return account;
}

/** Show the current client catalog in historical views without applying current fee terms. */
function appendHistoricalClientIdentities(account:AccountResponse, settings:AccountSetting[], storeNames:Map<string,string>) {
  const represented = new Set(account.stores.flatMap(row => [row.rosterKey, row.sourceRosterKey, row.id]));
  const occupiedStores = new Set(account.stores.map(row => row.storeId).filter(Boolean));
  const current = new Map<string, AccountSetting>();
  const identity = new Map<string, AccountSetting>();
  const ordered = [...settings].sort((a,b) => a.effective_month.localeCompare(b.effective_month) ||
    (BigInt(a.version) < BigInt(b.version) ? -1 : 1));
  for (const setting of ordered) {
    if (setting.effective_month.slice(0,7) > account.today.slice(0,7)) continue;
    current.set(setting.roster_key, setting);
    if ((setting.change_action === 'mapping' || setting.change_action === 'setup') &&
        billingUnitAcceptsStore(setting.roster_key, setting.store_id)) identity.set(setting.roster_key, setting);
  }
  for (const [alias, canonical] of Object.entries(ACCOUNT_UNIT_CROSSWALK)) {
    const aliasStore = identity.get(alias)?.store_id;
    if (aliasStore && aliasStore === identity.get(canonical)?.store_id && canonical === `store:${aliasStore}`) {
      identity.delete(alias);
    }
  }
  const owners = new Map<string, number>();
  for (const mapping of identity.values()) {
    if (mapping.store_id) owners.set(mapping.store_id, (owners.get(mapping.store_id) ?? 0) + 1);
  }
  for (const [key, mapping] of identity) {
    const storeId = mapping.store_id;
    const latest = current.get(key);
    if (!storeId || !latest || !storeNames.has(storeId) || represented.has(key) ||
        occupiedStores.has(storeId) || owners.get(storeId) !== 1 || !billingUnitAcceptsStore(key, storeId)) continue;
    account.stores.push({
      id:key, rosterKey:key, project:latest.roster_project, entity:latest.legal_entity,
      market:latest.market ?? mapping.market, currency:latest.currency, storeId,
      storeName:storeNames.get(storeId)!, mappingStatus:'resolved', historicalIdentityOnly:true,
      statementMonth:previousMonth(account.invoiceMonth), invoiceMonth:account.invoiceMonth,
      servicePeriodStart:null, servicePeriodEnd:null, status:'pending_terms',
      expectedNetFee:null, billed:null, collected:null, outstanding:null,
    });
  }
}
