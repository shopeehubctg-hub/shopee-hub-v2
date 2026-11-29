export const PACKAGE_IMAGE_SLOTS = ["main", "package", "sg-main", "sg-package"] as const;

export type PackageImageSlot = typeof PACKAGE_IMAGE_SLOTS[number];
export type PackageImageKind = "main" | "package";
export type PackageImageMarket = "MY" | "SG";

export function packageImageMarkets(markets: readonly string[]): PackageImageMarket[] {
  return (["MY", "SG"] as const).filter(market => markets.includes(market));
}

export function packageImageSlotTarget(slot: PackageImageSlot, markets: readonly string[]) {
  const available = packageImageMarkets(markets);
  if (slot === "sg-main" || slot === "sg-package") {
    if (available.length !== 2) return null;
    return { market: "SG", kind: slot === "sg-main" ? "main" : "package" } as const;
  }
  return available[0] ? { market: available[0], kind: slot } : null;
}

export function packageBulkImageFileName(fileName: string) {
  const match = /^(.*?)\s+[-–—]\s+(?:(SG)\s+[-–—]\s+)?(main|package)\.[^.]+$/i.exec(fileName);
  if (!match || !match[1].trim()) return null;
  const kind = match[3].toLowerCase() as PackageImageKind;
  const slot: PackageImageSlot = match[2] ? (kind === "main" ? "sg-main" : "sg-package") : kind;
  return { packageName: match[1], slot };
}
