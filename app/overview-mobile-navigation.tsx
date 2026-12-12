"use client";

import {useEffect, useSyncExternalStore} from "react";

const sections = {
  sales: ["overview-sales", "Sales", "M4 19V12M10 19V8M16 19V4M22 19H2"],
  leaderboard: ["overview-leaderboard", "Leaderboard", "M4 20v-6h5v6m0 0V5h6v15m0 0v-9h5v9M2 20h20"],
  health: ["store-health", "Store Health", "M3 12h4l3-6 4 12 3-6h4"],
  payments: ["payment-gateway", "Payments", "M3 7h18v12H3zM3 11h18m-14 4h4"],
} as const;

function subscribeToHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

const getHash = () => window.location.hash.slice(1);
const emptyHash = () => "";

export function OverviewMobileNavigation({sales, leaderboard, health, payments}: Record<keyof typeof sections, boolean>) {
  const enabled = {sales, leaderboard, health, payments};
  const visible = (Object.keys(sections) as (keyof typeof sections)[])
    .filter(section => enabled[section]).map(section => sections[section]);
  const hash = useSyncExternalStore(subscribeToHash, getHash, emptyHash);
  const active = visible.find(([id]) => id === hash)?.[0] ?? visible[0]?.[0];

  useEffect(() => {
    const legacyHealth = new URLSearchParams(window.location.search).get("section") === "health";
    const target = getHash() || (legacyHealth ? "store-health" : "");
    if (target) document.getElementById(target)?.scrollIntoView();
  }, []);

  if (visible.length < 2) return null;
  return <nav className="overview-mobile-dock" aria-label="Overview sections">
    {visible.map(([id, label, path]) => <a href={"#" + id} key={id} aria-current={id === active ? "location" : undefined}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
      <span>{label}</span>
    </a>)}
  </nav>;
}

export function OverviewSalesBars({values}: {values: Array<number | null>}) {
  const recent = values.slice(-14);
  const highest = Math.max(...recent.map(value => value ?? 0));
  if (highest <= 0) return null;
  return <span className="overview-sales-bars" aria-hidden="true">
    {recent.map((value, index) => <i key={index} style={{height: value && value > 0 ? Math.max(8, 100 * value / highest) + "%" : "4%"}}/>)}
  </span>;
}
