"use client";

import {useEffect,useRef,useState} from "react";
import {trademarkExpiry} from "./fake-seller-history";
import {marketDate} from "./markets";

type Trademark = {key:string;number:string;mark:string;expiresOn:string|null;storeIds:string[];revision:string};
type Store = {id:string;name:string};
type Registry = {trademarks:Trademark[];stores:Store[]};

const expiryDate = new Intl.DateTimeFormat("en-MY",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"});

export function FakeSellerTrademarkSettings({allStores,onClose,onSaved}: {allStores:boolean;onClose:()=>void;onSaved:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [registry,setRegistry]=useState<Registry>();
  const [key,setKey]=useState("");
  const [storeQuery,setStoreQuery]=useState("");
  const [changes,setChanges]=useState(new Map<string,boolean>());
  const saveRequest=useRef<{payload:string;id:string}>(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  useEffect(()=>{
    const abort = new AbortController();
    dialog.current?.showModal();
    void fetch("/api/fake-seller-trademarks",{cache:"no-store",signal:abort.signal})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok) throw Error(typeof data.error==="string"?data.error:"Trademark settings could not load.");
        if(!abort.signal.aborted) {
          setRegistry(data);setKey(data.trademarks[0]?.key??"");
        }
      }).catch(error=>{
        if(!abort.signal.aborted)setError(error instanceof Error?error.message:"Trademark settings could not load.");
      });
    return ()=>abort.abort();
  },[]);

  const entry=registry?.trademarks.find(trademark=>trademark.key===key);
  const mapped=registry?.stores.filter(store=>entry?.storeIds.includes(store.id))??[];
  const shops=registry?.stores.filter(store=>store.name.toLowerCase().includes(storeQuery.trim().toLowerCase()))??[];
  const expiry=entry?.expiresOn?trademarkExpiry(entry.expiresOn,marketDate("MY")):null;

  async function save() {
    if(!allStores||!entry||!changes.size||saving)return;
    const payload={registrationKey:entry.key,expectedRevision:entry.revision,
      changes:[...changes].map(([storeId,active])=>({storeId,active})).sort((a,b)=>a.storeId.localeCompare(b.storeId))};
    const serialized=JSON.stringify(payload);
    if(saveRequest.current?.payload!==serialized) saveRequest.current={payload:serialized,id:crypto.randomUUID()};
    setSaving(true);setError("");setNotice("");
    try {
      const response=await fetch("/api/fake-seller-trademarks",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...payload,requestId:saveRequest.current.id}),
      });
      const outcome=await response.json();
      if(!response.ok)throw Error(outcome.error??"Trademark assignment could not be saved.");
      const refresh=await fetch("/api/fake-seller-trademarks",{cache:"no-store"});
      if(!refresh.ok)throw Error("Assignment saved. Reopen Settings to refresh the list.");
      setRegistry(await refresh.json());
      setChanges(new Map());setNotice("Store mappings saved.");onSaved();
    } catch(error) {
      setError(error instanceof Error?error.message:"Trademark assignment could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="trademark-settings" aria-labelledby="trademark-settings-title"
    onClose={onClose} onCancel={event=>{if(saving)event.preventDefault();}}>
    <header className="trademark-settings-header">
      <h2 id="trademark-settings-title">Trademark Settings</h2>
      <button type="button" disabled={saving} onClick={()=>dialog.current?.close()} aria-label="Close Trademark Settings">×</button>
    </header>
    <div className="trademark-settings-body" aria-busy={!registry&&!error}>
      {error&&<p className="trademark-settings-error" role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      {!registry&&!error&&<p role="status">Loading Trademark Details…</p>}
      {registry&&!entry&&<p>No Trademark Registrations Available.</p>}
      {entry&&<>
        <label className="trademark-field">Trademark
          <select value={key} disabled={saving} onChange={event=>{
            setKey(event.target.value);setChanges(new Map());setError("");setNotice("");setStoreQuery("");
          }}>
            {registry?.trademarks.map(trademark=><option key={trademark.key} value={trademark.key}>{trademark.mark} · {trademark.number}</option>)}
          </select>
        </label>
        <dl className="trademark-details">
          <div><dt>Registration No.</dt><dd>{entry.number}</dd></div>
          <div><dt>Jurisdiction</dt><dd>Malaysia</dd></div>
          <div><dt>Expiry Date</dt><dd>{entry.expiresOn?expiryDate.format(new Date(entry.expiresOn+"T00:00:00Z")):"—"}</dd></div>
          {expiry&&expiry.status!=="scheduled"&&<div><dt>Expiry Status</dt><dd>{expiry.status==="expired"?"Expired":expiry.status==="today"?"Expires Today":`Expires in ${expiry.days} Days`}</dd></div>}
        </dl>
        <section aria-labelledby="trademark-mapped-title">
          <h3 id="trademark-mapped-title">Mapped Stores</h3>
          {mapped.length?<ul className="trademark-mapped-list">{mapped.map(store=><li key={store.id}>{store.name}</li>)}</ul>:<p>No Stores Mapped.</p>}
        </section>
        {allStores&&<fieldset className="trademark-store-picker" disabled={saving}>
          <legend>Map to Stores</legend>
          <input type="search" value={storeQuery} onChange={event=>setStoreQuery(event.target.value)} aria-label="Search Stores" placeholder="Search Stores"/>
          {!shops.length&&<p>No Matching Stores.</p>}
          <div className="trademark-store-options">{shops.map(store=>{
            const assigned=entry.storeIds.includes(store.id);
            const pending=changes.get(store.id);
            return <label key={store.id}><input type="checkbox" checked={pending??assigned}
              onChange={event=>{
                const checked=event.target.checked;
                setChanges(current=>{
                  const next=new Map(current);
                  if(checked===assigned)next.delete(store.id);else next.set(store.id,checked);
                  return next;
                });setNotice("");
              }}/><span>{store.name}</span>{pending===false?<small>Will Unmap</small>:assigned&&<small>Mapped</small>}</label>;
          })}</div>
          {[...changes.values()].includes(false)&&<p className="trademark-mapping-note">Unmapping a store removes access to reports shared through this mapping.</p>}
        </fieldset>}
      </>}
    </div>
    {allStores&&entry&&<footer className="trademark-settings-footer">
      <button type="button" disabled={saving||!changes.size} onClick={()=>void save()}>{saving?"Saving…":"Save Store Mapping"}</button>
    </footer>}
  </dialog>;
}
