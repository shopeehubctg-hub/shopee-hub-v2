"use client";
import "./pricing-periods.css";
import {PACKAGE_PRICING_MODES,PRICE_SOURCE_PERIODS,pricingModeLabels,pricingPeriodLabels,type PriceSourcePeriod} from './pricing-periods';
import {PlatformListingInputs} from './platform-listing-inputs';
import {indexListings, listingConflict, listingPlatforms, listingValues} from './listing-skus';
import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {applyBatchPricing,batchIssues,blankDates,dateIssues,earlyBirdCampaignWindows,hasBatchCampaign,sameBatchPrice,type BatchDates,type BatchPackage} from './package-batch-model';
import {recurringEventIds,recurringEventLabels,type RecurringEventId} from './recurring-campaign';
import './package-batch.css';
import {PackageImageFields,type PackageImageSelection,type PackageImageValidation} from './package-image-fields';
import {PACKAGE_IMAGE_SLOTS, imageListingKey, packageImageMarkets, packageImageSlotTarget, type PackageImageSlot} from './package-image-markets';
import {PackageBulkImages, type BulkImageAssignment} from './package-bulk-images';
import {packageImageDestination} from './package-image-destination';
import {checkPackageImageFolders, packageImageError} from './package-image-readiness';
import {linkCalculatorRows,readBatchSession,writeBatchSession,type CalculatorBatch} from './calculator-batch-entry';
import {PackageEntryGrid,type PackageGridPreview} from './package-entry-grid';
import {createDraftKey,writeCreateDraft,type CreateDraft,type CreateDraftGrid,type CreateDraftMedia,type CreateDraftSchedule} from './package-create-draft';
import {InventorySkuPicker} from './inventory-sku-picker';
import {duplicateInventory,MAX_INVENTORY_ITEMS} from './inventory-items';
import {adjustedPrices} from './pricing-evidence';
import {marketDate,type MarketCode} from './markets';
import {PackageSellingSchedule} from './package-selling-schedule';
import {batchCreatePayload,submitBatch,type BatchSaveJournal} from './package-batch-save';
const monthLabel=(m:string)=>new Date(m+'-01T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
const isEarlyBird=(dates:BatchDates)=>dates.compact&&dates.normal.mode==='custom';
const scheduleMode=({dates,mode}:CreateDraftSchedule)=>isEarlyBird(dates)&&mode==='split_normal'?'uniform':mode;

function PriceModeButtons({mode,periodMode,onChange}:{mode:CreateDraftSchedule['mode'];periodMode:'normal_campaign'|'split_normal';onChange:(value:CreateDraftSchedule['mode'])=>void}){
 return <div className="selling-mode selling-price-mode" role="group" aria-label="Package pricing">
  <button type="button" aria-pressed={mode==='uniform'} onClick={()=>onChange('uniform')}>Same Price Every Day</button>
  <button type="button" aria-pressed={mode===periodMode} onClick={()=>onChange(periodMode)}>Normal Day Price &amp; Campaign Day Price</button>
 </div>;
}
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
 const samePrice=sameBatchPrice(row);
 return <div className="batch-date-summary">
  <p><b>{isEarlyBird(d)?'Early Bird':'Normal Day'}:</b> {d.normal.mode==='months'?d.normal.months.map(monthLabel).join(' | '):`${dateLabel(d.normal.start)} — ${d.normal.mode==='long'?'Ongoing':dateLabel(d.normal.end)}`}</p>
  {samePrice?<p>Same Price Every Day</p>:d.compact&&!hasBatchCampaign(d)?<p>No Campaign price · Normal prices apply</p>:<>
   <b>Campaign Day:</b>
   {isEarlyBird(d)?earlyBirdCampaignWindows(d).filter(window=>d.campaign.events.includes(window.event)).map(({event,from,to})=>
    <p key={event+from}>{recurringEventLabels[event]} · {dateLabel(from)}{from!==to&&` — ${dateLabel(to)}`}</p>)
    :d.campaign.mode==='long'?<p>{dateLabel(d.campaign.start)} — Ongoing<br/>{d.campaign.events.map(e=>recurringEventLabels[e]).join(' | ')} · Every Month</p>
    :Object.entries(d.campaign.months).sort(([a],[b])=>a.localeCompare(b)).map(([m,events])=><p key={m}><b>{monthLabel(m)}:</b> {events.map(e=>recurringEventLabels[e]).join(' | ')}</p>)}
  </>}
 </div>;
}
function FailureDialog({journal,onClose,onFix}:{journal:BatchSaveJournal;onClose:()=>void;onFix:(id:string)=>void}){
 const ref=useRef<HTMLDivElement>(null),failed=journal.rows.filter(row=>['rejected','failed'].includes(journal.results[row.id]?.kind));
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.focus();return()=>previous?.focus();},[]);
 return <div className="batch-dialog-backdrop"><div className="batch-dialog" role="alertdialog" aria-modal="true" aria-labelledby="batch-failure-title" ref={ref} tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape')onClose();if(e.key==='Tab'){const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);if(!buttons.length)return;const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===ref.current)){e.preventDefault();first.focus();}}}}><button className="batch-close" type="button" aria-label="Close Error Summary" onClick={onClose}>×</button><h3 id="batch-failure-title">Some Packages Were Not Created</h3><p>{Object.values(journal.results).filter(r=>r.kind==='created').length} Created · {Object.values(journal.results).filter(r=>r.kind==='draft').length} Saved as Draft · {failed.length} Need Attention</p>{failed.map(row=><div key={row.id} className="batch-failure"><b>{row.name}</b><p className="batch-error">{journal.results[row.id].message}</p>{journal.results[row.id].kind==='rejected'?<button type="button" className="batch-primary" onClick={()=>onFix(row.id)}>Fix Package Errors</button>:<p>Creation could not be confirmed. Close this message and use Retry to check safely.</p>}</div>)}<div className="batch-action-row"><button type="button" className="batch-secondary" onClick={onClose}>Close</button></div></div></div>;
}
export function PackageBatchPreview({storeId,storeName,onExit,calculatorBatch,staging=false,defaultMarket="MY",draftOwner,initialDraft}:{calculatorBatch?:CalculatorBatch;storeId:string;storeName:string;staging?:boolean;onExit:(message?:string)=>void;defaultMarket?:MarketCode;draftOwner?:string;initialDraft?:CreateDraft}){
 const gridDraft=useRef<CreateDraftGrid>(null);
 const savedDraft=useRef(initialDraft);
 const draftKey=draftOwner?createDraftKey(draftOwner,storeId,calculatorBatch?'calculator':'packages'):undefined;
 const reviewKey=calculatorBatch && 'calculator-review:'+calculatorBatch.id;
 type Schedule = CreateDraftSchedule;
 const [restored]=useState(()=>readBatchSession<{shared?:Schedule;overrides?:Record<string,Schedule>;rows?:BatchPackage[]}>(reviewKey));
 const [shared,setShared]=useState<Schedule>(initialDraft?.shared??restored?.shared??{dates:blankDates(true),mode:'split_normal',source:''});
 const [overrides,setOverrides]=useState<Record<string,Schedule>>(()=>initialDraft?.overrides??restored?.overrides??Object.fromEntries(
  (restored?.rows??[]).flatMap<[string,Schedule]>(row=>row.dates?[[row.id,{dates:row.dates,mode:row.pricingMode??'split_normal',source:row.priceApplication?.sourcePeriod??''}]]:[])
 ));
 const [grid,setGrid]=useState<PackageGridPreview>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[showGridErrors,setShowGridErrors]=useState(false);
 const [savingDraft,setSavingDraft]=useState(false);
 const [journalRows,setRows]=useState<BatchPackage[]>(initialDraft?.journal?.rows??[]),[dirty,setDirty]=useState(!!calculatorBatch&&!initialDraft),[expanded,setExpanded]=useState<string|null>(null);
 const [journal,setJournal]=useState<BatchSaveJournal|null>(initialDraft?.journal??null),[failure,setFailure]=useState<BatchSaveJournal|null>(null),[individualDates,setIndividualDates]=useState(false);
 const applySchedule=useCallback((row:BatchPackage):BatchPackage=>{
  const schedule=overrides[row.id]??shared;
  const {dates,source}=schedule;
  const pricingMode=scheduleMode(schedule);
  const priceSource=source||(dates.compact&&!calculatorBatch||isEarlyBird(dates)&&schedule.mode==='split_normal'?'normal_1_15':'');
  if(pricingMode==='uniform'&&priceSource) {
   try{return {...applyBatchPricing(row,pricingMode,priceSource),dates};}
   catch {return {...row,pricingMode,dates,threePeriodPrices:row.prices};}
  }
  if(pricingMode==='uniform')return {...row,pricingMode,dates,threePeriodPrices:row.prices};
  const prices=dates.compact&&!hasBatchCampaign(dates)
   ? Object.fromEntries(Object.entries(row.prices).map(([market,price])=>[market,{...price,campaign:''}]))
   : row.prices;
  return {...row,prices,pricingMode,dates};
 },[calculatorBatch,overrides,shared]);
 const today=marketDate(defaultMarket);
 const datesEditor=(dates:BatchDates,onChange:(dates:BatchDates)=>void,showCampaign:boolean)=>dates.compact
  ? <PackageSellingSchedule value={dates} onChange={onChange} today={today} showCampaign={showCampaign}/>
  : <BatchDatesEditor value={dates} onChange={onChange} showCampaign={showCampaign}/>;
 const rows=journal?journalRows:(grid?.rows??[]).map(applySchedule);
 const [media,setMedia]=useState<CreateDraftMedia>(initialDraft?.media??{});
 const mizino=storeName==='Mizino Premium';
 const imageUploadsEnabled = staging || process.env.NEXT_PUBLIC_PACKAGE_DRIVE_PRODUCTION_UPLOADS_ENABLED === "1";
 const imageRows=imageUploadsEnabled&&(mizino||packageImageDestination(storeName,'MY'))
  ? rows.filter(row=>packageImageMarkets(Object.keys(row.prices)).length)
  : [];
 const [imageChecks,setImageChecks]=useState<Record<string,Partial<Record<PackageImageSlot,PackageImageValidation>>>>({});
 const imageBlocked=imageRows.some(row=>PACKAGE_IMAGE_SLOTS.some(slot=>packageImageSlotTarget(slot,Object.keys(row.prices))&&imageChecks[row.id]?.[slot]));
 const updateImage=(id:string,slot:PackageImageSlot,file?:File)=>{
  setDirty(true);
  setMedia(current=>{
   const row=current[id]??{project:'',images:{}};
   return {...current,[id]:{...row,images:{...row.images,[slot]:file},skus:{...row.skus,[slot]:undefined}}};
  });
 };
 const [bulkPending,setBulkPending]=useState(false);
 const isAlreadySaved=(id:string)=>['created','draft'].includes(journal?.results[id]?.kind??'');
 const needsImage=(row:BatchPackage)=>imageUploadsEnabled && !!packageImageMarkets(Object.keys(row.prices)).length && !isAlreadySaved(row.id);
 const missingImages=imageRows.filter(row=>needsImage(row)&&!media[row.id]?.images.package);
 const imageDestinationMissing=rows.some(row=>needsImage(row)&&!imageRows.includes(row));
 const bulkTargets=imageRows.map(row=>({id:row.id,name:row.name,
  skus:Object.values(row.skus).flatMap(sku=>listingValues(sku)),markets:Object.keys(row.prices)}));
 const applyBulkImages=(entries:BulkImageAssignment[])=>{
  const next={...media};
  const completed:string[]=[];
  const issues:string[]=[];
  for(const entry of entries) {
   const target=bulkTargets.find(target=>target.id===entry.targetId);
   if(!target||!packageImageSlotTarget(entry.slot,target.markets)||
      entry.listingSku&&!target.skus.some(sku=>imageListingKey(sku)===imageListingKey(entry.listingSku!))) {
    issues.push(entry.file.name+': The package or SKU changed. Select the package again.');
    continue;
   }
   const row=next[entry.targetId]??{project:'',images:{}};
   if(row.images[entry.slot]) {
    issues.push(entry.file.name+': This slot already has a selected image. Clear it on the package card first.');
    continue;
   }
   next[entry.targetId]={...row,images:{...row.images,[entry.slot]:entry.file},
    skus:{...row.skus,[entry.slot]:entry.listingSku}};
   completed.push(entry.key);
  }
  setMedia(next);
  setDirty(true);
  return {completed,issues};
 };
 const updateMedia=(id:string,patch:Partial<{project:string;images:PackageImageSelection}>)=>{
  setDirty(true);
  setMedia(current=>({...current,[id]:{...(current[id]??{project:'',images:{}}),...patch}}));
 };
 const saving=useRef(false),editorRef=useRef<HTMLDivElement>(null),submitRef=useRef<HTMLButtonElement>(null),journalKey=calculatorBatch ? `shopeehub:calculator-save:${calculatorBatch.owner}:${storeId}` : `shopeehub:batch-save:${storeId}`;
 useEffect(()=>{if(!journal)writeBatchSession(reviewKey,{shared,overrides});},[reviewKey,shared,overrides,journal]);
 const persist=async(value:BatchSaveJournal)=>{
  if(savedDraft.current && draftKey){
   const {grid}=savedDraft.current;
   savedDraft.current=await writeCreateDraft(draftKey,{grid,shared,overrides,media,calculator:calculatorBatch,journal:value},savedDraft.current.revision,!value.active);
  }else sessionStorage.setItem(journalKey,JSON.stringify(value));
  setJournal(value);
 };
 const saveDraft=async()=>{
  if(!draftKey||!gridDraft.current||journal||saving.current)return;
  saving.current=true;setBusy(true);setSavingDraft(true);setError('');
  try {
   savedDraft.current=await writeCreateDraft(draftKey,{
    grid:gridDraft.current,shared,overrides,calculator:calculatorBatch,
    media:Object.fromEntries(Object.entries(media).filter(([,choice])=>choice.project).map(([id,choice])=>[id,{project:choice.project,images:{}}])),
   },savedDraft.current?.revision);
   setDirty(false);onExit('Draft saved on this device. Select images when you resume.');
  } catch(err){
   setError(err instanceof Error?err.message:'Could not save on this device. Keep this page open and try again.');
  } finally{saving.current=false;setSavingDraft(false);setBusy(false);}
 };
 useEffect(()=>{if(initialDraft)return;try{const raw=sessionStorage.getItem(journalKey);if(raw){const saved=JSON.parse(raw) as BatchSaveJournal;if(saved.active&&saved.storeId===storeId&&Array.isArray(saved.rows)&&saved.requests&&saved.results){if(calculatorBatch && saved.rows.some(row=>!calculatorBatch.entries.some(entry=>entry.requestId===row.id)))setError('A previous Calculator batch has unfinished saves for this store. Resolve those results before starting a new batch.');
      setJournal(saved);setRows(saved.rows);setDirty(true);}}}catch{setError('Unable to restore the previous batch. Check existing packages before trying again.');}},[journalKey,storeId,calculatorBatch,initialDraft]);
 useEffect(()=>{const leave=(e:Event)=>{if(saving.current){e.preventDefault();setError('Please wait until the batch finishes saving.');return;}if(dirty&&!window.confirm('Leave this batch? Submitted results are retained for safe retry. Unsaved edits will be discarded.'))e.preventDefault();};const unload=(e:BeforeUnloadEvent)=>{if(dirty||saving.current){e.preventDefault();e.returnValue='';}};window.addEventListener('package-batch-leave',leave);window.addEventListener('beforeunload',unload);return()=>{window.removeEventListener('package-batch-leave',leave);window.removeEventListener('beforeunload',unload);};},[dirty]);
 useEffect(()=>{if(expanded)editorRef.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[expanded]);
 const listingIndex=useMemo(()=>indexListings(rows),[rows]);
 const rowIssues=(row:BatchPackage,includeDates=true)=>batchIssues(row,rows,includeDates,!!calculatorBatch,listingIndex);
 const openEditor=(id:string)=>{setFailure(null);setExpanded(id);setIndividualDates(false);setError('');};
 const create=async()=>{if(saving.current||bulkPending||imageBlocked)return;saving.current=true;setBusy(true);setError('');try{
  setShowGridErrors(true);
  if(!rows.length||!journal&&grid?.issues.length)throw Error('Complete the highlighted package details before creating.');
  const issue=rows.flatMap(row=>rowIssues(row).map(message=>`${row.name}: ${message}`))[0];
  if(issue)throw Error(issue);
  if(imageDestinationMissing)throw Error(`${storeName}: Ask your Dashboard administrator to set up a Dashboard Upload folder before creating packages.`);
  if(missingImages.length)throw Error('Add a package image for each package before creating.');
  const uploads=journal?.imageUploads??{};
  const pending={...uploads};
  for(const row of rows){
   if(pending[row.id]?.kinds.length||isAlreadySaved(row.id))continue;
   const choice=media[row.id];
   const kinds=PACKAGE_IMAGE_SLOTS.filter(slot=>choice?.images[slot]);
   if(!kinds.length)continue;
   if(kinds.some(slot=>!packageImageSlotTarget(slot,Object.keys(row.prices))))throw Error(`Review the image markets for ${row.name}.`);
   const listingKeys=Object.values(row.skus).flatMap(value=>listingValues(value)).map(imageListingKey);
   if(kinds.some(slot=>choice.skus?.[slot]&&!listingKeys.includes(imageListingKey(choice.skus[slot]!)))) {
    throw Error(`The Listing SKU changed for ${row.name}. Clear the image on its card and match it again.`);
   }
   if(!packageImageDestination(storeName,'MY',choice.project||undefined))throw Error('Choose a Media Resources project for each package with images.');
   pending[row.id]={project:choice.project,kinds};
  }
  const withImages=rows.filter(row=>pending[row.id]?.kinds.length);
  for(const row of withImages){
   if(pending[row.id].kinds.some(kind=>!media[row.id]?.images[kind]))throw Error(`Reselect the pending images for ${row.name} before retrying.`);
  }
  await checkPackageImageFolders(storeId,withImages.filter(row=>!isAlreadySaved(row.id)).flatMap(row=>
   pending[row.id].kinds.flatMap(slot=>{
    const target=packageImageSlotTarget(slot,Object.keys(row.prices));
    return target?[{market:target.market,project:pending[row.id].project}]:[];
   })));

  let initial:BatchSaveJournal;
  if(journal)initial={...journal,imageUploads:pending};
  else {
   const raw=grid!.rows;
   const linked=calculatorBatch?await linkCalculatorRows(calculatorBatch,raw):raw;
   const reviewed=(await reviewRows(linked)).map(applySchedule);
   for(const row of reviewed) {
    const issue=batchIssues(row,reviewed,true,!!calculatorBatch)[0];
    if(issue)throw Error(`${row.name}: ${issue}`);
   }
   initial={storeId,storeName,rows:reviewed,requests:Object.fromEntries(reviewed.map(row=>[row.id,crypto.randomUUID()])),results:{},active:true,imageUploads:pending};
   setRows(reviewed);
  }
  initial.rows.forEach(row=>batchCreatePayload(row,storeId,storeName,initial.requests[row.id],!!calculatorBatch));await persist(initial);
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
    const listingSku=media[row.id].skus?.[kind];
    if(listingSku)payload.set('listingSku',listingSku);
    payload.set(target.kind,file);
    const upload=await fetch('/api/packages/images',{method:'POST',body:payload,signal:AbortSignal.timeout(60000)}).catch(()=>null);
    if(!upload?.ok){
     const status=upload?.status;
     const hint=await packageImageError(upload,status===400?'The server rejected the image or its upload details.'
      :status===401?'Your Dashboard login expired.'
      :status===403?'The server denied the upload.'
      :status===404?'The saved package or version is unavailable for upload.'
      :status===413?'The image exceeds the server upload limit.'
      :status===422?'Media Resources is unavailable for the selected project.'
      :status===503?'The server could not confirm the Google Drive upload.'
      :'The upload request did not complete.');
     throw Error(`${row.name} was saved. ${kind} image: ${hint}${status ? ` (HTTP ${status})` : ''} Retry Image Upload to continue.`);
    }
    pending[row.id]={...pending[row.id],kinds:pending[row.id].kinds.filter(item=>item!==kind)};
    result.imageUploads={...pending};
    await persist(structuredClone(result));
   }
   updateMedia(row.id,{images:{}});
  }
  if(result.rows.every(row=>['created','draft'].includes(result.results[row.id]?.kind))){await persist({...result,active:false});setDirty(false);onExit(`${Object.values(result.results).filter(r=>r.kind==='created').length} Packages Created · ${Object.values(result.results).filter(r=>r.kind==='draft').length} Saved as Draft`);}
  else setFailure(result);
 }catch(err){setError(err instanceof Error?err.message:'Unable to save batch.');}finally{saving.current=false;setBusy(false);}};
 const patch=(id:string,update:Partial<BatchPackage>)=>{if(journal&&journal.results[id]?.kind!=='rejected')return;setDirty(true);setRows(current=>current.map(p=>p.id===id?{...p,...update}:p));};
 const exit=()=>{if(saving.current)return;if(journal){const unresolved=journal.rows.some(r=>journal.imageUploads?.[r.id]?.kinds.length||!journal.results[r.id]||!['created','draft'].includes(journal.results[r.id].kind));if(unresolved&&!window.confirm('Some packages or images are still pending. You can return to this batch to retry.'))return;onExit();return;}if(!dirty||window.confirm('Leave without saving your latest changes?'))onExit();};
 const correct=async(row:BatchPackage)=>{
  if(saving.current||!journal||journal.results[row.id]?.kind!=='rejected')return;
  const issue=rowIssues(row)[0];
  if(issue){setError(issue);return;}
  saving.current=true;setBusy(true);
  try{
   const [reviewed]=await reviewRows([{...row,pricingMode:row.exportSnapshot?.pricingMode??row.pricingMode}]);
   const corrected={...reviewed,pricingMode:row.pricingMode};
   const nextRows=rows.map(current=>current.id===row.id?corrected:current);
   const next={...journal,rows:nextRows,requests:{...journal.requests,[row.id]:crypto.randomUUID()},
    results:{...journal.results,[row.id]:{kind:'ready' as const,message:'Corrected · Ready to create'}}};
   await persist(next);setRows(nextRows);setError('');setExpanded(null);
  }catch(err){setError(err instanceof Error?err.message:'Unable to verify corrections.');}
  finally{saving.current=false;setBusy(false);}
 };
 const packageCount=rows.length+' Package'+(rows.length===1?'':'s');
 const pendingImages=rows.some(row=>journal?.imageUploads?.[row.id]?.kinds.length||Object.values(media[row.id]?.images??{}).some(Boolean));
 const onlyImageRetry=!!journal&&journal.rows.every(row=>['created','draft'].includes(journal.results[row.id]?.kind));
 const showIssue=(issues:string[],match:(issue:string)=>boolean)=>{const found=issues.filter(match);return found.length?<span className="batch-field-error">{found.join(' ')}</span>:null;};
 const reviewRows=async(parsed:BatchPackage[])=>{
  const response=await fetch('/api/package-batch-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId,rows:parsed})});
  const checked=await response.json();
  if(!response.ok||!Array.isArray(checked.rows))throw Error(checked.error||'Unable to verify these packages.');
  const rows=checked.rows as BatchPackage[];
  if(rows.length!==parsed.length||rows.some((row,index)=>row.id!==parsed[index].id))throw Error('The package list changed during verification. Try again.');
  return rows;
 };
 const setSchedule=(update:React.SetStateAction<Schedule>)=>{setShared(update);setDirty(true);setError('');};
 const manualSamePrice=(value:Schedule)=>!!value.dates.compact&&!calculatorBatch&&scheduleMode(value)==='uniform'&&
  (!value.source||value.source==='normal_1_15');
 const scheduleFields=(value:Schedule,onChange:(value:Schedule)=>void,heading?:ReactNode)=>{
  const compact=value.dates.compact;
  const mode=scheduleMode(value);
  const periodMode=isEarlyBird(value.dates)?'normal_campaign':'split_normal';
  const chooseSource=mode==='uniform'&&!manualSamePrice(value);
  const updateMode=(next:Schedule['mode'])=>onChange({...value,mode:next});
  const pricingOptions=<div className={compact?'selling-toolbar-pricing':'batch-fields'}>
   {compact?<PriceModeButtons mode={mode} periodMode={periodMode} onChange={updateMode}/>
   :<label>Package pricing
    <select aria-label="Package pricing" value={mode} onChange={event=>updateMode(event.currentTarget.value as Schedule['mode'])}>
     {PACKAGE_PRICING_MODES.map(option=><option key={option} value={option}>{pricingModeLabels[option]}</option>)}
    </select>
   </label>}
   {chooseSource&&<label>{compact&&calculatorBatch?<span>Calculator price</span>:!compact&&'Whole-month price from'}
    <select aria-label="Whole-month price from" value={value.source} onChange={event=>onChange({...value,source:event.currentTarget.value as Schedule['source']})}>
     <option value="">{calculatorBatch?'Choose which price to use':'Use price from…'}</option>{PRICE_SOURCE_PERIODS.map(period=><option key={period} value={period}>{pricingPeriodLabels[period]}</option>)}
    </select>
   </label>}
  </div>;
  const updateDates=(dates:BatchDates)=>onChange({...value,dates,mode:mode==='uniform'?'uniform':isEarlyBird(dates)?'normal_campaign':'split_normal'});
  return <fieldset className="batch-schedule" disabled={busy}>
   {compact?<PackageSellingSchedule value={value.dates} onChange={updateDates} today={today} showCampaign={mode!=='uniform'} heading={heading} pricing={pricingOptions}/>
    : <>{heading}{datesEditor(value.dates,updateDates,mode!=='uniform')}{pricingOptions}</>}
  </fieldset>;
 };
 const schedules=[shared,...Object.values(overrides)];
 const singlePriceGrid=schedules.every(manualSamePrice);
 const twoPricesGrid=scheduleMode(shared)==='normal_campaign'&&schedules.every(value=>
  scheduleMode(value)==='normal_campaign'||manualSamePrice(value));
 return <section className="batch-workspace"><header><div><p className="kicker">{staging?"STAGING · ":""}{storeName}</p><h2>{calculatorBatch?'Create Packages from Calculator':'Create Packages'}</h2></div><button className="batch-secondary" type="button" disabled={busy} onClick={exit}>Back to Packages</button></header>
 {!journal&&<>
  <section className="batch-create-section batch-schedule-section" aria-labelledby="batch-dates-title">
   {scheduleFields(shared,setSchedule,<h3 id="batch-dates-title">Selling Schedule</h3>)}
  </section>
  <section className="batch-create-section" aria-labelledby="batch-details-title">
   <h3 id="batch-details-title">Package details</h3>
   <PackageEntryGrid defaultMarket={defaultMarket} calculatorBatch={calculatorBatch} storeId={storeId} busy={busy}
    prepareRow={applySchedule} singlePrice={singlePriceGrid} twoPrices={twoPricesGrid}
    priceUse={id=>{
     const schedule=overrides[id]??shared;
     const {dates}=schedule;
     const mode=scheduleMode(schedule);
     if(manualSamePrice(schedule))return {campaign:false,late:false,normalLabel:'Selling Price'};
     if(mode==='normal_campaign')return {campaign:hasBatchCampaign(dates),late:false,normalLabel:'Normal Day Price'};
     if(!dates.compact||mode==='uniform')return {campaign:true,late:true};
     return {campaign:hasBatchCampaign(dates),late:true};
    }}
    onEdit={()=>{setDirty(true);setError('');}} onPreview={setGrid} showErrors={showGridErrors} submitRef={submitRef} initialDraft={initialDraft?.grid} draftRef={gridDraft}/>
  </section>
 </>}
 {rows.filter(p=>p.id===expanded&&journal?.results[p.id]?.kind==='rejected').map(p=>{const issues=rowIssues(p,false);return <div className="batch-panel batch-editor" key={p.id} ref={editorRef}><button type="button" className="batch-close" aria-label="Close Package Editor" onClick={()=>{setExpanded(null);setError('');}}>×</button><h3>Edit {p.name||'Package'}</h3><p className="batch-muted">Changes are kept in this batch as you edit.</p>{journal?.results[p.id]?.kind==='rejected'&&<p role="alert" className="batch-error">{journal.results[p.id].message} This package was not created.</p>}<label>Package Name<input aria-label="Package Name" aria-invalid={issues.some(i=>i.startsWith('Package Name'))} value={p.name} onChange={e=>patch(p.id,{name:e.target.value})}/>{showIssue(issues,i=>i.startsWith('Package Name'))}</label>
 <div className="batch-fields">
 {p.dates?.compact?<PriceModeButtons mode={p.pricingMode??'split_normal'} periodMode={isEarlyBird(p.dates)?'normal_campaign':'split_normal'}
  onChange={mode=>patch(p.id,mode==='uniform'
   ? calculatorBatch
    ? {...p,pricingMode:mode,threePeriodPrices:structuredClone(p.threePeriodPrices??p.prices),priceApplication:undefined}
    : applyBatchPricing(p,mode,'normal_1_15')
   : applyBatchPricing(p,mode))}/>
  : <label>Package Pricing<select aria-label="Package Pricing" value={p.pricingMode==='uniform'?'uniform':'split_normal'} onChange={e=>{if(e.target.value==='split_normal')patch(p.id,applyBatchPricing(p,'split_normal'));else patch(p.id,{pricingMode:'uniform',threePeriodPrices:structuredClone(p.threePeriodPrices??p.prices),priceApplication:undefined});}}>{PACKAGE_PRICING_MODES.map(mode=><option key={mode} value={mode}>{pricingModeLabels[mode]}</option>)}</select></label>}
 {p.pricingMode==='uniform'&&(!p.dates?.compact||calculatorBatch)&&<label>Whole-month Price From<select aria-label="Whole-month Price From" value={p.priceApplication?.sourcePeriod??''} onChange={e=>{try{patch(p.id,applyBatchPricing(p,'uniform',e.target.value as PriceSourcePeriod));setError('');}catch(err){setError((err as Error).message);}}}><option value="">Select a price</option>{PRICE_SOURCE_PERIODS.map(period=><option key={period} value={period}>{pricingPeriodLabels[period]}</option>)}</select></label>}
 </div>
 <div className="batch-fields">{Object.entries(p.prices).map(([m,v])=><fieldset key={m}><legend>{m} Prices</legend>{(['original','normal',...(p.pricingMode==='uniform'?[]:['campaign' as const]),...(p.pricingMode==='split_normal'?['normalLate' as const]:[])] as const).map(k=><label key={k}>{k==='campaign'?p.dates?.compact?'Campaign Day Price':'Campaign Price (Blank = Normal)':k==='normal'?(p.pricingMode==='split_normal'?'Disc Price · 1st–15th':p.pricingMode==='uniform'?'Selling Price':'Normal Price'):k==='normalLate'?'Normal 16th–End Price':'Original Price'}<input aria-label={`${m} ${k} Price`} aria-invalid={issues.some(i=>i.startsWith(m))} type="number" min="0.01" step="0.01" value={v[k]} onChange={e=>patch(p.id,{prices:{...p.prices,[m]:{...v,[k]:e.target.value,...(p.pricingMode==='uniform'&&k==='normal'?{campaign:e.target.value,normalLate:e.target.value}:{})}}})}/></label>)}{showIssue(issues,i=>i.startsWith(m))}</fieldset>)}</div>
 <div className="batch-fields">{listingPlatforms.map(k=><div key={k} className="review-listing-field"><span>{k} SKU</span>
 <PlatformListingInputs platform={k} value={p.skus[k]} label={`${k} SKU`} invalid={issues.some(i=>i.startsWith('Platform SKU'))||journal?.results[p.id]?.kind==='rejected'}
   conflict={sku=>listingConflict(listingIndex,p.id,k,sku)} onChange={value=>patch(p.id,{skus:{...p.skus,[k]:value}})}/>
 {showIssue(issues,i=>i.startsWith('Platform SKU'))}{journal?.results[p.id]?.kind==='rejected'&&p.skus[k]&&<span className="batch-field-error">Check this SKU against the conflict shown above.</span>}</div>)}</div>
 <h4>Inventory Items</h4><div className="component-editor">{p.items.map((item,i)=><InventorySkuPicker key={item.uiKey??i} storeId={storeId} index={i} value={{inventorySku:item.sku,name:item.name??'',quantity:item.quantity===""?0:Number(item.quantity),kind:'product'}} duplicateMessage={duplicateInventory(p.items).find(d=>d.index===i)?.message} onChange={value=>patch(p.id,{items:p.items.map((v,j)=>j===i?{...v,sku:value.inventorySku,name:value.name,quantity:String(value.quantity)}:v)})} onRemove={()=>patch(p.id,{items:p.items.filter((_,j)=>j!==i)})}/>)}</div>{showIssue(issues,i=>i.startsWith('Inventory'))}{p.items.length<MAX_INVENTORY_ITEMS&&<button type="button" onClick={()=>patch(p.id,{items:[...p.items,{sku:'',name:'',quantity:'1',uiKey:crypto.randomUUID()}]})}>+ Add Inventory Item</button>}
 {p.exportSnapshot&&<div className="batch-panel"><b>Calculator Settings Linked</b><p>Original MY prices: Normal {p.exportSnapshot.normal.toFixed(2)} · Campaign {p.exportSnapshot.campaign.toFixed(2)}</p>{!calculatorBatch&&adjustedPrices(p.prices,p.exportSnapshot,p.priceApplication)&&<label>Price Change Reason<input aria-label="Price Change Reason" value={p.priceAdjustmentReason??''} onChange={e=>patch(p.id,{priceAdjustmentReason:e.target.value})} placeholder="Why are you changing the Calculator price?"/>{showIssue(issues,i=>i.startsWith('Price Adjustment'))}</label>}</div>}

 {p.dates&&<><DatesSummary row={p}/><button type="button" className="batch-secondary" onClick={()=>setIndividualDates(v=>!v)}>Edit Dates</button>{individualDates&&<>{datesEditor(p.dates,dates=>patch(p.id,{dates}),!sameBatchPrice(p))}{dateIssues(p.dates,sameBatchPrice(p)).map(issue=><p key={issue} className="batch-error">{issue}</p>)}</>}</>}
 <div className="batch-action-row"><button className="batch-primary" type="button" disabled={busy} onClick={()=>void correct(p)}>Save corrections</button></div></div>;})}
 {(journal||!!rows.length)&&<section className="batch-create-section" aria-labelledby="batch-images-title">
 <h3 id="batch-images-title">{journal?'Saved packages and pending uploads':'Package images'}</h3>
  {!!imageRows.length&&!journal&&<p className="batch-muted">Package images are required. Main images are optional.</p>}
 {!journal&&imageRows.length>0&&<PackageBulkImages targets={bulkTargets} disabled={busy} allowLegacyName
  onPendingChange={setBulkPending} onConfirm={applyBulkImages}/>}
 <div className="batch-preview-grid">

 {rows.map(p=>{
  const result=journal?.results[p.id];
  const override=overrides[p.id];
  const hasImageFields=imageRows.includes(p)&&(needsImage(p)||!journal||!!journal.imageUploads?.[p.id]?.kinds.length);
  return <article className={`batch-panel batch-preview-card${result?.kind==='rejected'?' batch-rejected':''}`} key={p.id}>
  <div className="batch-card-heading"><h3>{p.name||'Unnamed package'}</h3>
   {result?.kind==='rejected'&&<button type="button" className="batch-secondary" disabled={busy} onClick={()=>openEditor(p.id)}>Fix package</button>}
  </div>
  {result&&<p role="status" className={['failed','rejected'].includes(result.kind)?'batch-error':''}>{result.message}</p>}
  {Object.entries(p.skus).flatMap(([platform,value])=>listingValues(value).map(sku=><small key={platform+sku}>{platform} · {sku}</small>))}
  {!journal&&<details className="batch-row-date">
   <summary>{override?'Custom dates':'Different dates for this package'}</summary>
   {override?<>{scheduleFields(override,value=>{setOverrides(current=>({...current,[p.id]:value}));setDirty(true);setError('');})}
    <button type="button" className="batch-text-button" disabled={busy} onClick={()=>{setOverrides(current=>Object.fromEntries(Object.entries(current).filter(([id])=>id!==p.id)));setDirty(true);setError('');}}>Use shared dates</button>
   </>:<button type="button" className="batch-text-button" disabled={busy} onClick={()=>{setOverrides(current=>({...current,[p.id]:structuredClone(shared)}));setDirty(true);}}>Set different dates</button>}
  </details>}
  {hasImageFields&&<details className="batch-row-images" open={!!journal||mizino||undefined}>
  <summary>{media[p.id]?.images.package?'Package image ready':needsImage(p)?'Add package image':'Images'}</summary>
  {journal?.imageUploads?.[p.id]?.kinds.length ? <p role="status">Pending images: {journal.imageUploads[p.id].kinds.join(', ')}. Reselect the same files if needed.</p> : null}
  <PackageImageFields images={media[p.id]?.images??{}} project={journal?.imageUploads?.[p.id]?.project??media[p.id]?.project??''}
   markets={packageImageMarkets(Object.keys(p.prices))} pending={journal?.imageUploads?.[p.id]?.kinds}
   packageRequired={needsImage(p)} mizino={mizino} disabled={busy} projectLocked={!!journal?.imageUploads?.[p.id]}
   onValidationChange={(slot,state)=>setImageChecks(current=>({...current,[p.id]:{...current[p.id],[slot]:state}}))}
   onProjectChange={project=>updateMedia(p.id,{project})}
   onChange={(slot,file)=>updateImage(p.id,slot,file)}/>
  </details>}
 </article>;})}</div></section>}
 {imageDestinationMissing&&<p role="alert" className="package-image-error">
  Ask your Dashboard administrator to set up a Dashboard Upload folder for {storeName}.
 </p>}
 {missingImages.length>0&&<p role="status" className="batch-muted">
  Package image needed for {missingImages.length} {missingImages.length===1?'package':'packages'}.
 </p>}
 {error&&<p role="alert" className="package-image-error">{error}</p>}
 <div className="batch-save-actions batch-action-row">
 {!journal&&draftKey&&<button type="button" className="batch-secondary"
  disabled={busy||!dirty} onClick={()=>void saveDraft()}>{savingDraft?'Saving draft…':'Save as Draft'}</button>}
 <button ref={submitRef} className="batch-primary" type="button"
  disabled={busy||bulkPending||imageBlocked||imageDestinationMissing||!!missingImages.length||!rows.length||!pendingImages&&!!journal&&journal.rows.some(r=>journal.results[r.id]?.kind==='rejected')&&journal.rows.every(r=>journal.results[r.id]&&!['failed','ready'].includes(journal.results[r.id].kind))}
  onClick={create}>{busy&&!savingDraft?'Saving packages…':onlyImageRetry?(pendingImages?'Retry image upload':'Finish saving'):journal?'Retry pending packages':`Create ${packageCount}`}</button>
 {journal&&<p role="status">{Object.values(journal.results).filter(r=>r.kind==='created').length} Created · {Object.values(journal.results).filter(r=>r.kind==='draft').length} Saved as Draft · {Object.values(journal.results).filter(r=>r.kind==='failed').length} Unconfirmed · {Object.values(journal.results).filter(r=>r.kind==='rejected').length} Need Correction</p>}</div>
 {failure&&<FailureDialog journal={failure} onClose={()=>setFailure(null)} onFix={openEditor}/>}
 </section>;
}
