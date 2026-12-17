"use client";

import {useEffect,useRef,useState} from "react";
import {trademarkExpiry} from "./fake-seller-history";
import {marketDate} from "./markets";

type Trademark = {key:string;number:string;mark:string;expiresOn:string|null;storeIds:string[]};
type Store = {id:string;name:string};
type Registry = {trademarks:Trademark[];stores:Store[]};

const expiryDate = new Intl.DateTimeFormat("en-MY",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"});

export function FakeSellerTrademarkSettings({allStores,onClose,onSaved}: {allStores:boolean;onClose:()=>void;onSaved:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [registry,setRegistry]=useState<Registry>();
  const [key,setKey]=useState("");
  const [storeQuery,setStoreQuery]=useState("");
  const [selected,setSelected]=useState(new Set<string>());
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
    if(!entry||!selected.size||saving)return;
    const storeIds=[...selected];
    setSaving(true);setError("");setNotice("");
    try {
      const response=await fetch("/api/fake-seller-trademarks",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({registrationKey:entry.key,storeIds}),
      });
      const outcome=await response.json();
      if(!response.ok)throw Error(outcome.error??"Trademark assignment could not be saved.");
      const refresh=await fetch("/api/fake-seller-trademarks",{cache:"no-store"});
      if(!refresh.ok)throw Error("Assignment saved. Reopen Settings to refresh the list.");
      setRegistry(await refresh.json());
      setSelected(new Set());setNotice("Trademark assignment saved.");onSaved();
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
            setKey(event.target.value);setSelected(new Set());setError("");setNotice("");setStoreQuery("");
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
            return <label key={store.id}><input type="checkbox" disabled={assigned} checked={assigned||selected.has(store.id)}
              onChange={event=>{
                const checked=event.target.checked;
                setSelected(current=>{
                  const next=new Set(current);
                  if(checked)next.add(store.id);else next.delete(store.id);
                  return next;
                });
              }}/><span>{store.name}</span>{assigned&&<small>Mapped</small>}</label>;
          })}</div>
          <button type="button" disabled={!selected.size} onClick={()=>void save()}>{saving?"Saving…":"Save Store Mapping"}</button>
        </fieldset>}
      </>}
    </div>
  </dialog>;
}
