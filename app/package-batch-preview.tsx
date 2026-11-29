"use client";
import "./pricing-periods.css";
import {PACKAGE_PRICING_MODES,PRICE_SOURCE_PERIODS,pricingModeLabels,pricingPeriodLabels,snapshotPeriod,type PriceSourcePeriod} from './pricing-periods';
import {PlatformListingInputs} from './platform-listing-inputs';
import {indexListings, listingConflict, listingPlatforms, listingValues} from './listing-skus';
import {useEffect,useMemo,useRef,useState} from 'react';
import {applyBatchDates,applyBatchPricing,batchIssues,blankDates,dateIssues,sameBatchPrice,type BatchDates,type BatchPackage} from './package-batch-model';
import {recurringEventIds,recurringEventLabels,type RecurringEventId} from './recurring-campaign';
import './package-batch.css';
import {PackageImageFields,type PackageImageSelection,type PackageImageValidation} from './package-image-fields';
import {PACKAGE_IMAGE_SLOTS, packageBulkImageFileName, packageImageMarkets, packageImageSlotTarget, type PackageImageSlot} from './package-image-markets';
import {packageImageIssue} from './package-image-validation';
import {packageImageDestination} from './package-image-destination';
import {linkCalculatorRows,readBatchSession,writeBatchSession,type CalculatorBatch} from './calculator-batch-entry';
import {PackageEntryGrid} from './package-entry-grid';
import {InventorySkuPicker} from './inventory-sku-picker';
import {duplicateInventory,MAX_INVENTORY_ITEMS} from './inventory-items';
import {adjustedPrices} from './pricing-evidence';
import {MARKET_CONFIG,type MarketCode} from './markets';
import {batchCreatePayload,submitBatch,type BatchSaveJournal} from './package-batch-save';
const imageMatchKey=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const monthLabel=(m:string)=>new Date(m+'-01T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
export function BatchDatesEditor({value,onChange,showCampaign}:{value:BatchDates;onChange:(v:BatchDates)=>void;showCampaign:boolean}){
 const n=value.normal,c=value.campaign;
 const normal=(patch:Partial<BatchDates['normal']>)=>onChange({...value,normal:{...n,...patch}});
 const campaign=(patch:Partial<BatchDates['campaign']>)=>onChange({...value,campaign:{...c,...patch}});
 const events=(selected:RecurringEventId[],update:(e:RecurringEventId[])=>void)=><div className="batch-events">{recurringEventIds.map(e=><label key={e}><input type="checkbox" checked={selected.includes(e)} onChange={()=>update(selected.includes(e)?selected.filter(v=>v!==e):[...selected,e])}/>{recurringEventLabels[e]}</label>)}</div>;
 return <div className="batch-dates"><fieldset><legend>Normal Day Period</legend><div className="batch-mode" role="group" aria-label="Normal Day Period type">{([['months','Full Month'],['custom','Custom Dates'],['long','Long-term Package']] as const).map(([mode,label])=><button type="button" key={mode} aria-pressed={n.mode===mode} onClick={()=>normal({mode})}>{label}</button>)}</div>
 {n.mode==='months'?<><label>Add Normal Month<input type="month" value="" onChange={e=>{const m=e.target.value;if(m&&!n.months.includes(m))normal({months:[...n.months,m].sort()});}}/></label><div>{n.months.map(m=><label key={m}><input type="checkbox" checked onChange={()=>normal({months:n.months.filter(v=>v!==m)})}/>{monthLabel(m)}</label>)}</div></>:<><label>Start Date<input type="date" value={n.start} onChange={e=>normal({start:e.target.value})}/></label>{n.mode==='custom'?<label>End Date<input type="date" min={n.start} value={n.end} onChange={e=>normal({end:e.target.value})}/></label>:<p>Ongoing</p>}</>}
 </fieldset>{showCampaign?<fieldset><legend>Campaign Day Period</legend><div className="batch-mode" role="group" aria-label="Campaign period type">{([['months','Campaign Months'],['long','Long-term Package']] as const).map(([mode,label])=><button type="button" key={mode} aria-pressed={c.mode===mode} onClick={()=>campaign({mode})}>{label}</button>)}</div>
 {c.mode==='long'?<><label>Campaign Start Date<input type="date" value={c.start} onChange={e=>campaign({start:e.target.value})}/></label><p>Repeats every month · Ongoing</p>{events(c.events,e=>campaign({events:e}))}</>:<><label>Add Campaign Month<input type="month" value="" onChange={e=>{const m=e.target.value;if(!m||c.months[m])return;onChange({...value,normal:n.mode==='months'?{...n,months:[...new Set([...n.months,m])].sort()}:n,campaign:{...c,months:{...c.months,[m]:[]}}});}}/></label>{Object.entries(c.months).sort(([a],[b])=>a.localeCompare(b)).map(([m,selected])=><fieldset key={m}><legend>{monthLabel(m)}</legend>{events(selected,e=>campaign({months:{...c.months,[m]:e}}))}<label><input type="checkbox" checked onChange={()=>campaign({months:Object.fromEntries(Object.entries(c.months).filter(([month])=>month!==m))})}/>Include This Month</label></fieldset>)}<small>Adding a Campaign month also selects it for a Full Month Normal period.</small></>}
 </fieldset>:<p>Campaign Day & Normal Day Same Price · Both use the Normal Day Period.</p>}</div>;
}
const dateLabel=(value:string)=>value?value.split('-').reverse().join('/'):'—';
function DatesSummary({row}:{row:BatchPackage}){
 const d=row.dates;if(!d)return <span className="batch-muted">Dates Not Set</span>;
 return <div className="batch-date-summary"><p><b>Normal Day:</b> {d.normal.mode==='months'?d.normal.months.map(monthLabel).join(' | '):`${dateLabel(d.normal.start)} — ${d.normal.mode==='long'?'Ongoing':dateLabel(d.normal.end)}`}</p>{sameBatchPrice(row)?<p>Campaign Day & Normal Day Same Price</p>:<><b>Campaign Day:</b>{d.campaign.mode==='long'?<p>{dateLabel(d.campaign.start)} — Ongoing<br/>{d.campaign.events.map(e=>recurringEventLabels[e]).join(' | ')} · Every Month</p>:Object.entries(d.campaign.months).sort(([a],[b])=>a.localeCompare(b)).map(([m,events])=><p key={m}><b>{monthLabel(m)}:</b> {events.map(e=>recurringEventLabels[e]).join(' | ')}</p>)}</>}</div>;
}
function FailureDialog({journal,onClose,onFix}:{journal:BatchSaveJournal;onClose:()=>void;onFix:(id:string)=>void}){
 const ref=useRef<HTMLDivElement>(null),failed=journal.rows.filter(row=>['rejected','failed'].includes(journal.results[row.id]?.kind));
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.focus();return()=>previous?.focus();},[]);
 return <div className="batch-dialog-backdrop"><div className="batch-dialog" role="alertdialog" aria-modal="true" aria-labelledby="batch-failure-title" ref={ref} tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape')onClose();if(e.key==='Tab'){const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);if(!buttons.length)return;const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===ref.current)){e.preventDefault();first.focus();}}}}><button className="batch-close" type="button" aria-label="Close Error Summary" onClick={onClose}>×</button><h3 id="batch-failure-title">Some Packages Were Not Created</h3><p>{Object.values(journal.results).filter(r=>r.kind==='created').length} Created · {Object.values(journal.results).filter(r=>r.kind==='draft').length} Saved as Draft · {failed.length} Need Attention</p>{failed.map(row=><div key={row.id} className="batch-failure"><b>{row.name}</b><p className="batch-error">{journal.results[row.id].message}</p>{journal.results[row.id].kind==='rejected'?<button type="button" className="batch-primary" onClick={()=>onFix(row.id)}>Fix Package Errors</button>:<p>Creation could not be confirmed. Close this message and use Retry to check safely.</p>}</div>)}<div className="batch-action-row"><button type="button" className="batch-secondary" onClick={onClose}>Close</button></div></div></div>;
}
export function PackageBatchPreview({storeId,storeName,onExit,calculatorBatch,staging=false,defaultMarket="MY"}:{calculatorBatch?:CalculatorBatch;storeId:string;storeName:string;staging?:boolean;onExit:(message?:string)=>void;defaultMarket?:MarketCode}){
 const reviewKey=calculatorBatch && 'calculator-review:'+calculatorBatch.id;
 const [restored]=useState(()=>readBatchSession<{rows:BatchPackage[];selected:string[];step:1|2|3;gridChanged:boolean}>(reviewKey));
 const [applyMode,setApplyMode]=useState<'uniform'|'split_normal'>('split_normal'),[uniformSource,setUniformSource]=useState<PriceSourcePeriod|''>('');
 const [gridChanged,setGridChanged]=useState(restored?.gridChanged??false);
 const [step,setStep]=useState<1|2|3>(restored?.step??1),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [rows,setRows]=useState<BatchPackage[]>(restored?.rows??[]),[selected,setSelected]=useState<string[]>(restored?.selected??[]),[dirty,setDirty]=useState(!!calculatorBatch),[expanded,setExpanded]=useState<string|null>(null),[dates,setDates]=useState<BatchDates|null>(null);
 const [journal,setJournal]=useState<BatchSaveJournal|null>(null),[failure,setFailure]=useState<BatchSaveJournal|null>(null),[returnToPreview,setReturnToPreview]=useState(false),[individualDates,setIndividualDates]=useState(false);
 const [media,setMedia]=useState<Record<string,{project:string;images:PackageImageSelection}>>({});
 const mizino=storeName==='Mizino Premium';
 const imageUploadsEnabled = staging || process.env.NEXT_PUBLIC_PACKAGE_DRIVE_PRODUCTION_UPLOADS_ENABLED === "1";
 const imageRows=imageUploadsEnabled&&(mizino||packageImageDestination(storeName,'MY'))
  ? rows.filter(row=>packageImageMarkets(Object.keys(row.prices)).length)
  : [];
 const [imageChecks,setImageChecks]=useState<Record<string,Partial<Record<PackageImageSlot,PackageImageValidation>>>>({});
 const imageBlocked=imageRows.some(row=>PACKAGE_IMAGE_SLOTS.some(slot=>packageImageSlotTarget(slot,Object.keys(row.prices))&&imageChecks[row.id]?.[slot]));
 const updateImage=(id:string,slot:PackageImageSlot,file?:File)=>{
  setMedia(current=>{
   const row=current[id]??{project:'',images:{}};
   return {...current,[id]:{...row,images:{...row.images,[slot]:file}}};
  });
 };
 const [bulkPicking,setBulkPicking]=useState(false);
 const [bulkReport,setBulkReport]=useState<{selected:number;errors:string[]}|null>(null);
 const selectBulkImages=async(files:File[])=>{
  if(!files.length)return;
  setBulkPicking(true);
  setBulkReport(null);
  try{
   const selections=await Promise.all(files.map(async file=>{
    const issue=await packageImageIssue(file).catch(()=>"The image could not be read.");
    if(issue)return {file,issue};
    const match=packageBulkImageFileName(file.name);
    if(!match)return {file,issue:'Name the file “Package Name — MAIN” or “Package Name — PACKAGE”.'};
    const targets=imageRows.filter(row=>imageMatchKey(row.name)===imageMatchKey(match.packageName));
    if(targets.length!==1)return {file,issue:targets.length?'More than one package uses this name. Select the image on the package card.':'No package matches this file name.'};
    if(!packageImageSlotTarget(match.slot,Object.keys(targets[0].prices)))return {file,issue:'The SG suffix is for a package that sells in both MY and SG.'};
    return {file,id:targets[0].id,kind:match.slot};
   }));
   const counts=new Map<string,number>();
   for(const item of selections){
    if(!item.id||!item.kind)continue;
    const key=item.id+':'+item.kind;
    counts.set(key,(counts.get(key)??0)+1);
   }
   const additions:Record<string,PackageImageSelection>={};
   const errors:string[]=[];
   let selected=0;
   for(const item of selections){
    if(!item.id||!item.kind){errors.push(item.file.name+': '+item.issue);continue;}
    if((counts.get(item.id+':'+item.kind)??0)>1||media[item.id]?.images[item.kind]){
     errors.push(item.file.name+': An image is already selected or repeated for this slot.');
     continue;
    }
    (additions[item.id]??={})[item.kind]=item.file;
    selected++;
   }
   setMedia(current=>{
    const next={...current};
    for(const [id,images] of Object.entries(additions))next[id]={project:current[id]?.project??'',images:{...images,...current[id]?.images}};
    return next;
   });
   setBulkReport({selected,errors});
  }finally{setBulkPicking(false);}
 };
 const updateMedia=(id:string,patch:Partial<{project:string;images:PackageImageSelection}>)=>{
  setMedia(current=>({...current,[id]:{...(current[id]??{project:'',images:{}}),...patch}}));
 };
 const saving=useRef(false),editorRef=useRef<HTMLDivElement>(null),journalKey=calculatorBatch ? `shopeehub:calculator-save:${calculatorBatch.owner}:${storeId}` : `shopeehub:batch-save:${storeId}`;
 useEffect(()=>{if(!journal)writeBatchSession(reviewKey,{rows,selected,step,gridChanged});},[reviewKey,rows,selected,step,gridChanged,journal]);
 const persist=(value:BatchSaveJournal)=>{sessionStorage.setItem(journalKey,JSON.stringify(value));setJournal(value);};
 useEffect(()=>{try{const raw=sessionStorage.getItem(journalKey);if(raw){const saved=JSON.parse(raw) as BatchSaveJournal;if(saved.active&&saved.storeId===storeId&&Array.isArray(saved.rows)&&saved.requests&&saved.results){if(calculatorBatch && saved.rows.some(row=>!calculatorBatch.entries.some(entry=>entry.requestId===row.id)))setError('A previous Calculator batch has unfinished saves for this store. Resolve those results before starting a new batch.');
      setJournal(saved);setRows(saved.rows);setStep(3);setDirty(true);}}}catch{setError('Unable to restore the previous batch. Check existing packages before trying again.');}},[journalKey,storeId,calculatorBatch]);
 useEffect(()=>{const leave=(e:Event)=>{if(saving.current){e.preventDefault();setError('Please wait until the batch finishes saving.');return;}if(dirty&&!window.confirm('Leave this batch? Submitted results are retained for safe retry. Unsaved edits will be discarded.'))e.preventDefault();};const unload=(e:BeforeUnloadEvent)=>{if(dirty||saving.current){e.preventDefault();e.returnValue='';}};window.addEventListener('package-batch-leave',leave);window.addEventListener('beforeunload',unload);return()=>{window.removeEventListener('package-batch-leave',leave);window.removeEventListener('beforeunload',unload);};},[dirty]);
 useEffect(()=>{if(expanded)editorRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[expanded]);
 const listingIndex=useMemo(()=>indexListings(rows),[rows]);
 const rowIssues=(row:BatchPackage,includeDates=true)=>batchIssues(row,rows,includeDates,!!calculatorBatch,listingIndex);
 const contentInvalid=rows.filter(p=>rowIssues(p,false).length),invalid=rows.filter(p=>rowIssues(p).length),chosen=rows.filter(p=>selected.includes(p.id));
 const openEditor=(id:string,fromPreview=false)=>{setFailure(null);setExpanded(id);setReturnToPreview(fromPreview);setIndividualDates(false);setDates(null);setError('');setStep(2);};
 const create=async()=>{if(saving.current||bulkPicking||imageBlocked)return;saving.current=true;setBusy(true);setError('');try{
  if(rows.some(row=>rowIssues(row).length))throw Error('Fix all package issues before creating.');
  const uploads=journal?.imageUploads??{};
  const pending={...uploads};
  for(const row of rows){
   if(pending[row.id])continue;
   const choice=media[row.id];
   const kinds=PACKAGE_IMAGE_SLOTS.filter(slot=>choice?.images[slot]);
   if(!kinds.length)continue;
   if(kinds.some(slot=>!packageImageSlotTarget(slot,Object.keys(row.prices))))throw Error(`Review the image markets for ${row.name}.`);
   if(!packageImageDestination(storeName,'MY',choice.project||undefined))throw Error('Choose a Media Resources project for each package with images.');
   pending[row.id]={project:choice.project,kinds};
  }
  const withImages=rows.filter(row=>pending[row.id]?.kinds.length);
  for(const row of withImages){
   if(pending[row.id].kinds.some(kind=>!media[row.id]?.images[kind]))throw Error(`Reselect the pending images for ${row.name} before retrying.`);
  }
  if(withImages.length && !(await fetch('/api/packages/images',{method:'HEAD',signal:AbortSignal.timeout(20000)})).ok)throw Error('Drive is unavailable. Try again.');
  const initial={...(journal??{storeId,storeName,rows:structuredClone(rows),requests:Object.fromEntries(rows.map(row=>[row.id,crypto.randomUUID()])),results:{},active:true}),imageUploads:pending};
  initial.rows.forEach(row=>batchCreatePayload(row,storeId,storeName,initial.requests[row.id],!!calculatorBatch));persist(initial);
  const result=await submitBatch(initial,persist,fetch,!!calculatorBatch);
  for(const row of withImages){
   const receipt=result.results[row.id];
   if(!receipt||!['created','draft'].includes(receipt.kind))continue;
   if(!receipt.packageId||!receipt.version)throw Error(`${row.name} was saved. Its version could not be confirmed for upload.`);
   for(const kind of [...pending[row.id].kinds]){
    const file=media[row.id].images[kind]!;
    if(!file)continue;
    const payload=new FormData();
    payload.set('packageId',receipt.packageId);
    payload.set('version',String(receipt.version));
    payload.set('project',pending[row.id].project);
    const target=packageImageSlotTarget(kind,Object.keys(row.prices));
    if(!target)throw Error(`Review the image markets for ${row.name}.`);
    payload.set('market',target.market);
    payload.set(target.kind,file);
    const upload=await fetch('/api/packages/images',{method:'POST',body:payload,signal:AbortSignal.timeout(60000)}).catch(()=>null);
    if(!upload?.ok){
     const status=upload?.status;
     const detail=(status===400||status===413)?await upload?.json().catch(()=>null):null;
     const hint=typeof detail?.error==='string'?detail.error
      :status===400?'The server rejected the image or its upload details.'
      :status===401?'Your Dashboard login expired.'
      :status===403?'The server denied the upload.'
      :status===404?'The saved package or version is unavailable for upload.'
      :status===413?'The image exceeds the server upload limit.'
      :status===422?'Media Resources is unavailable for the selected project.'
      :status===503?'The server could not confirm the Google Drive upload.'
      :'The upload request did not complete.';
     throw Error(`${row.name} was saved. ${kind} image: ${hint}${status ? ` (HTTP ${status})` : ''} Retry Image Upload to continue.`);
    }
    pending[row.id]={...pending[row.id],kinds:pending[row.id].kinds.filter(item=>item!==kind)};
    result.imageUploads={...pending};
    persist(structuredClone(result));
   }
   updateMedia(row.id,{images:{}});
  }
  if(result.rows.every(row=>['created','draft'].includes(result.results[row.id]?.kind))){persist({...result,active:false});setDirty(false);onExit(`${Object.values(result.results).filter(r=>r.kind==='created').length} Packages Created · ${Object.values(result.results).filter(r=>r.kind==='draft').length} Saved as Draft`);}
  else setFailure(result);
 }catch(err){setError(err instanceof Error?err.message:'Unable to save batch.');}finally{saving.current=false;setBusy(false);}};
 const patch=(id:string,update:Partial<BatchPackage>)=>{if(journal&&journal.results[id]?.kind!=='rejected')return;setDirty(true);setRows(current=>current.map(p=>p.id===id?{...p,...update}:p));};
 const exit=()=>{if(saving.current)return;if(journal){const unresolved=journal.rows.some(r=>journal.imageUploads?.[r.id]?.kinds.length||!journal.results[r.id]||!['created','draft'].includes(journal.results[r.id].kind));if(unresolved&&!window.confirm('Some packages or images are still pending. The batch will be retained, but images must be reselected.'))return;if(!unresolved)persist({...journal,active:false});onExit();return;}if(!dirty||window.confirm('This batch is not saved. Return and discard the preview?'))onExit();};
 const correct=(row:BatchPackage)=>{if(!journal||journal.results[row.id]?.kind!=='rejected')return;const issues=rowIssues(row);if(issues.length){setError(issues.join(' '));return;}const next={...journal,rows:journal.rows.map(r=>r.id===row.id?structuredClone(row):r),requests:{...journal.requests,[row.id]:crypto.randomUUID()},results:{...journal.results,[row.id]:{kind:'ready' as const,message:'Corrected · Ready to create'}}};try{persist(next);setError('');setExpanded(null);setStep(3);}catch{setError('Unable to retain corrections. Please try again.');}};
 const finishEdit=(p:BatchPackage)=>{const problems=rowIssues(p,returnToPreview||!!p.dates);if(problems.length){setError(problems.join(' '));return;}if(journal){correct(p);return;}setExpanded(null);setError('');if(returnToPreview)setStep(3);};
 const packageCount=rows.length+' Package'+(rows.length===1?'':'s');
 const pendingImages=rows.some(row=>journal?.imageUploads?.[row.id]?.kinds.length||Object.values(media[row.id]?.images??{}).some(Boolean));
 const onlyImageRetry=!!journal&&journal.rows.every(row=>['created','draft'].includes(journal.results[row.id]?.kind));
 const readyForPreview=rows.length>0&&invalid.length===0;
 const finalDateSelection=chosen.length>0&&invalid.every(row=>selected.includes(row.id));
 const openDates=(targets:BatchPackage[])=>{
  if(!targets.length)return;
  setSelected(targets.map(p=>p.id));setExpanded(null);setError('');
  setApplyMode(targets.every(p=>p.pricingMode==='uniform')?'uniform':'split_normal');
  const source=targets[0].priceApplication?.sourcePeriod;
  setUniformSource(targets.every(p=>p.priceApplication?.sourcePeriod===source)?source??'':'');
  setDates(structuredClone(targets[0].dates??blankDates()));
 };
 const applySelectedDates=()=>{
  if(!dates||!chosen.length||journal)return;
  try{
   const priced=rows.map(p=>selected.includes(p.id)?applyBatchPricing(p,applyMode,uniformSource||undefined):p);
   const next=applyBatchDates(priced,selected,dates);
   const issues=[...new Set(next.filter(p=>selected.includes(p.id)).flatMap(p=>dateIssues(dates,sameBatchPrice(p))))];
   if(issues.length){setError(issues.join(' '));return;}
   if(chosen.length>1&&chosen.some(p=>p.dates)&&!window.confirm(`Replace dates for ${chosen.length} selected packages?`))return;
   setRows(next);setDirty(true);setDates(null);setError('');
   if(next.every(p=>!batchIssues(p,next,true,!!calculatorBatch).length))setStep(3);
  }catch(err){setError(err instanceof Error?err.message:'Unable to apply dates.');}
 };
 const showIssue=(issues:string[],match:(issue:string)=>boolean)=>{const found=issues.filter(match);return found.length?<span className="batch-field-error">{found.join(' ')}</span>:null;};
 const reviewRows=async(parsed:BatchPackage[])=>{
  const response=await fetch('/api/package-batch-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId,rows:parsed})});
  const checked=await response.json();
  if(!response.ok||!Array.isArray(checked.rows))throw Error(checked.error||'Unable to verify these packages.');
  const next=checked.rows as BatchPackage[];
  setRows(next);setSelected(next.map(p=>p.id));setDates(null);setExpanded(null);setDirty(true);setStep(2);
 };
 const reviewGrid=async(parsed:BatchPackage[])=>{
  if(busy)return;
  if(rows.length&&!gridChanged){setError('');setStep(2);return;}
  if(rows.length&&!window.confirm('Replace the current review, including its edits and dates, with these table entries?'))return;
  setBusy(true);setError('');
  try{const linked=calculatorBatch?await linkCalculatorRows(calculatorBatch,parsed):parsed;await reviewRows(linked);setGridChanged(false);}
  catch(err){setError(err instanceof Error?err.message:'Unable to review table entries.');}
  finally{setBusy(false);}
 };
 return <section className="batch-workspace"><header><div><p className="kicker">{staging?"STAGING · ":""}{storeName}</p><h2>{calculatorBatch?'Create Packages from Calculator':'Create Packages'}</h2></div><button className="batch-secondary" type="button" disabled={busy} onClick={exit}>Back to Packages</button></header>
 <ol className="batch-steps">{['Enter Packages','Review & Set Dates','Final Preview'].map((text,i)=><li key={text} aria-current={step===i+1?'step':undefined}>{i+1}. {text}</li>)}</ol>
 {error&&step!==3&&<p role="alert" className="batch-error">{error}</p>}
 {!journal&&<div hidden={step!==1}><PackageEntryGrid defaultMarket={defaultMarket} calculatorBatch={calculatorBatch} storeId={storeId} busy={busy} onEdit={()=>{setDirty(true);setGridChanged(true);setError('');}} onReview={reviewGrid}/></div>}
 {step===1&&rows.length>0&&<button type="button" className="batch-secondary" disabled={busy} onClick={()=>{setError('');setStep(2);}}>Return to Current Review</button>}
 {step===2&&<>
 {!dates&&<><div className="batch-toolbar"><p>{packageCount}</p><button className="batch-secondary" type="button" disabled={!!journal} onClick={()=>{setError('');setStep(1);}}>Back to Entry</button>{!readyForPreview&&<label><input type="checkbox" disabled={!!journal} checked={!!rows.length&&selected.length===rows.length} onChange={e=>setSelected(e.target.checked?rows.map(p=>p.id):[])}/>Select All</label>}</div>
 <div className="batch-table-scroll"><table><thead><tr>{!readyForPreview&&<th>Select</th>}<th>Package / Platform SKU</th><th>Prices</th><th>Inventory</th><th>Period</th><th>Edit</th></tr></thead><tbody>{rows.map(p=>{const issues=rowIssues(p,false);return <tr key={p.id}>{!readyForPreview&&<td><input type="checkbox" disabled={!!journal} aria-label={`Select ${p.name}`} checked={selected.includes(p.id)} onChange={e=>setSelected(current=>e.target.checked?[...current,p.id]:current.filter(id=>id!==p.id))}/></td>}<td><b>{p.name||'Unnamed Package'}</b>{Object.entries(p.skus).filter(([,v])=>v).map(([k,v])=><div key={k}>{k}: {listingValues(v).join(' · ')}</div>)}{issues.length>0&&<p className="batch-error">{issues[0]}</p>}</td><td>{Object.entries(p.prices).map(([m,v])=><div key={m}>{m} · Normal {v.normal||'—'} / Campaign {v.campaign||v.normal||'—'}{p.pricingMode==='split_normal'?` / Normal 16th–End ${v.normalLate||'—'}`:''}</div>)}</td><td>{p.items.filter(i=>i.sku||i.quantity).length} Items</td><td><DatesSummary row={p}/>{p.dates&&!journal&&<button type="button" className="batch-text-button" onClick={()=>openDates([p])}>Edit Dates</button>}</td><td><button type="button" disabled={!!journal&&journal.results[p.id]?.kind!=='rejected'} aria-expanded={expanded===p.id} onClick={()=>expanded===p.id?setExpanded(null):openEditor(p.id)}>Edit Details</button></td></tr>;})}</tbody></table></div>
 {rows.filter(p=>p.id===expanded&&(!journal||journal.results[p.id]?.kind==='rejected')).map(p=>{const issues=rowIssues(p,false);return <div className="batch-panel batch-editor" key={p.id} ref={editorRef}><button type="button" className="batch-close" aria-label="Close Package Editor" onClick={()=>{setExpanded(null);setError('');if(returnToPreview)setStep(3);}}>×</button><h3>Edit {p.name||'Package'}</h3><p className="batch-muted">Changes are kept in this batch as you edit.</p>{journal?.results[p.id]?.kind==='rejected'&&<p role="alert" className="batch-error">{journal.results[p.id].message} This package was not created.</p>}<label>Package Name<input aria-label="Package Name" aria-invalid={issues.some(i=>i.startsWith('Package Name'))} value={p.name} onChange={e=>patch(p.id,{name:e.target.value})}/>{showIssue(issues,i=>i.startsWith('Package Name'))}</label>
 <div className="batch-fields"><label>Package Pricing<select aria-label="Package Pricing" value={p.pricingMode==='uniform'?'uniform':'split_normal'} onChange={e=>{if(e.target.value==='split_normal')patch(p.id,applyBatchPricing(p,'split_normal'));else patch(p.id,{pricingMode:'uniform',threePeriodPrices:structuredClone(p.threePeriodPrices??p.prices),priceApplication:undefined});}}>{PACKAGE_PRICING_MODES.map(mode=><option key={mode} value={mode}>{pricingModeLabels[mode]}</option>)}</select></label>{p.pricingMode==='uniform'&&<label>Whole-month Price From<select aria-label="Whole-month Price From" value={p.priceApplication?.sourcePeriod??''} onChange={e=>{try{patch(p.id,applyBatchPricing(p,'uniform',e.target.value as PriceSourcePeriod));setError('');}catch(err){setError((err as Error).message);}}}><option value="">Select a price</option>{PRICE_SOURCE_PERIODS.map(period=><option key={period} value={period}>{pricingPeriodLabels[period]}</option>)}</select></label>}</div>
 <div className="batch-fields">{Object.entries(p.prices).map(([m,v])=><fieldset key={m}><legend>{m} Prices</legend>{(['original','normal',...(p.pricingMode==='uniform'?[]:['campaign' as const]),...(p.pricingMode==='split_normal'?['normalLate' as const]:[])] as const).map(k=><label key={k}>{k==='campaign'?'Campaign Price (Blank = Normal)':k==='normal'?(p.pricingMode==='split_normal'?'Disc Price · 1st–15th':p.pricingMode==='uniform'?'Disc Price · All Month':'Normal Price'):k==='normalLate'?'Normal 16th–End Price':'Original Price'}<input aria-label={`${m} ${k} Price`} aria-invalid={issues.some(i=>i.startsWith(m))} type="number" min="0.01" step="0.01" value={v[k]} onChange={e=>patch(p.id,{prices:{...p.prices,[m]:{...v,[k]:e.target.value,...(p.pricingMode==='uniform'&&k==='normal'?{campaign:e.target.value,normalLate:e.target.value}:{})}}})}/></label>)}{showIssue(issues,i=>i.startsWith(m))}</fieldset>)}</div>
 <div className="batch-fields">{listingPlatforms.map(k=><div key={k} className="review-listing-field"><span>{k} SKU</span>
 <PlatformListingInputs platform={k} value={p.skus[k]} label={`${k} SKU`} invalid={issues.some(i=>i.startsWith('Platform SKU'))||journal?.results[p.id]?.kind==='rejected'}
   conflict={sku=>listingConflict(listingIndex,p.id,k,sku)} onChange={value=>patch(p.id,{skus:{...p.skus,[k]:value}})}/>
 {showIssue(issues,i=>i.startsWith('Platform SKU'))}{journal?.results[p.id]?.kind==='rejected'&&p.skus[k]&&<span className="batch-field-error">Check this SKU against the conflict shown above.</span>}</div>)}</div>
 <h4>Inventory Items</h4><div className="component-editor">{p.items.map((item,i)=><InventorySkuPicker key={item.uiKey??i} storeId={storeId} index={i} value={{inventorySku:item.sku,name:item.name??'',quantity:item.quantity===""?0:Number(item.quantity),kind:'product'}} duplicateMessage={duplicateInventory(p.items).find(d=>d.index===i)?.message} onChange={value=>patch(p.id,{items:p.items.map((v,j)=>j===i?{...v,sku:value.inventorySku,name:value.name,quantity:String(value.quantity)}:v)})} onRemove={()=>patch(p.id,{items:p.items.filter((_,j)=>j!==i)})}/>)}</div>{showIssue(issues,i=>i.startsWith('Inventory'))}{p.items.length<MAX_INVENTORY_ITEMS&&<button type="button" onClick={()=>patch(p.id,{items:[...p.items,{sku:'',name:'',quantity:'1',uiKey:crypto.randomUUID()}]})}>+ Add Inventory Item</button>}
 {p.exportSnapshot&&<div className="batch-panel"><b>Calculator Settings Linked</b><p>Original MY prices: Normal {p.exportSnapshot.normal.toFixed(2)} · Campaign {p.exportSnapshot.campaign.toFixed(2)}</p>{!calculatorBatch&&adjustedPrices(p.prices,p.exportSnapshot,p.priceApplication)&&<label>Price Change Reason<input aria-label="Price Change Reason" value={p.priceAdjustmentReason??''} onChange={e=>patch(p.id,{priceAdjustmentReason:e.target.value})} placeholder="Why are you changing the Calculator price?"/>{showIssue(issues,i=>i.startsWith('Price Adjustment'))}</label>}</div>}

 {p.dates&&<><DatesSummary row={p}/><button type="button" className="batch-secondary" onClick={()=>setIndividualDates(v=>!v)}>Edit Dates</button>{individualDates&&<><BatchDatesEditor value={p.dates} onChange={dates=>patch(p.id,{dates})} showCampaign={!sameBatchPrice(p)}/>{dateIssues(p.dates,sameBatchPrice(p)).map(issue=><p key={issue} className="batch-error">{issue}</p>)}</>}</>}
 <div className="batch-action-row"><button className="batch-primary" type="button" onClick={()=>finishEdit(p)}>Next</button></div></div>;})}
 {!expanded&&!journal&&<div className="batch-action-row batch-next-actions">{contentInvalid.length>0&&<p className="batch-error">Correct the highlighted package details before continuing.</p>}{readyForPreview?<button className="batch-primary" type="button" onClick={()=>{setError('');setStep(3);}}>Continue to Final Preview</button>:<button className="batch-primary" type="button" disabled={!chosen.length||!!contentInvalid.length} onClick={()=>openDates(chosen)}>Set Dates ({chosen.length})</button>}</div>}</>}
 {dates&&<div className="batch-panel"><h3>Set Dates for {selected.length} Selected {selected.length===1?'Package':'Packages'}</h3><p>These dates apply to the selected packages only.</p><div className="batch-fields"><label>Package Pricing<select aria-label="Selected Package Pricing" value={applyMode} onChange={e=>setApplyMode(e.target.value as typeof applyMode)}>{PACKAGE_PRICING_MODES.map(mode=><option key={mode} value={mode}>{pricingModeLabels[mode]}</option>)}</select></label>{applyMode==='uniform'&&<label>Whole-month Price From<select aria-label="Selected Whole-month Price From" value={uniformSource} onChange={e=>setUniformSource(e.target.value as PriceSourcePeriod)}><option value="">Select a price</option>{PRICE_SOURCE_PERIODS.map(period=><option key={period} value={period}>{pricingPeriodLabels[period]}</option>)}</select></label>}</div><BatchDatesEditor value={dates} onChange={setDates} showCampaign={applyMode!=='uniform'}/><div className="batch-action-row"><button className="batch-primary" type="button" disabled={!!journal||!chosen.length} onClick={applySelectedDates}>{finalDateSelection?'Continue to Final Preview':`Apply Dates to ${chosen.length} Package${chosen.length===1?'':'s'}`}</button><button className="batch-cancel" type="button" onClick={()=>{setDates(null);setError('');}}>Cancel</button></div></div>}
 </>}
 {step===3&&<div><h3>{packageCount} · Final Preview</h3><p>Check your prices, dates and inventory items before creating these packages for {storeName}.</p><div className="batch-preview-grid">
 {!journal&&imageRows.length>0&&<fieldset className="batch-panel" disabled={busy||bulkPicking}>
  <legend>Bulk Upload Images</legend>
  <p>Choose multiple images at once. Name files after the package, for example “Summer Set — MAIN.jpg” and “Summer Set — PACKAGE.jpg”.</p>
  {imageRows.some(row=>packageImageMarkets(Object.keys(row.prices)).length===2)&&
   <p><small>For an SG-only replacement, add SG before the image type, such as “Summer Set — SG — PACKAGE.jpg”.</small></p>}
  <p><small>JPG, PNG or WebP · Square (1:1) · Under 2 MB each</small></p>
  <label>Select images <input type="file" multiple accept="image/jpeg,image/png,image/webp"
   onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';void selectBulkImages(files);}} /></label>
  {bulkPicking&&<p role="status">Checking images…</p>}
  {bulkReport&&<p role="status">{bulkReport.selected} added</p>}
  {!!bulkReport?.errors.length&&<div role="alert" className="package-image-error">
   <strong>{bulkReport.errors.length} {bulkReport.errors.length===1?'image':'images'} rejected</strong>
   <ul>{bulkReport.errors.map((error,index)=><li key={index}>{error}</li>)}</ul>
  </div>}
 </fieldset>}
 {rows.map(p=>{const result=journal?.results[p.id];return <article className={`batch-panel batch-preview-card${result?.kind==='rejected'?' batch-rejected':''}`} key={p.id}><div className="batch-card-heading"><h3>{p.name}</h3>{(!journal||result?.kind==='rejected')&&<button type="button" className={result?.kind==='rejected'?'batch-primary':'batch-secondary'} disabled={busy} onClick={()=>openEditor(p.id,true)}>{result?.kind==='rejected'?'Fix Package Errors':'Edit Package'}</button>}</div>{result&&<p role="status" className={['failed','rejected'].includes(result.kind)?'batch-error':''}><b>{result.kind==='created'?'Created':result.kind==='draft'?'Saved as Draft':result.kind==='rejected'?'Not Created':result.kind==='ready'?'Ready to Create':'Not Confirmed'}</b> · {result.message}</p>}{Object.entries(p.skus).filter(([,v])=>v).map(([k,v])=><p key={k}>{k} SKU: <b>{listingValues(v).join(' · ')}</b></p>)}{Object.entries(p.prices).map(([m,v])=><div className="batch-price-card" key={m}><b>{m} · {MARKET_CONFIG[m as MarketCode].symbol}</b><span>Original Price <s>{MARKET_CONFIG[m as MarketCode].symbol} {Number(v.original).toFixed(2)}</s></span><div><span>{p.pricingMode!=='split_normal'&&Number(v.normal)===Number(v.campaign||v.normal)?'Campaign Day & Normal Day Same Price':p.pricingMode==='split_normal'?'Normal Day · 1st–15th':'Normal Day Price'}</span><strong>{MARKET_CONFIG[m as MarketCode].symbol} {Number(v.normal).toFixed(2)}</strong></div>{(p.pricingMode==='split_normal'||Number(v.normal)!==Number(v.campaign||v.normal))&&<div><span>Campaign Day Price</span><strong>{MARKET_CONFIG[m as MarketCode].symbol} {Number(v.campaign||v.normal).toFixed(2)}</strong></div>}{p.pricingMode==='split_normal'&&<div><span>Normal Day · 16th–End</span><strong>{MARKET_CONFIG[m as MarketCode].symbol} {Number(v.normalLate).toFixed(2)}</strong></div>}</div>)}<DatesSummary row={p}/>{p.exportSnapshot&&<details className="batch-pricing-evidence"><summary>Calculator Settings · {adjustedPrices(p.prices,p.exportSnapshot,p.priceApplication)?'Price Adjusted':'Original Calculated Prices'}</summary>{p.exportSnapshot.scenarios.map(snapshot=><p key={snapshotPeriod(snapshot)}><b>{pricingPeriodLabels[snapshotPeriod(snapshot)]}</b> · {snapshot.pricingGoal==='facebookPayout'?'Match Meta Order Income':snapshot.pricingGoal==='sameCustomerPrice'?'Match Meta Buyer Payment':'Lower Than Meta'} · Meta RM {snapshot.facebookPrice.toFixed(2)} · Shopee RM {snapshot.suggestedShopeePrice.toFixed(2)}</p>)}{!calculatorBatch&&p.priceAdjustmentReason&&<p>Price Change Reason: {p.priceAdjustmentReason}</p>}</details>}<h4>Inventory Items</h4><ul>{p.items.filter(i=>i.sku||i.quantity).map((i,j)=><li key={j}>{i.sku}{i.name&&i.name!==i.sku?' · '+i.name:''} × {i.quantity}</li>)}</ul>
 {imageRows.includes(p)&&
  (!journal||!!journal.imageUploads?.[p.id]?.kinds.length)&&<>
  {journal?.imageUploads?.[p.id]?.kinds.length ? <p role="status">Pending images: {journal.imageUploads[p.id].kinds.join(', ')}. Reselect the same files if needed.</p> : null}
  <PackageImageFields images={media[p.id]?.images??{}} project={journal?.imageUploads?.[p.id]?.project??media[p.id]?.project??''}
   markets={packageImageMarkets(Object.keys(p.prices))} pending={journal?.imageUploads?.[p.id]?.kinds}
   mizino={mizino} disabled={busy||bulkPicking} projectLocked={!!journal?.imageUploads?.[p.id]}
   onValidationChange={(slot,state)=>setImageChecks(current=>({...current,[p.id]:{...current[p.id],[slot]:state}}))}
   onProjectChange={project=>updateMedia(p.id,{project})}
   onChange={(slot,file)=>updateImage(p.id,slot,file)}/>
  </>}
 </article>;})}</div>
 {error&&<p role="alert" className="package-image-error">{error}</p>}
 <div className="batch-save-actions batch-action-row">{!journal&&<button type="button" className="batch-secondary" disabled={busy} onClick={()=>{setExpanded(null);setStep(2);}}>Back to Edit</button>}<button className="batch-primary" type="button" disabled={busy||bulkPicking||imageBlocked||!!invalid.length||!rows.length||!pendingImages&&!!journal&&journal.rows.every(r=>journal.results[r.id]&&!['failed','ready'].includes(journal.results[r.id].kind))} onClick={create}>{busy?'Saving Packages…':onlyImageRetry?'Retry Image Upload':journal?(Object.values(journal.results).some(r=>r.kind==='ready')?'Create Corrected Packages':'Retry Unconfirmed Packages'):`Create ${packageCount}`}</button>
 {journal&&<p role="status">{Object.values(journal.results).filter(r=>r.kind==='created').length} Created · {Object.values(journal.results).filter(r=>r.kind==='draft').length} Saved as Draft · {Object.values(journal.results).filter(r=>r.kind==='failed').length} Unconfirmed · {Object.values(journal.results).filter(r=>r.kind==='rejected').length} Need Correction</p>}</div></div>}
 {failure&&<FailureDialog journal={failure} onClose={()=>setFailure(null)} onFix={id=>openEditor(id,true)}/>}
 </section>;
}
