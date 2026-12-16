import {useId,useRef,useState} from 'react';
import {validDate,validMonth,type BatchDates} from './package-batch-model';

export type SellingScheduleType = BatchDates['normal']['mode'];
const scheduleTypes = {months:'Monthly', long:'Long-term', custom:'Early Bird'} as const;
export const sellingCampaignLabels = {dday:'D-Day', mid_month:'Mid Month', payday:'Pay Day'} as const;
const monthFormat = new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const shortMonth = new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'});
const utcDate = (date:string) => new Date(date+'T00:00:00Z');
export const sellingMonthLabel = (month:string) => monthFormat.format(utcDate(month+'-01'));

const dateFormat = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortDate = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});

export function sellingDateRangeLabel(from:string,to:string) {
 if(!validDate(from)||!validDate(to))return "";
 const end=dateFormat.format(utcDate(to));
 const startFormat=from.slice(0,4)===to.slice(0,4)?shortDate:dateFormat;
 return from===to?end:`${startFormat.format(utcDate(from))} – ${end}`;
}

export function SellingScheduleTypeButtons({value,onChange,monthlyDisabled=false}:{
 value:SellingScheduleType;onChange:(value:SellingScheduleType)=>void;monthlyDisabled?:boolean;
}) {
 return <div className="selling-mode" role="group" aria-label="Selling schedule type">
  {(Object.keys(scheduleTypes) as SellingScheduleType[]).map(mode=>
   <button key={mode} type="button" aria-pressed={value===mode} disabled={mode==='months'&&monthlyDisabled}
    onClick={()=>{if(value!==mode)onChange(mode);}}>{scheduleTypes[mode]}</button>)}
 </div>;
}

export function SellingSchedulePriceButtons({samePrice,onChange,disabled=false}:{
 samePrice:boolean;onChange:(value:boolean)=>void;disabled?:boolean;
}) {
 return <div className="selling-mode selling-price-mode" role="group" aria-label="Package pricing">
  <button type="button" aria-pressed={samePrice} disabled={disabled} onClick={()=>{if(!samePrice)onChange(true);}}>Same Price Every Day</button>
  <button type="button" aria-pressed={!samePrice} disabled={disabled} onClick={()=>{if(samePrice)onChange(false);}}>Normal Day Price &amp; Campaign Day Price</button>
 </div>;
}

export function SellingScheduleMonthPicker({selectedMonths,today,minMonth='',lockedMonths=[],onToggle}:{
 selectedMonths:string[];today:string;minMonth?:string;lockedMonths?:readonly string[];onToggle:(month:string)=>void;
}) {
 const currentYear=Number(today.slice(0,4));
 const months=[...new Set(selectedMonths.filter(validMonth))].sort();
 const firstYear=Number(months[0]?.slice(0,4)??currentYear);
 const earliestYear=minMonth?Math.min(Number(minMonth.slice(0,4)),firstYear):1;
 const [year,setYear]=useState(firstYear);
 const calendarTitle=useId();
 const monthPicker=useRef<HTMLDetailsElement>(null);
 const closeCalendar=()=>{
  if(!monthPicker.current)return;
  monthPicker.current.open=false;
  monthPicker.current.querySelector('summary')?.focus();
 };
 return <details ref={monthPicker} className="selling-month-picker" onKeyDown={event=>{
     if(event.key==='Escape'&&monthPicker.current?.open){event.preventDefault();closeCalendar();}
    }}>
     <summary aria-label={months.length?`Choose selling months, ${months.length} selected`:'Select selling months'}>
      <span>{months.length===1?sellingMonthLabel(months[0]):months.length?`${months.length} months`:'Select months'}</span>
      <span aria-hidden="true" className="selling-picker-chevron">▾</span>
     </summary>
     <div className="selling-month-calendar" role="group" aria-labelledby={calendarTitle}>
      <div className="selling-calendar-header">
       <strong id={calendarTitle}>Selling months</strong>
       <div className="selling-calendar-year">
        <button type="button" aria-label="Previous year" disabled={year<=earliestYear} onClick={()=>setYear(year-1)}>‹</button>
        <b aria-live="polite">{year}</b>
        <button type="button" aria-label="Next year" disabled={year>=9999} onClick={()=>setYear(year+1)}>›</button>
       </div>
      </div>
      <div className="selling-calendar-months">{Array.from({length:12},(_,index)=>{
       const month=`${String(year).padStart(4,'0')}-${String(index+1).padStart(2,'0')}`;
       const selected=months.includes(month);
       return <button key={month} type="button" aria-label={sellingMonthLabel(month)} aria-pressed={selected}
        disabled={selected?lockedMonths.includes(month):month<minMonth} onClick={()=>onToggle(month)}>{shortMonth.format(utcDate(month+'-01'))}</button>;
      })}</div>
      <div className="selling-calendar-footer">
       <small aria-live="polite">{months.length?`${months.length} selected`:'Select one or more months'}</small>
       <button type="button" className="batch-text-button" onClick={closeCalendar}>Done</button>
      </div>
     </div>
    </details>;
}
