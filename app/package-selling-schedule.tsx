import {useId,useRef,useState} from 'react';
import {batchCampaignWindow,batchMonthRange,blankDates,monthRange,validDate,validMonth,type BatchDates} from './package-batch-model';
import {recurringEventIds,type RecurringEventId} from './recurring-campaign';

const types = {months:'Monthly', long:'Long-term', custom:'Early Bird'} as const;
const campaigns = {dday:'D-Day', mid_month:'Mid Month', payday:'Pay Day'} as const;
const monthFormat = new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const shortMonth = new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'});
const dateFormat = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortDate = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const utcDate = (date:string) => new Date(date+'T00:00:00Z');
const monthLabel = (month:string) => monthFormat.format(utcDate(month+'-01'));
const formatDate = (date:string) => dateFormat.format(utcDate(date));
const monthKey = (year:number,index:number) => new Date(Date.UTC(year,index,1)).toISOString().slice(0,7);

function dateRange(from:string,to:string) {
 return from===to?formatDate(from):`${shortDate.format(utcDate(from))} – ${formatDate(to)}`;
}

function CampaignChoices({month,start,selected,onToggle,ongoing=false,dates}:{
 month:string;start:string;selected:RecurringEventId[];onToggle:(event:RecurringEventId)=>void;ongoing?:boolean;dates?:BatchDates;
}) {
 const dateId=useId();
 return <div className="selling-event-list">{recurringEventIds.map(id=>{
  let window=month?batchCampaignWindow(month,id,start,dates):null;
  if(ongoing&&window&&!window.available){
   const [year,index]=month.split('-').map(Number);
   window=batchCampaignWindow(monthKey(year,index),id);
  }
  const available=window?.available!==false;
  const days=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  const dayLabel=(from:string,to:string)=>{
   const count=days(from,to);
   return `${count} ${count===1?'day':'days'}`;
  };
  return <label key={id}>
   <input type="checkbox" aria-label={campaigns[id]} aria-describedby={window?dateId+id:undefined} disabled={!available}
    checked={available&&selected.includes(id)} onChange={()=>onToggle(id)}/>
   <span>{campaigns[id]}</span>
   {window&&<small id={dateId+id}>
    {dateRange(window.from,window.to)} · {dayLabel(window.from,window.to)}{!available&&' · Before selling starts'}
    {window.from!==window.fullStart&&<span className="selling-event-full">Full event: {dateRange(window.fullStart,window.to)} · {dayLabel(window.fullStart,window.to)}</span>}
   </small>}
  </label>;
 })}</div>;
}

