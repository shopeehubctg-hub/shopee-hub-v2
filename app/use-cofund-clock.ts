"use client";

import {useEffect,useState} from "react";
import {nextCoFundBoundary} from "./price-calculator-model";

// Also recheck on focus, because browsers may suspend background timers.
export function useCoFundClock(vouchers: Array<{campaignStartAt:string|null;campaignEndAt:string|null}>) {
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const schedule=()=>{
      if(timer) clearTimeout(timer);
      const current=Date.now();
      setNow(current);
      const boundary=nextCoFundBoundary(vouchers,current);
      if(boundary!==null) timer=setTimeout(schedule,Math.min(2147483647,Math.max(1,boundary-current)));
    };
    schedule();
    window.addEventListener("focus",schedule);
    document.addEventListener("visibilitychange",schedule);
    return ()=>{if(timer) clearTimeout(timer);window.removeEventListener("focus",schedule);document.removeEventListener("visibilitychange",schedule);};
  },[vouchers]);
  return now;
}
