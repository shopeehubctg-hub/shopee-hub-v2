"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { PackageItem } from "./package-control";
import { marketFromPlatform } from "./markets";
import { marketToday } from "./package-lifecycle";
import { finalRestoreNormalPeriods } from "./package-restore";
import { recurringEventLabels } from "./recurring-campaign";

export type RestoredDateInput = { id: string; effectiveFrom: string; effectiveTo: string | null };
type DateGroup = Omit<RestoredDateInput,"id"> & {
  ids: string[];
  label: string;
  markets: string[];
  normal: boolean;
  canOpen: boolean;
  originalFrom: string;
};

function dateGroups(item: PackageItem) {
  const groups = new Map<string,DateGroup>();
  const periods = [...(item.restoreDateSchedules ?? item.priceSchedules ?? [])].sort((a,b) =>
    Number(a.priceType==="campaign")-Number(b.priceType==="campaign") || a.effectiveFrom.localeCompare(b.effectiveFrom));
  const finalNormalIds = finalRestoreNormalPeriods(periods);
  for (const period of periods) {
    if (!period.id) return [];
    const canOpen = period.effectiveTo !== null && finalNormalIds.has(period.id);
    const normal = period.priceType === "non_campaign";
    const key = JSON.stringify([period.priceType,period.effectiveFrom,period.effectiveTo,canOpen]);
    const group = groups.get(key) ?? {
      ids:[], markets:[], effectiveFrom:period.effectiveFrom,effectiveTo:period.effectiveTo,
      label:normal?"Normal":item.recurringCampaign?"Recurring Campaign":"Campaign",
      originalFrom:period.effectiveFrom, normal, canOpen,
    };
    group.ids.push(period.id);
    if (!group.markets.includes(period.market)) group.markets.push(period.market);
    groups.set(key,group);
  }
  return [...groups.values()];
}

export function PackageRestoreDialog({item,action,busy,onClose,onSave}:{
  item: PackageItem;
  action: "restore" | "restore-dates";
  busy: boolean;
  onClose: () => void;
  onSave: (dates: RestoredDateInput[],setLongTerm:boolean) => Promise<string | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [groups,setGroups] = useState(() => action==="restore-dates"?dateGroups(item):[]);
  const [setLongTerm,changeLongTerm] = useState(false);
  const [error,setError] = useState<string | null>(null);
  const editing = action === "restore-dates";
  const today = marketToday(marketFromPlatform(item.storePlatform));
  const eventNames = item.recurringCampaign?.events.map(event => recurringEventLabels[event.id]);
  useEffect(() => {
    const element=ref.current;
    if (!element) return;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open","");
    return () => element.close?.();
  },[]);
  function changeDate(index:number, key:"effectiveFrom"|"effectiveTo", value:string) {
    setGroups(current=>current.map((group,i)=>i===index?{...group,[key]:value}:group));
  }
  return <dialog ref={ref} className="package-restore-dialog" aria-labelledby={title} onCancel={event=>{
    event.preventDefault();
    if(!busy)onClose();
  }}>
    <form className="package-form" onSubmit={async event=>{
      event.preventDefault();
      setError(null);
      const dates = groups.flatMap(({ids,effectiveFrom,effectiveTo,canOpen}) =>
        ids.map(id=>({id,effectiveFrom,effectiveTo:setLongTerm&&canOpen?null:effectiveTo})));
      const message = await onSave(dates,setLongTerm);
      if (message) setError(message);
    }}>
      <div className="package-form-head">
        <div><h3 id={title}>{editing?"Edit Dates":"Restore package?"}</h3><span>{item.name}</span></div>
        <button type="button" onClick={onClose} aria-label="Close" disabled={busy}>×</button>
      </div>
      <p>{editing?"The original Normal start date, prices and SKUs are fixed. Review the selling dates before publishing.":"Move this package to Draft with its saved prices and SKUs. Set new selling dates before publishing."}</p>
      {editing && groups.some(group => group.canOpen) && <label className="restore-long-term-option">
        <input type="checkbox" checked={setLongTerm} disabled={busy} onChange={event=>changeLongTerm(event.target.checked)}/>
        Set as Long-term Package
      </label>}
      {editing && groups.map((group,index)=>
        <fieldset className="package-restore-period" key={group.ids[0]} disabled={busy}>
          <legend>{group.label} · {group.markets.join(" / ")}</legend>
          <div className="date-fields">
            <label>Start date<input required type="date" readOnly={group.normal}
              min={!group.normal && group.effectiveFrom!==group.originalFrom ? today : undefined}
              value={group.effectiveFrom} onChange={event=>changeDate(index,"effectiveFrom",event.target.value)}/></label>
            {group.effectiveTo===null || setLongTerm&&group.canOpen ?<span>Until ended</span>:
              <label>End date<input required type="date" min={group.effectiveFrom||today} value={group.effectiveTo} onChange={event=>changeDate(index,"effectiveTo",event.target.value)}/></label>}
          </div>
          {group.label==="Recurring Campaign"&&!!eventNames?.length&&<small>{eventNames.join(" · ")}</small>}
        </fieldset>)}
      {editing&&!groups.length&&<p role="alert">Saved dates could not be loaded. Reload the package list.</p>}
      {error&&<div className="package-message error" role="alert">{error}</div>}
      <div className="form-actions">
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" disabled={busy||editing&&!groups.length}>{busy?"Saving…":editing?"Save Dates":"Restore as Draft"}</button>
      </div>
    </form>
  </dialog>;
}
