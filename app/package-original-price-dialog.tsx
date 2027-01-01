"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MARKET_CONFIG, isMarket, marketMoney, type MarketCode } from "./markets";
import type { PackageItem } from "./package-control";

export function PackageOriginalPriceDialog({ item, initialMarket, busy, onClose, onSave }: {
  item: PackageItem;
  initialMarket?: string;
  busy: boolean;
  onClose: () => void;
  onSave: (market: MarketCode, amount: string) => Promise<string | null>;
}) {
  const markets = [...new Set((item.priceSchedules ?? []).map(row => row.market).filter(isMarket))];
  const [market, setMarket] = useState<MarketCode>(isMarket(initialMarket) && markets.includes(initialMarket) ? initialMarket : markets[0]);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => dialog.close?.();
  }, []);

  const current = [...new Set((item.priceSchedules ?? []).filter(row => row.market === market).map(row => row.originalPrice))];
  return <dialog ref={ref} className="package-restore-dialog" aria-labelledby={title} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <form className="package-form" onSubmit={async event => {
      event.preventDefault();
      if (!busy && market) setError(await onSave(market, amount));
    }}>
      <div className="package-form-head">
        <div><h3 id={title}>Edit Original Price</h3><span>{[item.name, item.storeName].filter(Boolean).join(" · ")}</span></div>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Close">×</button>
      </div>
      <label>Selling Market
        <select value={market} onChange={event => {
          const value = event.currentTarget.value;
          if (isMarket(value)) setMarket(value);
          setAmount("");
          setError(null);
        }} disabled={busy}>
          {markets.map(code => <option key={code} value={code}>{MARKET_CONFIG[code].name}</option>)}
        </select>
      </label>
      <p>Current Original Price {current.map(price => marketMoney(price, market)).join(" / ")}</p>
      <label>New Original Price ({MARKET_CONFIG[market]?.symbol})
        <input required type="number" min="0.01" max="10000000" step="0.01" inputMode="decimal" value={amount}
          disabled={busy} onChange={event => { setAmount(event.currentTarget.value); setError(null); }}/>
      </label>
      {error && <div className="package-message error" role="alert">{error}</div>}
      <div className="form-actions">
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" disabled={busy || !amount}>{busy ? "Saving…" : "Save Original Price"}</button>
      </div>
    </form>
  </dialog>;
}
