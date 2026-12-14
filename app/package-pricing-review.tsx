"use client";
import {readNormalMonthlyRule,pricingPeriodLabels} from './pricing-periods';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {
 CalculatorPriceAboveOriginal,eligibleRepriceTarget,minimumReplacementOriginal,
 repriceAllThree,replacementListings,threeRepriceAmounts,threeRepriceTypes,
 type RepriceRow,type RepriceTarget,
} from './package-repricing';
import {priceMarket} from './markets';
import './package-repricing.css';

type Action = 'update' | 'replace';
type Replacement = {originalPrice:string; listingSkus:string[]};
type Result = {kind:'saved'|'failed'|'unconfirmed'; action:Action; message:string; packageId?:string};

const periods = {normal_early:'normal_1_15',campaign:'campaign',normal_late:'normal_16_end'} as const;
const asCents = (value:number) => Math.round(value*100);

function oldPrice(target:RepriceTarget,type:typeof threeRepriceTypes[number]) {
 const normal=readNormalMonthlyRule(target.calculatorSettings)?.prices.MY;
 if(normal&&type!=='campaign')return 'RM '+(type==='normal_late'?normal.late:normal.early).sellingPrice.toFixed(2);
 const kind=type==='campaign'?'campaign':'non_campaign';
 const values=(target.priceSchedules??[]).filter(p=>priceMarket(p.market,undefined)==='MY'&&p.priceType===kind)
  .map(p=>'RM '+p.sellingPrice.toFixed(2));
 return [...new Set(values)].join(' / ')||'—';
}

