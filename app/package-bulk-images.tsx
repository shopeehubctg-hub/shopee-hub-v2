"use client";

import { useState } from "react";
import { packageImageIssue } from "./package-image-validation";
import {
  bulkImageIdentity, imageListingKey, packageImageSlotTarget, type PackageImageKind, type PackageImageSlot,
} from "./package-image-markets";

export type BulkImageTarget = { id: string; name: string; skus: string[]; markets: readonly string[] };
export type BulkImageAssignment = { key: string; targetId: string; file: File; slot: PackageImageSlot; listingSku?: string };
const controlStyle = {
  width: "100%", minWidth: 0, padding: "8px 10px", border: "1px solid #d8e0e9",
  background: "#fff", borderRadius: 7, minHeight: 38,
} as const;
const controlLabel = { display: "grid", gap: 5, alignContent: "start", fontWeight: 650 } as const;

type Selection = {
  key: string; file: File; targetId: string; slot: PackageImageSlot; identifier: string;
  message?: string; issue?: string;
};

function targetSlot(slot: PackageImageSlot, target: BulkImageTarget): PackageImageSlot | null {
  if (slot.startsWith("sg-") && target.markets.includes("SG") && !target.markets.includes("MY")) {
    return slot.endsWith("main") ? "main" : "package";
  }
  return packageImageSlotTarget(slot, target.markets) ? slot : null;
}

