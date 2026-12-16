type Period = {market:string;priceType:string;effectiveFrom:string;effectiveTo:string|null};

// Campaign prices cannot outlive a finite package's Normal Day availability.
// Apply this to legacy finite packages too, not just former long-term ones.
export function boundCampaignPeriods<T extends Period>(schedules:T[]):T[] {
  const result=schedules.map(line=>({...line}));
  for(const market of new Set(result.map(line=>line.market))){
    const normal=result.filter(line=>line.market===market&&line.priceType==="non_campaign");
    if(!normal.length||normal.some(line=>line.effectiveTo===null))continue;
    const end=normal.reduce((last,line)=>line.effectiveTo!>last?line.effectiveTo!:last,"");
    for(let index=result.length-1;index>=0;index--){
      const line=result[index];
      if(line.market!==market||line.priceType!=="campaign")continue;
      if(line.effectiveFrom>end)result.splice(index,1);
      else if(line.effectiveTo===null||line.effectiveTo>end)line.effectiveTo=end;
    }
    if(!result.some(line=>line.market===market&&line.priceType==="campaign")){
      result.push({...normal[0],priceType:"campaign"});
    }
  }
  return result;
}

export type FinitePeriod = {effectiveFrom:string;effectiveTo:string};

export function offsetCampaignDate(date:string,days:number) {
  return new Date(Date.parse(date+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
}

export function excludingCampaignDates<T extends FinitePeriod>(period:T,excluded:FinitePeriod):T[] {
  if(period.effectiveTo<excluded.effectiveFrom||period.effectiveFrom>excluded.effectiveTo)return [period];
  const fragments:T[]=[];
  if(period.effectiveFrom<excluded.effectiveFrom)fragments.push({...period,effectiveTo:offsetCampaignDate(excluded.effectiveFrom,-1)});
  if(period.effectiveTo>excluded.effectiveTo)fragments.push({...period,effectiveFrom:offsetCampaignDate(excluded.effectiveTo,1)});
  return fragments;
}

export function uncoveredCampaignDates(period:FinitePeriod,schedules:FinitePeriod[]) {
  return schedules.reduce((gaps,existing)=>gaps.flatMap(gap=>excludingCampaignDates(gap,existing)),[period]);
}
