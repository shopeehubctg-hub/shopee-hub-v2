'use client';
import {useEffect,useState} from 'react';
import {monthBounds,weekBounds} from './live-leaderboard-model';
type Shop={rank:number;name:string;salesCents:number;observed:boolean};
type Board={scope?:'assigned'|'all';period:{start:string;end:string};status:'pending'|'partial'|'complete';shops:Shop[];updated:string|null;through:string|null};
const date=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const money=(cents:number)=>new Intl.NumberFormat('en-MY',{style:'currency',currency:'MYR'}).format(cents/100);
export function LeaderboardRanking({shops,pending=false}:{shops:Shop[];pending?:boolean}){
 const visible = shops.slice(0, 5);
 const highest = Math.max(0, ...visible.map(shop => shop.salesCents));
 const renderRow = (shop: Shop) => <li className="overview-rank-row" key={shop.name}>
   <span className={shop.rank === 1 && shop.observed ? "overview-rank-number first" : "overview-rank-number"}>
     {shop.observed && !pending ? shop.rank : "—"}
   </span>
   <span className="overview-rank-store">
     <b title={shop.name}>{shop.name}</b>
     {shop.observed && !pending && highest > 0 && shop.salesCents > 0 &&
       <span className="overview-rank-meter" aria-hidden="true"><i style={{width: 100 * shop.salesCents / highest + "%"}}/></span>}
   </span>
   <strong>{shop.observed && !pending ? money(shop.salesCents) : "—"}</strong>
 </li>;
 return <div className="overview-rankings">
   <ol className="overview-rank-list" aria-label="Leading stores">{visible.map(renderRow)}</ol>
   {shops.length > visible.length && <details className="overview-rank-detail">
     <summary>Full ranking · {shops.length} stores</summary>
     <ol className="overview-rank-list" start={visible.length + 1} aria-label="Remaining stores">{shops.slice(visible.length).map(renderRow)}</ol>
   </details>}
 </div>;
}
export type OverviewRankingHighlight = {revision: number; text: string};

export function OverviewLiveLeaderboard({canView=false,refreshKey=0,onHighlight}:{
  canView?:boolean;refreshKey?:number;onHighlight?:(highlight: OverviewRankingHighlight) => void
}){
 const [mode,setMode]=useState<'weekly'|'monthly'>('monthly'),[weekOffset,setWeekOffset]=useState(-1),[monthOffset,setMonthOffset]=useState(0);
 const [result,setResult]=useState<{key:string; data:Board}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const weekly=mode==='weekly',offset=weekly?weekOffset:monthOffset,setOffset=weekly?setWeekOffset:setMonthOffset;
 const period=weekly?weekBounds(new Date(),offset):monthBounds(new Date(),offset);
 const key = `${mode}:${period.start}:${refreshKey}:${retry}`;
 const data = result?.key === key && canView ? result.data : null;
 useEffect(()=>{if(!canView){setResult(null);setLoading(false);return;}const controller=new AbortController();setLoading(true);setError('');
  fetch('/api/overview/live-leaderboard?mode='+mode+'&'+(weekly?'week='+period.start:'month='+period.start.slice(0,7)),{signal:controller.signal,cache:'no-store'}).then(async r=>{const value=await r.json();if(!r.ok)throw Error(value.error||'Unable to load leaderboard.');if(!controller.signal.aborted)setResult({data:value,key});}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();
 },[canView,mode,weekly,period.start,key]);
 useEffect(() => {
  if (!canView || loading || (!data && !error)) return;
  const leader = data?.shops.find(shop => shop.observed && shop.salesCents > 0);
  onHighlight?.({revision:refreshKey,text:error ? "Unavailable" : leader?.name ?? "No ranking yet"});
 },[canView,data,error,loading,onHighlight,refreshKey]);
 return <section id="overview-leaderboard" className="card weekly-live" aria-label="Live Sales Leaderboard" tabIndex={-1}><div className="card-head"><h3>Live Leaderboard</h3>{canView&&<div className="sales-trend-tabs" role="group" aria-label="Leaderboard period">{(['weekly','monthly'] as const).map(value=><button key={value} type="button" aria-pressed={mode===value} onClick={()=>setMode(value)}>{value==='weekly'?'Weekly':'Monthly'}</button>)}</div>}</div>
 {canView&&<div className="live-period-row"><span>{date(period.start)} – {date(period.end)}{data ? (data.scope==='assigned' ? ' · Your stores' : ' · All stores') : ''}</span><div className="weekly-live-controls"><button type="button" onClick={()=>setOffset(v=>v-1)} aria-label={weekly?'Previous week':'Previous month'}>‹</button><button className="live-reset" type="button" onClick={()=>setOffset(weekly?-1:0)}>{weekly?'Last week':'This month'}</button><button type="button" onClick={()=>setOffset(v=>v+1)} disabled={offset>=0} aria-label={weekly?'Next week':'Next month'}>›</button></div></div>}
 {!canView?<div className="sales-locked"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-label="Locked" role="img"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg> ••••••</div>:loading?<p className="live-state" role="status">Loading leaderboard…</p>:error?<p className="live-state" role="alert">{error} <button type="button" onClick={()=>setRetry(v=>v+1)}>Retry</button></p>:data&&<>
  {data.status==='pending'&&<p className="live-state sales-muted" role="status">No sales updates yet.</p>}
  <LeaderboardRanking shops={data.shops} pending={data.status==='pending'}/>
  {(data.updated||data.status==='partial')&&<p className="live-updated">{data.status==='partial'?`${data.shops.filter(shop=>shop.observed).length}/${data.shops.length} stores updated · `:''}{data.updated?'Updated '+new Date(data.updated).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur',dateStyle:'medium',timeStyle:'short'})+' MYT':''}</p>}
 </>}
 </section>;
}