export function PackageBulkImages({ targets, disabled, allowLegacyName = false, confirmLabel = "Apply images",
  onPendingChange, onConfirm }: {
  targets: readonly BulkImageTarget[];
  disabled?: boolean;
  allowLegacyName?: boolean;
  confirmLabel?: string;
  onPendingChange?: (pending: boolean) => void;
  onConfirm: (entries: BulkImageAssignment[]) => Promise<{completed: string[]; issues?: string[]}> | {completed:string[]; issues?: string[]};
}) {
  const [kind, setKind] = useState<PackageImageKind>("package");
  const [sgOnly, setSgOnly] = useState(false);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const byId = new Map(targets.map(target => [target.id, target]));
  const assignments = selections.flatMap(selection => {
    const target = byId.get(selection.targetId);
    const slot = target && targetSlot(selection.slot, target);
    if (!target || !slot || selection.issue) return [];
    const listingSku = target.skus.find(sku => imageListingKey(sku) === imageListingKey(selection.identifier));
    return [{key: selection.key, targetId: target.id, file: selection.file, slot, listingSku}];
  });
  const duplicateKeys = new Set<string>();
  const seen = new Set<string>();
  for (const row of assignments) {
    const id = row.targetId + ":" + row.slot;
    if (seen.has(id)) duplicateKeys.add(id);
    seen.add(id);
  }

  async function addFiles(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setIssues([]);
    onPendingChange?.(true);
    const incoming: Selection[] = [];
    try {
      for (const file of files) {
        const issue = await packageImageIssue(file).catch(() => "The image could not be read.");
        const info = bulkImageIdentity(file.name, kind, sgOnly);
        const eligible = targets.filter(target => targetSlot(info.slot,target));
        const key = imageListingKey(info.identifier);
        let matches = key ? eligible.filter(target => target.skus.some(sku => imageListingKey(sku) === key)) : eligible;
        if (key && !matches.length && info.legacy && allowLegacyName) {
          matches = eligible.filter(target => imageListingKey(target.name) === key);
        }
        incoming.push({
          key: crypto.randomUUID(), file, slot: info.slot, identifier: info.identifier, issue,
          targetId: !issue && matches.length === 1 ? matches[0].id : "",
          message: matches.length > 1 ? (info.datedMain ? "Choose the package for this main image." : "Several packages match this SKU.")
            : !matches.length ? "Choose a package for this image." : undefined,
        });
      }
      setSelections(current => [...current, ...incoming]);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!assignments.length || assignments.length !== selections.length || duplicateKeys.size || busy) return;
    setBusy(true);
    setIssues([]);
    try {
      const result = await onConfirm(assignments);
      const completed = new Set(result.completed);
      const pending = selections.filter(selection => !completed.has(selection.key));
      setSelections(pending);
      setDone(current => current + completed.size);
      setIssues(result.issues ?? []);
      onPendingChange?.(pending.length > 0);
    } catch {
      setIssues(["The batch could not complete. Retry the pending images."]);
    } finally {
      setBusy(false);
    }
  }

  return <fieldset className="batch-panel" style={{minWidth:0,margin:0,border:"1px solid #dce4eb",borderRadius:12,padding:16,background:"#fff"}} disabled={disabled || busy}>
    <legend style={{fontWeight:750,paddingInline:4}}>Bulk Upload Images</legend>
    <p><small>Use the Listing SKU for package images (SS01.jpg) or a date plus MAIN (2026-11-30 MAIN.jpg). Square · Under 2 MB.</small></p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%, 185px),1fr))",gap:12}}>
      <label style={controlLabel}>Image type
        <select style={controlStyle} value={kind} onChange={event => setKind(event.currentTarget.value as PackageImageKind)}>
          <option value="package">Package image</option><option value="main">Main image</option>
        </select>
      </label>
      {targets.some(target => target.markets.includes("SG")) && <label style={controlLabel}>Image market
        <select style={controlStyle} value={sgOnly ? "SG" : "shared"} onChange={event => setSgOnly(event.currentTarget.value === "SG")}>
          <option value="shared">Default (shared for MY and SG)</option><option value="SG">SG only</option>
        </select>
      </label>}
      <label style={controlLabel}>Select images
        <input type="file" style={controlStyle} multiple accept="image/jpeg,image/png,image/webp" onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void addFiles(files);
        }} />
      </label>
    </div>
    {busy && <p role="status">Processing images…</p>}
    {done > 0 && <p role="status">{done} {done === 1 ? "image confirmed" : "images confirmed"}</p>}
    {!!issues.length && <div role="alert" className="package-image-error">
      <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
    </div>}
    {!!selections.length && <>
      <p role="status">{assignments.length} matched · {selections.length - assignments.length} need review</p>
      {duplicateKeys.size > 0 && <p role="alert" className="package-image-error">Keep one image for each package, type and market.</p>}
      <ul style={{listStyle:"none",padding:0,display:"grid",gap:8,maxHeight:320,overflow:"auto"}}>
        {selections.map(selection => <li key={selection.key} style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
          <span style={{overflowWrap:"anywhere"}}>{selection.file.name}</span>
          {!selection.issue && <label>
            <select style={controlStyle} aria-label={"Package for " + selection.file.name} value={selection.targetId} onChange={event => {
              const targetId = event.currentTarget.value;
              setSelections(current => current.map(row => row.key === selection.key ? {...row,targetId} : row));
            }}>
              <option value="">Choose package</option>
              {targets.filter(target => targetSlot(selection.slot,target)).map(target =>
                <option key={target.id} value={target.id}>{target.name}{target.skus[0] ? " · " + target.skus[0] : ""}</option>)}
            </select>
          </label>}
          <small>{selection.slot.startsWith("sg-") ? "SG " : ""}{selection.slot.endsWith("main") ? "Main image" : "Package image"}</small>
          {(selection.issue || (!selection.targetId && selection.message)) &&
            <small role={selection.issue ? "alert" : undefined}>{selection.issue || selection.message}</small>}
          <button className="batch-secondary" type="button" aria-label={"Skip " + selection.file.name} onClick={() => {
            const remaining = selections.filter(row => row.key !== selection.key);
            setSelections(remaining);
            onPendingChange?.(remaining.length > 0);
          }}>Skip</button>
        </li>)}
      </ul>
      <button className="batch-primary" type="button" disabled={assignments.length !== selections.length || !!duplicateKeys.size}
        onClick={() => void confirm()}>{confirmLabel}</button>
    </>}
  </fieldset>;
}
