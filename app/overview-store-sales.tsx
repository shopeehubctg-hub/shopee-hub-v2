'use client';
import {useEffect,useState,type ReactNode} from 'react';
import './overview-design.css';
import {MARKET_CONFIG} from './markets';
import type {ProjectMarketSales} from './store-sales-model';
import {chartUpperBound, OverviewChartPresentation} from './overview-chart-presentation';
type Day={date:string;salesCents:number;canceledCents:number;canceledOrders:number;mtdCents:number};
type Sales={store:{id:string;name:string};month:string;days:Day[];latest:string|null;coveredDays:number;elapsedDays:number;complete:boolean;totals:{salesCents:number;canceledCents:number;canceledOrders:number};updated:string|null;marketBreakdown?:ProjectMarketSales[]};
const money=(cents:number|null)=>cents===null?'—':new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(cents/100);
const date=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const salesMonth=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});

function MarketSalesBreakdown({month,markets}:{month:string;markets:ProjectMarketSales[]}){
 return <section className="card market-sales-breakdown" aria-label="Market Sales Breakdown">
   <div className="card-head"><h3>Market Sales Breakdown</h3><span className="sales-muted">{salesMonth(month)} · Shopee</span></div>
   <dl className="market-sales-rows">
    {markets.map(row=><div key={row.market} className="market-sales-row">
      <dt>{MARKET_CONFIG[row.market].name}</dt>
      <dd>{row.status==='ready'?money(row.salesCents):row.status==='missing'?'Not imported':'Needs review'}</dd>
      {row.status==='ready'&&<dd className="market-sales-coverage">
        {row.throughDate&&`Through ${date(row.throughDate)} · `}{row.reportedStores}/{row.storeCount} stores reporting
        {row.storeDays<row.expectedStoreDays&&' · Partial data'}
      </dd>}
    </div>)}
   </dl>
 </section>;
}
export function OverviewStoreSales({storeId,canView=false,refreshKey=0,highlights}:{storeId:string;canView?:boolean;refreshKey?:number;highlights?:ReactNode}){
 const [data,setData]=useState<Sales|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[mode,setMode]=useState<'daily'|'monthly'>('daily'),[selected,setSelected]=useState('');
 useEffect(()=>{const controller=new AbortController();Promise.resolve().then(()=>{if(controller.signal.aborted)return;setData(null);setSelected('');setError('');setLoading(Boolean(canView&&storeId&&storeId!=='all'));});if(!canView||!storeId||storeId==='all')return()=>controller.abort();
  fetch('/api/overview/store-sales?storeId='+encodeURIComponent(storeId),{cache:'no-store',signal:controller.signal}).then(async r=>{const value=await r.json();if(!r.ok)throw Error(value.error||'Unable to load store sales.');if(value.store?.id!==storeId)throw Error('Store selection changed. Please retry.');if(!controller.signal.aborted)setData(value);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();
 },[storeId,canView,refreshKey,retry]);
 const visible=data?.store.id===storeId?data:null,days=visible?.days??[],current=days.find(d=>d.date===selected)??days.at(-1);
 const chart=Array.from({length:visible?.elapsedDays??0},(_,i)=>{const d=`${visible!.month}-${String(i+1).padStart(2,'0')}`;return {date:d,row:days.find(row=>row.date===d)};});
 const max=chartUpperBound(days.map(d=>mode==='daily'?d.salesCents:d.mtdCents), 100);
 return <div className="page sales-overview store-sales-overview">
 <div className={!canView || loading || error || !days.length ? "overview-masthead overview-masthead-quiet" : "overview-masthead"}>
 <header className="store-sales-header">
   <div className="page-title"><div><h2>Store Sales</h2><p className="sales-muted">Gross Sales · MYR</p></div></div>
   {canView && !loading && !error && visible?.latest && days.length > 0 && (
     <div className="sales-toolbar">
       <span className="sales-muted">Through {date(visible.latest)} · {visible.coveredDays}/{visible.elapsedDays} days updated</span>
       {visible.updated && <span className="sales-muted">Last updated {new Date(visible.updated).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur',dateStyle:'medium',timeStyle:'short'})} MYT</span>}
     </div>
   )}
 </header>
 {!canView?<section className="card sales-locked-panel"><h3>Store Sales</h3><div className="sales-locked"><span role="img" aria-label="Locked">🔒</span> ••••••</div><p className="sales-muted">Sales data is restricted.</p></section>:loading?<div className="card" role="status">Loading store sales…</div>:error?<div className="card" role="alert"><p>{error}</p><button type="button" onClick={()=>setRetry(v=>v+1)}>Retry</button></div>:!days.length?<div className="card" role="status"><h3>No store sales data</h3><p>No daily sales have been imported for this store.</p></div>:<>
 <section className="metric-grid store-sales-metrics" aria-label="Store sales summary"><article className="metric"><span>{visible!.complete?'Month to Date':'Recorded Sales'}</span><strong>{money(visible!.totals.salesCents)}</strong><small>{visible!.complete?visible!.month:'Partial month'}</small></article><article className="metric"><span>Latest Daily Sales</span><strong>{money(days.at(-1)!.salesCents)}</strong><small>{date(days.at(-1)!.date)}</small></article><article className="metric"><span>Cancelled Sales</span><strong>{money(visible!.totals.canceledCents)}</strong><small>{visible!.totals.canceledOrders} cancelled orders</small></article></section>
 </>}
 </div>
 {highlights}
 {canView && !loading && !error && (days.length > 0 || visible?.marketBreakdown) && <div className="overview-analysis">
 {days.length > 0 && <>
 <section className="card sales-trend"><div className="card-head"><h3>Sales Trend</h3><div className="sales-trend-tabs" role="group" aria-label="Store sales measure">{(['daily','monthly'] as const).map(value=><button type="button" key={value} onClick={()=>setMode(value)} aria-pressed={mode===value}>{value==='daily'?'Daily':'Monthly'}</button>)}</div></div>
 <p className="sales-muted">{mode==='daily'?'Daily gross sales':'Cumulative gross sales'} · {visible!.month}{!visible!.complete?' · Recorded days only':''}</p>
 <OverviewChartPresentation maxRinggit={max/100}><div className="sales-chart" role="group" aria-label="Store sales chart">{chart.map(({date:d,row})=>{const v=row?(mode==='daily'?row.salesCents:row.mtdCents):null;return <button type="button" key={d} className={`sales-day ${d===current?.date?'selected':''}`} disabled={!row} onClick={()=>setSelected(d)} aria-pressed={d===current?.date} aria-label={`${date(d)}: ${v===null?'No data':money(v)}`} title={`${date(d)}: ${v===null?'No data':money(v)}`}><span className="sales-bar-area"><i style={{height:v===null||v<=0?'0%':`${Math.max(1,v/max*100)}%`}}/></span><small>{Number(d.slice(-2))}</small></button>;})}</div></OverviewChartPresentation>
 {current&&<><div className="overview-selected-day"><h4>{date(current.date)}</h4><strong>{money(mode==='daily'?current.salesCents:current.mtdCents)}</strong></div><details className="sales-daily-ledger"><summary>Selected day totals</summary><div className="sales-table-wrap"><table aria-label="Selected store day"><thead><tr><th>Gross Sales</th><th>Cancelled Sales</th><th>Cancelled Orders</th></tr></thead><tbody><tr><td>{money(current.salesCents)}</td><td>{money(current.canceledCents)}</td><td>{current.canceledOrders}</td></tr></tbody></table></div></details></>}
 <details className="sales-daily-ledger"><summary>Daily breakdown</summary><div className="sales-table-wrap"><table><thead><tr><th>Date</th><th>Gross Sales</th><th>Cancelled Sales</th><th>Orders Cancelled</th></tr></thead><tbody>{chart.map(({date:d,row})=><tr key={d}><th>{date(d)}</th><td>{money(row?.salesCents??null)}</td><td>{money(row?.canceledCents??null)}</td><td>{row?.canceledOrders??'—'}</td></tr>)}</tbody></table></div></details></section>
 </>}
 {visible?.marketBreakdown&&<MarketSalesBreakdown month={visible.month} markets={visible.marketBreakdown}/>}
 {days.length > 0 && <p className="sales-muted">Cancellations are shown separately. Store sales are not added to the company totals.</p>}
 </div>}
 </div>;
}