export function PackageSellingSchedule({value,onChange,today,showCampaign=true}:{
 value:BatchDates; onChange:(value:BatchDates)=>void; today:string; showCampaign?:boolean;
}) {
 const {normal,campaign} = value;
 const currentMonth=today.slice(0,7);
 const currentYear=Number(currentMonth.slice(0,4));
 const months=[...new Set(normal.months.filter(validMonth))].sort();
 const [year,setYear]=useState(()=>months.length?Number(months[0].slice(0,4)):currentYear);
 const calendarTitle=useId();
 const monthPicker=useRef<HTMLDetailsElement>(null);
 const closeCalendar=()=>{
  if(!monthPicker.current)return;
  monthPicker.current.open=false;
  monthPicker.current.querySelector('summary')?.focus();
 };
 const uncheckedMonths=useRef<Record<string,RecurringEventId[]>>({});
 const toggleEvent=(events:RecurringEventId[],id:RecurringEventId)=>
  events.includes(id)?events.filter(event=>event!==id):[...events,id];
 const monthEvents=(month:string)=>
  campaign.months[month]??uncheckedMonths.current[month]??(months.includes(month)?campaign.events:recurringEventIds);
 const changeType=(mode:BatchDates['normal']['mode'])=>{
  const next=blankDates(true);
  uncheckedMonths.current={};
  onChange({...next,normal:{...next.normal,mode},campaign:mode==='long'?{...next.campaign,mode:'long'}:next.campaign});
 };
 const changeDate=(next:BatchDates['normal'])=>{
  onChange({...value,normal:next,campaign:{...campaign,start:next.mode==='long'?next.start:''}});
 };
 const toggleMonth=(month:string)=>{
  const removing=months.includes(month);
  if(removing)uncheckedMonths.current[month]=monthEvents(month);
  const nextMonths=removing?months.filter(candidate=>candidate!==month):[...months,month].sort();
  const first=nextMonths[0];
  const start=!first?'':normal.start.slice(0,7)===first?normal.start:first===currentMonth?today:monthRange(first).from;
  const next={...value,normal:{...normal,months:nextMonths,start}};
  const mapped=Object.fromEntries(nextMonths.map(key=>[key,monthEvents(key).filter(id=>batchCampaignWindow(key,id,batchMonthRange(next,key).from,next).available)]));
  onChange({...next,campaign:{...campaign,months:mapped}});
 };
 const activeMonthly=months.some(month=>monthEvents(month).some(id=>batchCampaignWindow(month,id,batchMonthRange(value,month).from,value).available));
 const validStart=validDate(normal.start);
 return <div className="package-selling-schedule">
  <div className="batch-mode" role="group" aria-label="Selling schedule type">
   {(Object.keys(types) as (keyof typeof types)[]).map(mode=>
    <button key={mode} type="button" aria-pressed={normal.mode===mode} onClick={()=>{if(normal.mode!==mode)changeType(mode);}}>{types[mode]}</button>)}
  </div>
  {normal.mode==='months'?<>
   <details ref={monthPicker} className="selling-month-picker" onKeyDown={event=>{
    if(event.key==='Escape'&&monthPicker.current?.open){event.preventDefault();closeCalendar();}
   }}>
    <summary>
     <span>Selling months</span>
     <strong>{months.length===1?monthLabel(months[0]):months.length?`${months.length} selected`:'Select months'}</strong>
     <span aria-hidden="true" className="selling-picker-chevron">▾</span>
    </summary>
    <div className="selling-month-calendar" role="group" aria-labelledby={calendarTitle}>
    <div className="selling-calendar-header">
     <strong id={calendarTitle}>Selling months</strong>
     <div className="selling-calendar-year">
      <button type="button" aria-label="Previous year" disabled={year<=Math.min(currentYear,Number(months[0]?.slice(0,4)??currentYear))} onClick={()=>setYear(year-1)}>‹</button>
      <b aria-live="polite">{year}</b>
      <button type="button" aria-label="Next year" onClick={()=>setYear(year+1)}>›</button>
     </div>
    </div>
    <div className="selling-calendar-months">{Array.from({length:12},(_,index)=>{
     const month=monthKey(year,index);
     const selected=months.includes(month);
     return <button key={month} type="button" aria-label={monthLabel(month)} aria-pressed={selected}
      disabled={!selected&&month<currentMonth} onClick={()=>toggleMonth(month)}>{shortMonth.format(utcDate(month+'-01'))}</button>;
    })}</div>
    <div className="selling-calendar-footer">
     <small aria-live="polite">{months.length?`${months.length} selected`:'Select one or more months'}</small>
     <button type="button" className="batch-text-button" onClick={closeCalendar}>Done</button>
    </div>
    </div>
   </details>
   {months.length>0&&<div className="selling-month-plans" role="group" aria-label={showCampaign?'Selected months and Campaign dates':'Selected months'}>{months.map(month=>{
    const range=batchMonthRange(value,month);
    const title=monthLabel(month);
    return <fieldset key={month} className="selling-month-plan">
     <legend>{title}</legend>
     <p className="selling-schedule-note batch-muted">{dateRange(range.from,range.to)}</p>
     {showCampaign&&<CampaignChoices month={month} start={range.from} dates={value} selected={monthEvents(month)} onToggle={id=>
      onChange({...value,campaign:{...campaign,months:{...campaign.months,[month]:toggleEvent(monthEvents(month),id)}}})}/>}
    </fieldset>;
   })}</div>}
   {showCampaign&&months.length>0&&<p className="batch-muted selling-schedule-note">{activeMonthly
    ? 'Selected events share one Campaign price. Other days use the Normal price.'
    : 'Normal prices apply every day.'}</p>}
  </>:<>
   <div className="batch-fields selling-schedule-fields">
    <label>Start date<input type="date" min={today} value={normal.start} onChange={event=>changeDate({...normal,start:event.currentTarget.value})}/></label>
    {normal.mode==='custom'&&<label>End date
     <input type="date" min={normal.start||today} value={normal.end} onChange={event=>changeDate({...normal,end:event.currentTarget.value})}/>
    </label>}
   </div>
   {normal.mode==='long'?<>
    <p className="batch-muted selling-schedule-note">Repeats monthly until you end the package.</p>
    {showCampaign&&<fieldset className="selling-campaign-options">
     <legend>{validStart?'Upcoming Campaign dates':'Campaign days'}</legend>
     <CampaignChoices month={validStart?normal.start.slice(0,7):''} start={normal.start} selected={campaign.events} ongoing
      onToggle={id=>onChange({...value,campaign:{...campaign,events:toggleEvent(campaign.events,id)}})}/>
     <p className="batch-muted selling-schedule-note">{!validStart?'Choose a start date to see event dates.':campaign.events.length
      ? 'Selected events repeat monthly. Other days use the Normal price.'
      : 'Normal prices apply every day.'}</p>
    </fieldset>}
   </>:<p className="batch-muted selling-schedule-note">Uses one Early Bird price throughout these dates.</p>}
  </>}
 </div>;
}
