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
