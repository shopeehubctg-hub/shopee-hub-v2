export type RecurringEventId = "dday" | "mid_month" | "payday";
import {isMarket,type MarketCode} from './markets';
export type RecurringMarket = MarketCode;
export type RecurringEventPrice = { originalPrice:number; sellingPrice:number };
export type RecurringCampaignEvent = {
  id:RecurringEventId;
  startOffset?:number;
  endOffset?:number;
  crossMonth?:true;
  startDay?:number;
  endDay?:number;
  prices:Partial<Record<RecurringMarket,RecurringEventPrice>>;
};
export type RecurringCampaignRule = {
  schema:1;
  startDate:string;
  endDate:string|null;
  events:RecurringCampaignEvent[];
};

export const recurringEventLabels:Record<RecurringEventId,string> = {
  dday:"Double Day",
  mid_month:"Mid Month Madness",
  payday:"Payday",
};
export const recurringEventIds:RecurringEventId[]=["dday","mid_month","payday"];

export function defaultRecurringEvent(id:RecurringEventId):RecurringCampaignEvent {
  if (id==="dday") return {id,startOffset:-3,endOffset:0,crossMonth:true,prices:{}};
  return {id,startDay:id==="mid_month"?14:24,endDay:id==="mid_month"?15:25,prices:{}};
}

