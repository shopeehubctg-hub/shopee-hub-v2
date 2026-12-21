import type { CalculatorBatch } from './calculator-batch-entry';
import type { BatchDates, MarketChoice } from './package-batch-model';
import type { BatchSaveJournal } from './package-batch-save';
import type { GridMode, GridRow } from './package-grid-model';
import type { InventoryProduct } from './inventory-catalog-model';
import type { PackageImageSelection } from './package-image-fields';
import type { PackageImageSlot } from './package-image-markets';
import type { PricingMode, PriceSourcePeriod } from './pricing-periods';

export type CreateDraftSource = 'packages' | 'calculator';
export type CreateDraftGrid = { rows: GridRow[]; choice: MarketChoice; mode: GridMode; slots: number; addedProducts?: InventoryProduct[] };
export type CreateDraftSchedule = { dates: BatchDates; mode: PricingMode; source: PriceSourcePeriod | '' };
export type CreateDraftMedia = Record<string, { project: string; images: PackageImageSelection; skus?: Partial<Record<PackageImageSlot, string>> }>;
export type CreateDraftData = {
  grid: CreateDraftGrid;
  shared: CreateDraftSchedule;
  overrides: Record<string, CreateDraftSchedule>;
  separateSchedules?: boolean;
  media: CreateDraftMedia;
  calculator?: CalculatorBatch;
  journal?: BatchSaveJournal;
};
export type CreateDraft = CreateDraftData & { key: string; revision: string; completed: boolean };

const databaseName = 'shopeehub-package-create';
const collection = 'drafts';

export function createDraftKey(owner: string, storeId: string, source: CreateDraftSource) {
  return JSON.stringify([owner.trim().toLowerCase(), storeId, source]);
}

function openDraftDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(collection, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readCreateDraft(key: string): Promise<CreateDraft | null> {
  const db = await openDraftDatabase();
  try {
    return await new Promise<CreateDraft | null>((resolve, reject) => {
      const request = db.transaction(collection, 'readonly').objectStore(collection).get(key);
      request.onsuccess = () => {
        const draft = request.result as CreateDraft | undefined;
        resolve(draft && !draft.completed ? draft : null);
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function writeCreateDraft(key: string, data: CreateDraftData, expectedRevision?: string, completed = false) {
  const db = await openDraftDatabase();
  const draft: CreateDraft = { ...data, key, revision: crypto.randomUUID(), completed };
  try {
    return await new Promise<CreateDraft>((resolve, reject) => {
      const transaction = db.transaction(collection, 'readwrite');
      const drafts = transaction.objectStore(collection);
      let conflict = false;
      const request = drafts.get(key);
      request.onsuccess = () => {
        const current = request.result as CreateDraft | undefined;
        if ((current?.completed ? undefined : current?.revision) !== expectedRevision) {
          conflict = true;
          transaction.abort();
          return;
        }
        drafts.put(draft);
      };
      transaction.oncomplete = () => resolve(draft);
      transaction.onabort = () => reject(new Error(conflict
        ? 'A draft was saved or updated in another window. Return to Packages & Pricing and resume the latest draft.'
        : 'Draft storage is unavailable. Keep this page open and try again.'));
    });
  } finally {
    db.close();
  }
}

/** Remove only the revision the user confirmed, even if another tab saves to the same key. */
export async function discardCreateDraft(key: string, expectedRevision: string) {
  const db = await openDraftDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(collection, 'readwrite');
      const drafts = transaction.objectStore(collection);
      let changed = false;
      const request = drafts.get(key);
      request.onsuccess = () => {
        const current = request.result as CreateDraft | undefined;
        if (!current || current.completed) return;
        if (current.revision !== expectedRevision) {
          changed = true;
          transaction.abort();
          return;
        }
        drafts.delete(key);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(new Error(changed
        ? 'This draft changed in another tab. Review it before discarding.'
        : 'This draft could not be discarded. Try again.'));
    });
  } finally {
    db.close();
  }
}
