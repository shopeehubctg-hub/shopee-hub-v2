import type { PackageImageMarket } from "./package-image-markets";

export type PackageImageFolder = { market: PackageImageMarket; project: string };

export async function packageImageError(response: Response | null, fallback: string) {
  const result = await response?.json().catch(() => null);
  return typeof result?.error === "string" && result.error.length <= 600 ? result.error : fallback;
}

export async function checkPackageImageFolders(storeId: string, folders: readonly PackageImageFolder[]) {
  if (!folders.length) return;
  const destinations = [...new Map(folders.map(folder => [folder.market + ":" + folder.project, folder])).values()];
  const response = await fetch("/api/packages/images?readiness=1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storeId, destinations }),
    signal: AbortSignal.timeout(25000),
  }).catch(() => null);
  if (!response?.ok) {
    throw new Error(await packageImageError(response, "Drive could not be checked. Try again before creating packages."));
  }
}
