import {HEALTH_METRICS, type HealthMetricKey, type StoreHealthData, type StoreHealthRow} from "./store-health-model";

type Flag = {key: HealthMetricKey; value: number | null};
type FlaggedStore = {id: string; name: string; flagCount: number; flags: Flag[]};
type SelectedStore = {
  name: string;
  state: StoreHealthRow["state"];
  metricsAvailable: number;
  flags: Flag[];
  flagCount: number;
};

export type OverviewStoreHealthData = {
  selectedStoreId: string;
  latestCheckDate: string | null;
  olderThanWeek: boolean;
  eligibleStores: number;
  reportedStores: number;
  metricsAvailable: number;
  expectedMetrics: number;
  counts: {attention: number; incomplete: number; missing: number; noFlags: number};
  flaggedStores: FlaggedStore[];
  selectedStore: SelectedStore | null;
};

export type OverviewStoreCheck = {storeId: string; storeName: string; check: StoreHealthRow | null};
export type OverviewStoreHealthDetail = OverviewStoreHealthData & {storeChecks: OverviewStoreCheck[]};

export function detailStoreHealth(summary: OverviewStoreHealthData, data: StoreHealthData, eligible: ReadonlyMap<string, string>): OverviewStoreHealthDetail {
  const byStore = new Map(data.stores.map(row => [row.storeId, row]));
  const rank = {attention: 0, incomplete: 1, missing: 2, no_flags: 3};
  const storeChecks = [...eligible].map(([storeId, storeName]) => ({storeId, storeName, check: byStore.get(storeId) ?? null}))
    .sort((a, b) => rank[a.check?.state ?? "missing"] - rank[b.check?.state ?? "missing"] || a.storeName.localeCompare(b.storeName));
  return {...summary, storeChecks};
}

const available = (row: StoreHealthRow) =>
  HEALTH_METRICS.filter(({key}) => row.metrics[key] !== null).length;
const flagsFor = (row: StoreHealthRow, limit: number) =>
  HEALTH_METRICS.filter(({key}) => row.flags.includes(key)).slice(0, limit)
    .map(({key}) => ({key, value: row.metrics[key]}));

export function summarizeStoreHealth(data: StoreHealthData, eligible: ReadonlySet<string>, today: string): OverviewStoreHealthData {
  const rows = data.stores.filter(row => eligible.has(row.storeId));
  const scope = data.selectedStoreId === "all" ? rows : rows.filter(row => row.storeId === data.selectedStoreId);
  const eligibleStores = data.selectedStoreId === "all" ? eligible.size : Number(eligible.has(data.selectedStoreId));
  const attention = scope.filter(row => row.state === "attention");
  const latestCheckDate = scope.map(row => row.checkDate).sort().at(-1) ?? null;
  const selected = data.selectedStoreId === "all" ? undefined : scope[0];
  return {
    selectedStoreId: data.selectedStoreId,
    latestCheckDate,
    olderThanWeek: latestCheckDate !== null
      && Date.parse(today + "T00:00:00Z") - Date.parse(latestCheckDate + "T00:00:00Z") > 7 * 86400000,
    eligibleStores,
    reportedStores: scope.length,
    metricsAvailable: scope.reduce((total, row) => total + available(row), 0),
    expectedMetrics: eligibleStores * HEALTH_METRICS.length,
    counts: {
      attention: attention.length,
      incomplete: scope.filter(row => row.state === "incomplete").length,
      missing: eligibleStores - scope.length,
      noFlags: scope.filter(row => row.state === "no_flags").length,
    },
    flaggedStores: data.selectedStoreId === "all" ? attention
      .sort((a, b) => b.flags.length - a.flags.length || a.storeName.localeCompare(b.storeName))
      .slice(0, 3)
      .map(row => ({id: row.storeId, name: row.storeName, flagCount: row.flags.length, flags: flagsFor(row, 1)})) : [],
    selectedStore: selected ? {
      name: selected.storeName, state: selected.state, metricsAvailable: available(selected),
      flagCount: selected.flags.length, flags: flagsFor(selected, 3),
    } : null,
  };
}
