export type PackageUpdate = {
  versionId: string;
  packageId: string;
  storeId: string;
  packageName: string;
  sku: string;
  kind: "new" | "updated" | "ended";
  version: number;
  savedAt: string;
  read: boolean;
};

export type PackageUpdateStore = {
  storeId: string;
  storeName: string;
  newCount: number;
  updatedCount: number;
  latest: PackageUpdate;
};

export type PackageUpdatePage = {
  entries: PackageUpdate[];
  next: { before: string; beforeId: string } | null;
};

export const PACKAGE_UPDATE_ROLES = ["manager", "superadmin"] as const;

export function canUsePackageUpdates(role?: string | null) {
  return PACKAGE_UPDATE_ROLES.some(allowed => allowed === role);
}
