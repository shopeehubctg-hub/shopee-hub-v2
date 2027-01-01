import { isMarket, type MarketCode } from "./markets";

type SavedPrice = { market: string; priceType: string; effectiveTo: string | null; originalPrice: number };

export function editedOriginalPrices(saved: SavedPrice[], markets: readonly string[], amount: (market: MarketCode) => string) {
  const edits: Partial<Record<MarketCode, string>> = {};
  for (const market of markets) {
    if (!isMarket(market)) continue;
    const normal = saved.filter(line => line.market === market && line.priceType === "non_campaign");
    const current = normal.find(line => line.effectiveTo === null) ?? normal[0];
    if (current && Number(amount(market)) !== current.originalPrice) edits[market] = amount(market);
  }
  return edits;
}
