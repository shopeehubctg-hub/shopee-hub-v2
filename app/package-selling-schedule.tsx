import {crossMonthDDay} from './package-dday';
import {useId,useRef,type ReactNode} from 'react';
import {batchCampaignWindow,batchMonthRange,blankDates,earlyBirdCampaignWindows,monthRange,validDate,validMonth,type BatchDates} from './package-batch-model';
import {recurringEventIds,type RecurringEventId} from './recurring-campaign';

import {SellingScheduleMonthPicker,SellingScheduleTypeButtons,sellingCampaignLabels as campaigns,sellingMonthLabel as monthLabel,sellingDateRangeLabel as dateRange} from './package-selling-schedule-controls';
const monthKey = (year:number,index:number) => new Date(Date.UTC(year,index,1)).toISOString().slice(0,7);

function dayLabel(from:string,to:string) {
 const count=(Date.parse(to)-Date.parse(from))/86400000+1;
 return `${count} ${count===1?'day':'days'}`;
}

function EarlyBirdCampaignChoices({dates,onToggle}:{dates:BatchDates;onToggle:(event:RecurringEventId)=>void}) {
 const windows=earlyBirdCampaignWindows(dates);
 const dateId=useId();
 if(!windows.length)return <p className="selling-pricing-rule">No campaign dates fall within this period.</p>;
 return <fieldset className="selling-campaign-options">
  <legend>Campaign days</legend>
  <div className="selling-event-list">{recurringEventIds.map(id=>{
   const matches=windows.filter(window=>window.event===id);
   if(!matches.length)return null;
   return <label key={id}>
    <input type="checkbox" aria-describedby={dateId+id} checked={dates.campaign.events.includes(id)} onChange={()=>onToggle(id)}/>
    <span>{campaigns[id]}</span>
    <small id={dateId+id}>{matches.map(({from,to})=><span key={from}>{dateRange(from,to)} · {dayLabel(from,to)}</span>)}</small>
   </label>;
  })}</div>
 </fieldset>;
}

function CampaignChoices({month,start,selected,onToggle,ongoing=false,dates,expandDDay}:{
 month:string;start:string;selected:RecurringEventId[];onToggle:(event:RecurringEventId)=>void;ongoing?:boolean;dates?:BatchDates;
 expandDDay?:()=>void;
}) {
 const dateId=useId();
 return <div className="selling-event-list">{recurringEventIds.map(id=>{
  let window=month?batchCampaignWindow(month,id,start,dates):null;
  if(ongoing&&window&&!window.available){
   const [year,index]=month.split('-').map(Number);
   window=batchCampaignWindow(monthKey(year,index),id);
  }
  const available=window?.available!==false;
  const canExpand=id==='dday'&&available&&selected.includes(id)&&window&&window.from!==window.fullStart&&expandDDay;
  return <div className="selling-event-choice" key={id}><label>
   <input type="checkbox" aria-label={campaigns[id]} aria-describedby={window?dateId+id:undefined} disabled={!available}
    checked={available&&selected.includes(id)} onChange={()=>onToggle(id)}/>
   <span>{campaigns[id]}</span>
   {window&&<small id={dateId+id}>
    {dateRange(window.from,window.to)} · {dayLabel(window.from,window.to)}{!available&&' · Before package starts'}
    {window.from!==window.fullStart&&<span className="selling-event-full">Full event: {dateRange(window.fullStart,window.to)} · {dayLabel(window.fullStart,window.to)}</span>}
   </small>}
   </label>
   {canExpand&&<button type="button" className="selling-full-dday" onClick={event=>{event.preventDefault();expandDDay();}}>Use 4 days</button>}
  </div>;
 })}</div>;
}

