import {snapshotPeriod,pricingPeriodLabels,type PricingPeriod} from './pricing-periods';
import type {PricingEvidence} from './pricing-evidence';
import {packageHistoryTime} from './package-history';
import {MARKET_CONFIG,isMarket} from './markets';

export function PricingEvidencePanel({value}:{value:unknown}) {
  if (!value || typeof value !== 'object' || !('source' in value)) return null;
  const evidence = value as PricingEvidence;
  const originalMY = evidence.originalPrices?.MY;
  return <div className="calculator-history">
    <b>Pricing Record · {evidence.source}</b>
    {originalMY && <p>Original Calculator Prices · Normal RM {originalMY.normal.toFixed(2)} · Campaign RM {originalMY.campaign.toFixed(2)}</p>}
    {evidence.adjustmentReason && <p><strong>Price Change Reason:</strong> {evidence.adjustmentReason}</p>}
    <p>Recorded by {evidence.recordedBy} · {packageHistoryTime(evidence.recordedAt)}</p>
    {!evidence.scenarioReferences && evidence.exportedBy && <p>Calculator export by {evidence.exportedBy}
      {evidence.exportedAt && <> · {packageHistoryTime(evidence.exportedAt)}</>}</p>}
    {evidence.periodReferences && Object.entries(evidence.periodReferences).map(([period,ref])=><p key={period}>
      {pricingPeriodLabels[period as PricingPeriod]} · {ref?.recordedBy}
      {ref?.recordedAt && <> · {packageHistoryTime(ref.recordedAt)}</>}</p>)}
    {originalMY?.normalLate!==undefined && <p>Original Late-month Calculator Price · RM {originalMY.normalLate.toFixed(2)}</p>}
    {evidence.scenarioReferences && Object.entries(evidence.scenarioReferences).map(([type,ref])=><p key={type}>
      {type==='campaign'?'Campaign Day':'Normal Day'} Calculation · {ref?.recordedBy??'Not Recorded'}
      {ref?.recordedAt && <> · {packageHistoryTime(ref.recordedAt)}</>}{ref?.source && <> · {ref.source}</>}</p>)}
    {Array.isArray(evidence.finalPrices) && <details><summary>Saved Prices</summary>
      {evidence.finalPrices.map((price,index)=>{
        const market=String(price.market??'');
        return <p key={index}>
          {market} {price.priceType==='campaign'?'Campaign':'Normal'} · {isMarket(market)?MARKET_CONFIG[market].symbol:''} {Number(price.sellingPrice).toFixed(2)}
          {market!=='MY'?' · Manually Entered':''}
        </p>;
      })}
    </details>}
    {evidence.scenarios?.length>0 && <details><summary>All Calculator Settings at Export</summary>
      {evidence.scenarios.map(snapshot=><section key={snapshotPeriod(snapshot)}>
        <strong>{pricingPeriodLabels[snapshotPeriod(snapshot)]}</strong>
        <dl>{Object.entries(snapshot).filter(([key])=>!key.startsWith('_')).map(([key,setting])=><div key={key}>
          <dt>{key.replace(/([A-Z])/g,' $1').replace(/^./,character=>character.toUpperCase())}</dt>
          <dd>{setting===null?'Not Set':typeof setting==='boolean'?(setting?'Yes':'No'):String(setting)}</dd>
        </div>)}</dl>
      </section>)}
    </details>}
  </div>;
}