export function PackagePricingReview({storeId,rows,onClose,onComplete}:{storeId:string;rows:RepriceRow[];onClose:()=>void;onComplete:(ids:string[])=>void}){
 const dialog=useRef<HTMLElement>(null);
 const [targets,setTargets]=useState<RepriceTarget[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState<Action|null>(null),[search,setSearch]=useState('');
 const [mapping,setMapping]=useState<Record<string,string>>(()=>Object.fromEntries(rows.map(r=>[r.id,r.targetId??''])));
 const [replacementInputs,setReplacementInputs]=useState<Record<string,Replacement>>({});
 const [results,setResults]=useState<Record<string,Result>>({});
 const requests=useRef(new Map<string,{requestId:string;exportRequestId:string;exportId?:string}>());
 const inFlight=useRef(false);

 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/packages?compact=1&purpose=calculator-reprice&storeId='+encodeURIComponent(storeId),{cache:'no-store',signal:controller.signal})
   .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to load packages.');setTargets((data.packages??[]).filter((target:RepriceTarget)=>target.status==='expired'||eligibleRepriceTarget(target)));})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[storeId]);

 const completed=Object.values(results).filter(result=>result.kind==='saved').map(result=>result.packageId!);
 const close=()=>completed.length?onComplete(completed):onClose();

 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;dialog.current?.focus();return()=>previous?.focus();},[]);
 useEffect(()=>{
  const handle=(event:KeyboardEvent)=>{
   if(event.key==='Escape'&&!inFlight.current)close();
   if(event.key!=='Tab')return;
   const nodes=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary')??[]).filter(node=>node.getClientRects().length);
   const first=nodes[0],last=nodes.at(-1);
   if(!first||!last)return;
   const active=document.activeElement;
   if (event.shiftKey&&(active===first||active===dialog.current)){event.preventDefault();last.focus();}
   if (!event.shiftKey&&(active===last||active===dialog.current)){event.preventDefault();first.focus();}
  };
  document.addEventListener('keydown',handle);return ()=>document.removeEventListener('keydown',handle);
 });

 const hasEligibleTarget=targets.some(eligibleRepriceTarget);
 const searchTerm=search.trim().toLowerCase();
 const matches=(target:RepriceTarget)=>[target.name,target.packageSku,...(target.platforms??[]).map(line=>line.packageSku)]
  .join(' ').toLowerCase().includes(searchTerm);
 const unavailableTargets=targets.filter(target=>target.status==='expired'&&matches(target));

 const entries=rows.map(row=>{
  const target=targets.find(t=>t.id===mapping[row.id]&&eligibleRepriceTarget(t));
  const result=results[row.id];
  const listings=replacementListings(target?.platforms??[]);
  let issue='', kind:Action|'review'='review';
  let amounts:ReturnType<typeof threeRepriceAmounts>|undefined;
  if(!target)issue=hasEligibleTarget?'Select an ongoing or upcoming package.':'';
  else if(rows.some(other=>other.id!==row.id&&mapping[other.id]===target.id))issue='Choose a different target. This package is selected more than once.';
  else {
   try {
    amounts=threeRepriceAmounts(row.scenarios);
    repriceAllThree((target.priceSchedules??[]).map(p=>({...p,originalPrice:asCents(p.originalPrice),sellingPrice:asCents(p.sellingPrice)})),
     {...target.calculatorSettings,_recurringCampaign:target.recurringCampaign},row.scenarios);
    kind='update';
   } catch (e) {
    issue=(e as Error).message;
    if(e instanceof CalculatorPriceAboveOriginal&&target.status==='active'&&listings.length)kind='replace';
   }
  }
  const minimum=kind==='replace'?minimumReplacementOriginal(row.scenarios):0;
  const input=replacementInputs[row.id]??{originalPrice:minimum.toFixed(2),listingSkus:listings.map(()=>'')};
  const skus=input.listingSkus.map(sku=>sku.trim().toLowerCase());
  const inputReady=kind==='replace'&&asCents(Number(input.originalPrice))>=asCents(minimum)
   &&skus.length===listings.length&&skus.every(Boolean)&&new Set(skus).size===skus.length
   &&listings.every(listing=>!skus.includes(listing.packageSku.toLowerCase()));
  return {row,target,result,listings,kind,issue,amounts,minimum,input,inputReady};
 });

 const updates=entries.filter(entry=>entry.kind==='update'&&entry.result?.kind!=='saved');
 const replacements=entries.filter(entry=>entry.kind==='replace'&&entry.result?.kind!=='saved');
 const configured=replacements.filter(entry=>entry.inputReady);
 const review=entries.filter(entry=>entry.kind==='review'&&entry.result?.kind!=='saved');
 const saved=entries.filter(entry=>entry.result?.kind==='saved');
 const groups=[
  {title:'Ready to Update',entries:updates},
  {title:'Needs a New Package',entries:replacements},
  {title:'Select or Review Packages',entries:review},
  {title:'Completed',entries:saved},
 ];

 async function save(action:Action) {
  const pending=action==='update'?updates:configured;
  if(inFlight.current||loading||!pending.length)return;
  inFlight.current=true;setBusy(action);
  try{
   for(const {row,target,input} of pending){
    if(!target)continue;
    const replacement=action==='replace'?{originalPrice:Number(input.originalPrice),listingSkus:input.listingSkus.map(sku=>sku.trim())}:undefined;
    const signature=JSON.stringify([row.scenarios,target.id,target.version,replacement]);
    let ref=requests.current.get(signature);
    if(!ref){ref={requestId:crypto.randomUUID(),exportRequestId:crypto.randomUUID()};requests.current.set(signature,ref);}
    try {
     if(!ref.exportId){
      const response=await fetch('/api/calculator-exports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
       storeId,rows:[{requestId:ref.exportRequestId,name:row.name,scenarios:row.scenarios}],
      })});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Unable to save Calculator prices.');
      ref.exportId=data.rows[0].id;
     }
     const response=await fetch('/api/packages/reprice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      storeId,packageId:target.id,expectedVersion:target.version,requestId:ref.requestId,exportId:ref.exportId,
      priceTypes:threeRepriceTypes,replacement,
     })});
     const data=await response.json();
     const kind=response.ok&&data.ok?'saved':data.saved||response.status>=500?'unconfirmed':'failed';
     setResults(old=>({...old,[row.id]:{kind,action,packageId:data.replacementPackageId??target.id,message:kind==='saved'
      ? action==='update'?'Prices updated.':'Old package ended. New package created.'
      : data.error||'Retry to check whether this change was saved.'}}));
    }catch(e){setResults(old=>({...old,[row.id]:{kind:'unconfirmed',action,message:(e as Error).message||'Connection interrupted. Retry to confirm this change.'}}));}
   }
  }finally{inFlight.current=false;setBusy(null);}
 }

 function renderEntry({row,target,result,listings,kind,issue,amounts,minimum,input}:typeof entries[number]) {
  const locked=!!busy||result?.kind==='saved'||result?.kind==='unconfirmed';
  return <article key={row.id} className="reprice-review-card">
   <h4>{row.name}</h4>
   <label>Existing Package<select aria-label={`Existing package for ${row.name}`} value={target?.id??''} disabled={locked||loading} onChange={event=>{
    const selected=event.target.selectedOptions[0];
    if(selected?.disabled)return;
    setMapping({...mapping,[row.id]:event.target.value});
    setReplacementInputs(({[row.id]:_,...rest})=>rest);
    setResults(({[row.id]:_,...rest})=>rest);
   }}><option value="">Select an Existing Package</option>
   {targets.filter(t=>eligibleRepriceTarget(t)&&(t.id===target?.id||matches(t)))
    .map(t=><option key={t.id} value={t.id}>{t.name} · {t.packageSku}</option>)}
   {unavailableTargets.length>0&&<optgroup label="Expired or Ended · View Only">
    {unavailableTargets.map(t=><option key={t.id} value={t.id} disabled>
     {t.name} · {[...new Set([t.packageSku,...(t.platforms??[]).map(line=>line.packageSku)])].join(' / ')} · {t.ended?'Ended':'Expired'}
    </option>)}
   </optgroup>}
   </select></label>
   {target&&<><div className="reprice-comparison">
    <b>Price Period</b><b>Existing Price</b><b>New Price</b>
    {threeRepriceTypes.filter(type=>type!=='campaign'||target.priceSchedules?.some(p=>p.priceType==='campaign'&&priceMarket(p.market,undefined)==='MY')).map(type=>{
     const amount=type==='campaign'?amounts?.campaign:type==='normal_late'?amounts?.normalLate:amounts?.normal;
     return <div className="reprice-compare-row" key={type}>
      <span>{pricingPeriodLabels[periods[type]]}</span><span>{oldPrice(target,type)}</span>
      <strong>{amount===undefined?'—':'RM '+amount.toFixed(2)}</strong>
     </div>;
    })}
   </div>
   <details><summary>Package Dates</summary>
    {(target.priceSchedules??[]).filter(p=>priceMarket(p.market,undefined)==='MY').map((p,i)=>
     <p key={i}>{p.priceType==='campaign'?'Campaign':'Normal'} · {p.effectiveFrom} — {p.effectiveTo??'Ongoing'}</p>)}
   </details></>}
   {!loading&&issue&&result?.kind!=='saved'&&<p role={target?'alert':undefined} className="reprice-error">
    {kind==='replace'&&issue.includes(' End the existing')?issue.slice(0,issue.indexOf(' End the existing')):issue}
   </p>}
   {kind==='replace'&&result?.kind!=='saved'&&<fieldset className="reprice-replacement" disabled={locked}>
    <legend>New Package</legend>
    <p>Confirm to end the old package today and create the new package with the same items and remaining dates.</p>
    {listings.map((listing,i)=><label key={listing.platform+listing.packageSku}>
     {listing.platform} · {listing.packageSku}
     <input aria-label={`New Listing SKU for ${listing.packageSku}`} autoComplete="off" placeholder="New Listing SKU"
      value={input.listingSkus[i]??''} maxLength={150} onChange={event=>{
       const listingSkus=input.listingSkus.slice();listingSkus[i]=event.target.value;
       setReplacementInputs({...replacementInputs,[row.id]:{...input,listingSkus}});
      }}/>
    </label>)}
    <label>New Original Price (RM)
     <input type="number" step="0.01" min={minimum} value={input.originalPrice}
      onChange={event=>setReplacementInputs({...replacementInputs,[row.id]:{...input,originalPrice:event.target.value}})}/>
    </label>
   </fieldset>}
   {result&&<p role={result.kind==='saved'?'status':'alert'} className={result.kind==='saved'?'reprice-success':'reprice-error'}>{result.message}</p>}
  </article>;
 }

 return createPortal(<div className="reprice-overlay"><section ref={dialog} tabIndex={-1} className="reprice-dialog" role="dialog" aria-modal="true" aria-labelledby="reprice-title">
  <header><div><h2 id="reprice-title">Update Existing Package Prices ({rows.length})</h2><p>Update all three MY prices on ongoing and upcoming packages. Expired and ended packages are view only.</p></div>
   <button type="button" disabled={!!busy} aria-label="Close price review" onClick={close}>×</button></header>
  {loading&&<p role="status">Loading existing packages…</p>}
  {error&&<p role="alert" className="reprice-error">{error}</p>}
  {!loading&&!error&&!hasEligibleTarget&&<p>No ongoing or upcoming MY packages are available to update.</p>}
  {!loading&&targets.length>0&&<label>Find by Package Name or Platform SKU<input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search existing packages"/></label>}
  {groups.map(({title,entries})=>entries.length>0&&<section className="reprice-group" aria-label={title} key={title}>
   <h3>{title} ({entries.length})</h3>{entries.map(renderEntry)}
  </section>)}
  <footer>
   <button type="button" disabled={!!busy} onClick={close}>{completed.length?'View Updated Packages':'Close'}</button>
   {updates.length>0&&<button type="button" className="reprice-next" disabled={loading||!!busy} onClick={()=>save('update')}>
    {busy==='update'?'Updating…':`Update Eligible Packages (${updates.length})`}</button>}
   {replacements.length>0&&<button type="button" className="reprice-next" disabled={loading||!!busy||!configured.length} onClick={()=>save('replace')}>
    {busy==='replace'?'Replacing…':`End & Create New (${configured.length})`}</button>}
  </footer>
 </section></div>,document.body);
}