export function PackageSellingSchedule({value,onChange,today,showCampaign=true,heading,pricing}:{
 value:BatchDates; onChange:(value:BatchDates)=>void; today:string; showCampaign?:boolean; heading?:ReactNode; pricing?:ReactNode;
}) {
 const {normal,campaign} = value;
 const currentMonth=today.slice(0,7);
 const months=[...new Set(normal.months.filter(validMonth))].sort();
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
 const canAddFullDDay=(month:string,start:string)=>start===month+'-01'&&
  (crossMonthDDay(month)?.from??'')>=today;
 const toggleMonth=(month:string)=>{
  const removing=months.includes(month);
  if(removing)uncheckedMonths.current[month]=monthEvents(month);
  const nextMonths=removing?months.filter(candidate=>candidate!==month):[...months,month].sort();
  const first=nextMonths[0];
  const start=!first?'':normal.start.slice(0,7)===first?normal.start:first===currentMonth?today:monthRange(first).from;
  const fullDDayMonths=(value.fullDDayMonths??[]).filter(key=>nextMonths.includes(key));
  const next={...value,normal:{...normal,months:nextMonths,start},fullDDayMonths};
  if(!removing&&canAddFullDDay(month,batchMonthRange(next,month).from))fullDDayMonths.push(month);
  const mapped=Object.fromEntries(nextMonths.map(key=>[key,monthEvents(key).filter(id=>batchCampaignWindow(key,id,batchMonthRange(next,key).from,next).available)]));
  onChange({...next,campaign:{...campaign,months:mapped}});
 };
 const validStart=validDate(normal.start);
 return <div className="package-selling-schedule">
  <div className="selling-toolbar">
   {heading}
   <SellingScheduleTypeButtons value={normal.mode} onChange={changeType}/>
   <div className="selling-toolbar-fields">
    {normal.mode==='months'?<SellingScheduleMonthPicker selectedMonths={months} today={today} minMonth={currentMonth} onToggle={toggleMonth}/>:<>
     <label className="selling-toolbar-date"><span>Starts</span><input aria-label="Start date" type="date" min={today} value={normal.start} onChange={event=>changeDate({...normal,start:event.currentTarget.value})}/></label>
     {normal.mode==='custom'
      ? <label className="selling-toolbar-date"><span>Ends</span><input aria-label="End date" type="date" min={normal.start||today} value={normal.end} onChange={event=>changeDate({...normal,end:event.currentTarget.value})}/></label>
      : <span className="batch-muted selling-until-ended">Until ended</span>}
    </>}
    {pricing}
   </div>
  </div>
  <p className="selling-pricing-rule">
   {showCampaign
    ? normal.mode==='custom'
     ? <>Checked dates use the <strong>Campaign Day Price</strong>. Other days use the <strong>Normal Day Price</strong>.</>
     : <>Set Normal prices for days <strong>1–15</strong> and <strong>16–month end</strong>. Checked dates use the <strong>Campaign Day Price</strong>.</>
    : <>The <strong>same selling price</strong> applies on normal days and campaign days.</>}
  </p>
  {normal.mode==='months'&&months.length>0&&<div className="selling-month-plans" role="group" aria-label={showCampaign?'Selected months and Campaign dates':'Selected months'}>
   {showCampaign&&<div className="selling-event-head" aria-hidden="true">
    <span>Selling dates</span>{recurringEventIds.map(id=><span key={id}>{campaigns[id]}</span>)}
   </div>}
   {months.map(month=>{
    const range=batchMonthRange(value,month);
    const title=monthLabel(month);
    return <div key={month} role="group" aria-label={title} className="selling-month-plan">
     <div className="selling-period"><strong>{title}</strong><small>{dateRange(range.from,range.to)}</small></div>
     {showCampaign&&<CampaignChoices month={month} start={range.from} dates={value} selected={monthEvents(month)}
      expandDDay={canAddFullDDay(month,range.from)?()=>onChange({...value,fullDDayMonths:[...new Set([...(value.fullDDayMonths??[]),month])]}):undefined}
      onToggle={id=>{
       const events=toggleEvent(monthEvents(month),id);
       const fullDDayMonths=id==='dday'&&events.includes(id)&&canAddFullDDay(month,range.from)
        ? [...new Set([...(value.fullDDayMonths??[]),month])] : value.fullDDayMonths;
       onChange({...value,fullDDayMonths,campaign:{...campaign,months:{...campaign.months,[month]:events}}});
      }}/>}
    </div>;
   })}
  </div>}
  {normal.mode==='long'&&showCampaign&&<fieldset className="selling-campaign-options selling-campaign-long">
   <legend>{validStart?'Upcoming Campaign dates':'Campaign days'}</legend>
   <CampaignChoices month={validStart?normal.start.slice(0,7):''} start={normal.start} selected={campaign.events} ongoing
    onToggle={id=>onChange({...value,campaign:{...campaign,events:toggleEvent(campaign.events,id)}})}/>
  </fieldset>}
  {normal.mode==='custom'&&showCampaign&&validStart&&validDate(normal.end)&&normal.end>=normal.start&&
   <EarlyBirdCampaignChoices dates={value}
    onToggle={id=>onChange({...value,campaign:{...campaign,events:toggleEvent(campaign.events,id)}})}/>}
 </div>;
}
