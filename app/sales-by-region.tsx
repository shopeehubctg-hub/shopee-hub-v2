"use client";
import { useState } from "react";
import { MARKET_CONFIG, type MarketCode } from "./markets";
import { recordedMarketShares, type SalesRegionReport } from "./store-sales-model";

const flags:Record<MarketCode,string>={MY:"🇲🇾",SG:"🇸🇬",TH:"🇹🇭",PH:"🇵🇭"};
const monthLabel=(month:string)=>new Date(month+"-01T00:00:00Z").toLocaleDateString("en-GB",{
 month:"short",year:"numeric",timeZone:"UTC",
});
const dayLabel=(date:string)=>new Date(date+"T00:00:00Z").toLocaleDateString("en-GB",{
 day:"numeric",month:"short",timeZone:"UTC",
});
const ringgit=new Intl.NumberFormat("en-MY",{style:"currency",currency:"MYR"});

export function SalesByRegion({ report }:{ report:SalesRegionReport }){
 const [expanded,setExpanded]=useState(false);
 const shares=recordedMarketShares(report.markets);
 const hasRecorded=report.markets.some(row=>row.status==="ready");
 const partial=hasRecorded&&report.markets.some(row=>row.status!=="ready"||row.storeDays<row.expectedStoreDays);
 return <section className="card region-sales-card" aria-labelledby="sales-by-region-title">
  <div className="region-sales-header">
   <div><h3 id="sales-by-region-title">Sales by Region</h3>
    <p>Recorded Shopee sales · {monthLabel(report.month)}{partial&&" · Partial data"}</p>
   </div>
   {hasRecorded&&<button type="button" aria-expanded={expanded} aria-controls="sales-by-region-list"
    onClick={()=>setExpanded(value=>!value)}>{expanded?"Hide details":"View details"}</button>}
  </div>
  <ul className="region-sales-list" id="sales-by-region-list">
   {report.markets.map(row=>{
    const share=shares.get(row.market);
    return <li key={row.market} className="region-sales-item">
     <span className="region-sales-flag" aria-hidden="true">{flags[row.market]}</span>
     <div className="region-sales-data">
      <div className="region-sales-label"><strong>{MARKET_CONFIG[row.market].name}</strong>
       <small>{row.salesCents!==null?ringgit.format(row.salesCents/100):row.status==="missing"?"Not imported":"Needs review"}</small>
      </div>
      {share!==undefined&&<div aria-hidden="true" className="region-sales-track"><span style={{width:`${share}%`}} /></div>}
      {expanded&&row.status==="ready"&&<small className="region-sales-coverage">
       {row.throughDate&&`Through ${dayLabel(row.throughDate)} · `}{row.reportedStores}/{row.storeCount} stores reporting
      </small>}
     </div>
     {share!==undefined&&<strong className="region-sales-share" aria-label={`${share}% of recorded Shopee sales`}>{share}%</strong>}
    </li>;
   })}
  </ul>
 </section>;
}
