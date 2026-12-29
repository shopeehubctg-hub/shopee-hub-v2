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

export function imageListingKey(value: string) {
  return value.normalize("NFKC").trim().toUpperCase();
}

export function packageMainImageDate(fileName: string) {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})[ _-]+(?:SG[ _-]+)?MAIN\.[^.]+$/i.exec(fileName);
  if (!match) return null;
  const iso = match.slice(1).join("-");
  const date = new Date(iso + "T00:00:00Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function bulkImageIdentity(fileName: string, kind: PackageImageKind, sgOnly: boolean) {
  const datedMain = packageMainImageDate(fileName);
  const namedMain = Boolean(datedMain) || /^MAIN(?:\.[^.]+)?$/i.test(fileName.trim());
  const legacy = !namedMain ? packageBulkImageFileName(fileName) : null;
  const imageKind = namedMain ? "main" : legacy?.slot.endsWith("main") ? "main"
    : legacy ? "package" : kind;
  const sg = sgOnly || Boolean(legacy?.slot.startsWith("sg-")) ||
    Boolean(datedMain && /[ _-]SG[ _-]+MAIN\./i.test(fileName));
  const slot: PackageImageSlot = sg ? (imageKind === "main" ? "sg-main" : "sg-package") : imageKind;
  return {
    slot, legacy: Boolean(legacy),
    identifier: namedMain ? "" : (legacy?.packageName ?? fileName.replace(/\.[^.]+$/,"")).trim(),
  };
}

type ImageExtension = "jpg" | "png" | "webp";

function imageNameSegment(label: string, fallback: string, limit: number) {
  const safe = label.replace(/[\\/\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(safe || fallback).slice(0, limit).join("").trimEnd();
}

function packageImageNamePrefix(packageName: string, sku: string) {
  return `${imageNameSegment(packageName, "Package", 80)}_${imageNameSegment(sku, "SKU", 150)}`;
}

export function packageImageName(packageName: string, sku: string, uploadDate: string, version: number, extension: ImageExtension, market: PackageImageMarket) {
  return `${market === "SG" ? "SG_" : ""}${packageImageNamePrefix(packageName, sku)}_${uploadDate}_v${version}.${extension}`;
}

export function packageMainImageName(date: string, extension: ImageExtension, market: PackageImageMarket) {
  return `${date}${market === "SG" ? " SG" : ""} MAIN.${extension}`;
}

export function matchNamedPackageImage(fileName: string, packageName: string, skus: readonly string[]) {
  const match = /^(.*)_\d{4}-\d{2}-\d{2}(?:_v[1-9]\d*)?(_SG)?\.(?:jpe?g|png|webp)$/i.exec(fileName);
  if (!match) return null;
  const prefix = imageListingKey(match[1]);
  const matchingSkus = skus.flatMap(sku => {
    const base = imageListingKey(packageImageNamePrefix(packageName, sku));
    if (prefix === base) return [{ sku, slot: match[2] ? "sg-package" : "package" } as const];
    if (!match[2] && prefix === "SG_" + base) return [{ sku, slot: "sg-package" } as const];
    return [];
  });
  return matchingSkus.length === 1 ? matchingSkus[0] : null;
}
