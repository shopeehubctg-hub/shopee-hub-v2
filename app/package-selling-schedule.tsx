import {useState} from 'react';
import {blankDates, monthRange, validMonth, type BatchDates} from './package-batch-model';
import {defaultRecurringEvent, recurringEventIds, recurringEventWindow} from './recurring-campaign';

const types = {months:'Monthly', long:'Long-term', custom:'Early Bird'} as const;
const campaigns = {dday:'D-Day', mid_month:'Mid Month', payday:'Pay Day'} as const;
const monthFormat = new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const dateFormat = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const formatDate = (date:string) => dateFormat.format(new Date(date+'T00:00:00Z'));

export function PackageSellingSchedule({value,onChange,today,showCampaign=true}:{
 value:BatchDates; onChange:(value:BatchDates)=>void; today:string; showCampaign?:boolean;
}) {
 const [monthCount,setMonthCount] = useState(12);
 const {normal,campaign} = value;
 const month = normal.months[0] ?? '';
 const currentMonth = today.slice(0,7);
 const [year,monthNumber] = currentMonth.split('-').map(Number);
 const months = Array.from({length:monthCount},(_,index)=>new Date(Date.UTC(year,monthNumber-1+index,1)).toISOString().slice(0,7));
 const choices = [...new Set([...months,...(validMonth(month)?[month]:[])])].sort();
 const eligible = normal.mode==='months'&&validMonth(month)
  ? recurringEventIds.filter(id=>recurringEventWindow(month,defaultRecurringEvent(id)).to>=normal.start)
  : recurringEventIds;
 const selected = campaign.events;
 const update = (next:BatchDates['normal'], events = selected) => {
  const selectedMonth = next.months[0];
  const activeEvents = selectedMonth ? events.filter(id=>recurringEventWindow(selectedMonth,defaultRecurringEvent(id)).to>=next.start) : events;
  onChange({...value,normal:next,campaign:{
   mode:next.mode==='long'?'long':'months',
   months:selectedMonth&&activeEvents.length?{[selectedMonth]:activeEvents}:{},
   start:next.mode==='long'?next.start:'',
   events,
  }});
 };
 const changeType = (mode:BatchDates['normal']['mode']) => {
  const next = blankDates(true).normal;
  update({...next,mode});
 };
 return <div className="package-selling-schedule">
  <div className="batch-mode" role="group" aria-label="Selling schedule type">
   {(Object.keys(types) as (keyof typeof types)[]).map(mode=>
    <button key={mode} type="button" aria-pressed={normal.mode===mode} onClick={()=>{if(normal.mode!==mode)changeType(mode);}}>{types[mode]}</button>)}
  </div>
  <div className="batch-fields selling-schedule-fields">
   {normal.mode==='months' ? <label>Selling month
    <select value={month} onChange={event=>{
     const next = event.currentTarget.value;
     if(next==='more'){setMonthCount(count=>count+12);return;}
     update({...normal,months:next?[next]:[],start:next===currentMonth?today:next?monthRange(next).from:''});
    }}>
     <option value="">Select month</option>
     {choices.map(option=><option value={option} key={option}>{monthFormat.format(new Date(option+'-01T00:00:00Z'))}</option>)}
     <option value="more">Show later months</option>
    </select></label> : <label>Start date
    <input type="date" min={today} value={normal.start} onChange={event=>update({...normal,start:event.currentTarget.value})}/>
   </label>}
   {normal.mode==='custom'&&<label>End date
    <input type="date" min={normal.start||today} value={normal.end} onChange={event=>update({...normal,end:event.currentTarget.value})}/>
   </label>}
  </div>
  {normal.mode==='months'&&validMonth(month)&&normal.start&&<p className="batch-muted selling-schedule-note">{formatDate(normal.start)} – {formatDate(monthRange(month).to)}</p>}
  {normal.mode==='long'&&<p className="batch-muted selling-schedule-note">Repeats monthly until you end the package.</p>}
  {normal.mode==='custom'&&<p className="batch-muted selling-schedule-note">Uses one Early Bird price throughout these dates.</p>}
  {showCampaign&&normal.mode!=='custom'&&<fieldset className="selling-campaign-options">
   <legend>Campaign days</legend>
   <div className="batch-events">{recurringEventIds.map(id=><label key={id}>
    <input type="checkbox" disabled={!eligible.includes(id)} checked={eligible.includes(id)&&selected.includes(id)}
     onChange={event=>update(normal,event.currentTarget.checked?[...selected,id]:selected.filter(item=>item!==id))}/>
    {campaigns[id]}</label>)}</div>
   <p className="batch-muted selling-schedule-note">{eligible.some(id=>selected.includes(id))
    ? 'Selected events share one Campaign price. Other days use the Normal price.'
    : 'Normal prices apply every day.'}</p>
  </fieldset>}
 </div>;
}