function validDate(value:unknown):value is string {
  if (typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date=new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
}

function monthLastDay(month:string) {
  const [year,number]=month.split("-").map(Number);
  return new Date(Date.UTC(year,number,0)).getUTCDate();
}

export function recurringEventWindow(month:string,event:Pick<RecurringCampaignEvent,"id"|"startOffset"|"endOffset"|"crossMonth"|"startDay"|"endDay">) {
  const last=monthLastDay(month);
  const eventDay=Number(month.slice(5));
  const start=event.id==="dday"?eventDay+(event.startOffset??-2):event.startDay??1;
  const end=event.id==="dday"?eventDay+(event.endOffset??0):event.endDay??last;
  const [year,number]=month.split("-").map(Number);
  const date=(day:number)=>event.id==="dday"&&event.crossMonth
    ? new Date(Date.UTC(year,number-1,day)).toISOString().slice(0,10)
    : `${month}-${String(Math.min(last,Math.max(1,day))).padStart(2,"0")}`;
  return {from:date(start),to:date(end)};
}

export function campaignEventForDates(from: string, to: string): RecurringEventId | null {
  const month = to.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  return recurringEventIds.find(id => {
    const template = defaultRecurringEvent(id);
    const withinMonth = { ...template, crossMonth: undefined };
    const windows = [recurringEventWindow(month, withinMonth), recurringEventWindow(month, template)];
    if (id === "dday") windows.push(recurringEventWindow(month, { ...withinMonth, startOffset: -2 }));
    return windows.some(window => window.from === from && window.to === to);
  }) ?? null;
}

export function validateRecurringCampaign(input:unknown,markets:RecurringMarket[]):RecurringCampaignRule {
  if(!markets.length||markets.some(market=>!isMarket(market)))throw new Error('Choose valid campaign markets.');
  if (!input||typeof input!=="object") throw new Error("Choose at least one monthly Campaign event.");
  const value=input as Record<string,unknown>;
  if (value.schema!==1||!validDate(value.startDate)||!(value.endDate===null||validDate(value.endDate))||(value.endDate!==null&&value.endDate<value.startDate)) {
    throw new Error("Choose valid start and end dates for the recurring Campaign.");
  }
  if (!Array.isArray(value.events)||!value.events.length||value.events.length>3) throw new Error("Select at least one monthly Campaign event.");
  const seen=new Set<string>();
  const events=value.events.map(raw=>{
    if (!raw||typeof raw!=="object") throw new Error("A monthly Campaign event is incomplete.");
    const item=raw as Record<string,unknown>;
    if (!recurringEventIds.includes(item.id as RecurringEventId)||seen.has(String(item.id))) throw new Error("Monthly Campaign events must be unique.");
    const id=item.id as RecurringEventId;
    seen.add(id);
    if (id==="dday") {
      if (item.crossMonth!==undefined&&typeof item.crossMonth!=="boolean") throw new Error("Invalid Double Day month setting.");
      if (!Number.isInteger(item.startOffset)||Number(item.startOffset)<-5||Number(item.startOffset)>0||!Number.isInteger(item.endOffset)||Number(item.endOffset)<0||Number(item.endOffset)>5) {
        throw new Error("Double Day offsets must be within five days of the monthly double date.");
      }
    } else if (!Number.isInteger(item.startDay)||Number(item.startDay)<1||Number(item.startDay)>31||!Number.isInteger(item.endDay)||Number(item.endDay)<Number(item.startDay)||Number(item.endDay)>31) {
      throw new Error("Mid Month Madness and Payday need valid monthly day ranges.");
    }
    const rawPrices=item.prices as Record<string,unknown>|undefined;
    const prices:Partial<Record<RecurringMarket,RecurringEventPrice>>={};
    for (const market of markets) {
      const rawPrice=rawPrices?.[market] as Record<string,unknown>|undefined;
      const originalPrice=Number(rawPrice?.originalPrice);
      const sellingPrice=Number(rawPrice?.sellingPrice);
      if (!Number.isFinite(originalPrice)||!Number.isFinite(sellingPrice)||originalPrice<=0||sellingPrice<=0||sellingPrice>originalPrice||Math.abs(originalPrice*100-Math.round(originalPrice*100))>0.000001||Math.abs(sellingPrice*100-Math.round(sellingPrice*100))>0.000001) {
        throw new Error(`Enter valid ${market} original and selling prices for ${recurringEventLabels[id]}.`);
      }
      prices[market]={originalPrice,sellingPrice};
    }
    return id==="dday"
      ? {id,startOffset:Number(item.startOffset),endOffset:Number(item.endOffset),...(item.crossMonth===true?{crossMonth:true as const}:{}),prices}
      : {id,startDay:Number(item.startDay),endDay:Number(item.endDay),prices};
  });
  const rule:RecurringCampaignRule={schema:1,startDate:value.startDate,endDate:value.endDate as string|null,events};
  // Cross-month events must cover common and leap February and both year boundaries.
  const crossesBoundary=events.some(event=>event.id==="dday"&&event.crossMonth);
  const monthCount=events.length<2?0:crossesBoundary?26:12;
  const windows=Array.from({length:monthCount},(_,index)=>
    new Date(Date.UTC(crossesBoundary?2027:2028,index-(crossesBoundary?1:0),1)).toISOString().slice(0,7))
    .flatMap(month=>events.map(event=>({...recurringEventWindow(month,event),id:event.id})))
    .sort((a,b)=>a.from.localeCompare(b.from));
  for(let index=1;index<windows.length;index++){
    const prior=windows[index-1];
    const current=windows[index];
    if(current.from<=prior.to) throw new Error(`${recurringEventLabels[prior.id]} overlaps ${recurringEventLabels[current.id]}. Adjust their monthly dates.`);
  }
  return rule;
}

export function readRecurringCampaign(value:unknown,markets:RecurringMarket[]):RecurringCampaignRule|null {
  try { return validateRecurringCampaign(value,markets); } catch { return null; }
}

export function activeRecurringEvent(rule:RecurringCampaignRule,date:string) {
  if(!validDate(date)||date<rule.startDate||(rule.endDate!==null&&date>rule.endDate)) return null;
  const month=date.slice(0,7);
  const [year,number]=month.split("-").map(Number);
  const nextMonth=new Date(Date.UTC(year,number,1)).toISOString().slice(0,7);
  return rule.events.find(event=>(event.crossMonth?[month,nextMonth]:[month]).some(anchor=>{
    const window=recurringEventWindow(anchor,event);
    return window.from<=date&&date<=window.to;
  }))??null;
}

export function upcomingRecurringEvents(rule:RecurringCampaignRule,from:string,limit=3) {
  const candidates:Array<{id:RecurringEventId;from:string;to:string}>=[];
  const [year,month]=from.slice(0,7).split("-").map(Number);
  for(let offset=0;offset<24&&candidates.length<limit+4;offset++){
    const date=new Date(Date.UTC(year,month-1+offset,1));
    const monthKey=`${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,"0")}`;
    for(const event of rule.events){
      const window=recurringEventWindow(monthKey,event);
      const first=window.from<rule.startDate?rule.startDate:window.from;
      const last=rule.endDate&&window.to>rule.endDate?rule.endDate:window.to;
      if(first<=last&&last>=from)candidates.push({id:event.id,from:first,to:last});
    }
  }
  return candidates.sort((a,b)=>a.from.localeCompare(b.from)).slice(0,limit);
}
