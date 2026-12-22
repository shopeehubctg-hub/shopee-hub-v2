"use client";

import { useEffect, useRef, useState } from "react";
import "./package-bulk-images.css";
import { packageImageAccept, packageImageIssue } from "./package-image-validation";
import {
  bulkImageIdentity, imageListingKey, matchNamedPackageImage, packageImageSlotTarget, type PackageImageKind, type PackageImageSlot,
} from "./package-image-markets";

export type BulkImageTarget = { id: string; name: string; skus: string[]; markets: readonly string[] };
export type BulkImageAssignment = { key: string; targetId: string; file: File; slot: PackageImageSlot; listingSku?: string };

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

export function PackageBulkImages({ targets, disabled, allowLegacyName = false, uploadImmediately = false,
  onPendingChange, onConfirm }: {
  targets: readonly BulkImageTarget[];
  disabled?: boolean;
  allowLegacyName?: boolean;
  uploadImmediately?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onConfirm: (entries: BulkImageAssignment[]) => Promise<{completed: string[]; issues?: string[]}> | {completed:string[]; issues?: string[]};
}) {
  const [kind, setKind] = useState<PackageImageKind>("package");
  const [sgOnly, setSgOnly] = useState(false);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const saving = useRef(false);
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  const currentConfirm = useRef(onConfirm);
  currentConfirm.current = onConfirm;
  const byId = new Map(targets.map(target => [target.id, target]));
  function resolve(rows: Selection[]) {
    const entries = rows.flatMap(selection => {
      const target = byId.get(selection.targetId);
      const slot = target && targetSlot(selection.slot, target);
      if (!target || !slot || selection.issue) return [];
      const listingSku = target.skus.find(sku => imageListingKey(sku) === imageListingKey(selection.identifier))
        ?? (slot.endsWith("package") ? matchNamedPackageImage(selection.file.name, target.name, target.skus)?.sku : undefined);
      return [{key: selection.key, targetId: target.id, file: selection.file, slot, listingSku}];
    });
    const duplicates = new Set<string>();
    const seen = new Set<string>();
    for (const entry of entries) {
      const slotKey = entry.targetId + ":" + entry.slot;
      if (seen.has(slotKey)) duplicates.add(slotKey);
      seen.add(slotKey);
    }
    return { entries, duplicates };
  }
  const { entries: assignments, duplicates: duplicateKeys } = resolve(selections);

  async function attach(rows: Selection[], entries: BulkImageAssignment[]) {
    if (!entries.length) {
      setSelections(rows);
      onPendingChange?.(rows.length > 0);
      return;
    }
    try {
      const result = await currentConfirm.current(entries);
      const completed = new Set(result.completed);
      const pending = rows.filter(row => !completed.has(row.key));
      setSelections(pending);
      setDone(count => count + completed.size);
      setIssues(result.issues ?? []);
      onPendingChange?.(pending.length > 0);
    } catch {
      setSelections(rows);
      setIssues(["The images could not be added. Select or skip the pending files to continue."]);
      onPendingChange?.(rows.length > 0);
    }
  }

  function attachMatched(rows: Selection[]) {
    const { entries, duplicates } = resolve(rows);
    return attach(rows, entries.filter(entry => !duplicates.has(entry.targetId + ":" + entry.slot)));
  }

  async function addFiles(files: File[]) {
    if (!files.length || saving.current) return;
    saving.current = true;
    setBusy(true);
    setIssues([]);
    onPendingChange?.(true);
    const incoming: Selection[] = [];
    try {
      for (const file of files) {
        const issue = await packageImageIssue(file).catch(() => "The image could not be read.");
        const info = bulkImageIdentity(file.name, kind, sgOnly);
        let slot = info.slot;
        const eligible = targets.filter(target => targetSlot(info.slot,target));
        const key = imageListingKey(info.identifier);
        let matches = key ? eligible.filter(target => target.skus.some(sku => imageListingKey(sku) === key)) : eligible;
        if (key && !matches.length && info.legacy && allowLegacyName) {
          matches = eligible.filter(target => imageListingKey(target.name) === key);
        }
        if (!matches.length && key && slot.endsWith("package")) {
          const namedTargets = targets.flatMap(target => {
            const named = matchNamedPackageImage(file.name, target.name, target.skus);
            const namedSlot = sgOnly ? "sg-package" : named?.slot;
            return named && namedSlot && targetSlot(namedSlot, target) ? [{ target, slot: namedSlot }] : [];
          });
          if (namedTargets.length) {
            slot = namedTargets[0].slot;
            matches = namedTargets.map(({ target }) => target);
          }
        }
        incoming.push({
          key: crypto.randomUUID(), file, slot, identifier: info.identifier, issue,
          targetId: !issue && matches.length === 1 ? matches[0].id : "",
          message: matches.length > 1 ? (slot.endsWith("main") && !key ? "Choose the package for this main image." : "Several packages match this SKU.")
            : !matches.length ? "No package SKU matches this filename." : undefined,
        });
      }
      const next = [...selections, ...incoming];
      if (uploadImmediately) setSelections(next);
      else await attachMatched(next);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function confirm() {
    if (!assignments.length || assignments.length !== selections.length || duplicateKeys.size || saving.current) return;
    saving.current = true;
    setBusy(true);
    setIssues([]);
    try {
      await attach(selections, assignments);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const supportsSg = targets.some(target => target.markets.includes("SG"));
  const needsReview = selections.length - assignments.length;
  const canConfirm = selections.length > 0 && needsReview === 0 && duplicateKeys.size === 0;
  const countLabel = selections.length === 1 ? "1 image" : selections.length + " images";

  async function updateSelections(rows: Selection[]) {
    if (saving.current) return;
    if (uploadImmediately) {
      setSelections(rows);
      onPendingChange?.(rows.length > 0);
      return;
    }
    saving.current = true;
    setBusy(true);
    onPendingChange?.(true);
    try {
      await attachMatched(rows);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function setPackage(key: string, targetId: string) {
    void updateSelections(selections.map(row => row.key === key ? {...row, targetId} : row));
  }

  function skipImage(key: string) {
    void updateSelections(selections.filter(row => row.key !== key));
  }

  return <fieldset className="bulk-images" disabled={disabled || busy}>
    <legend>{uploadImmediately ? "Bulk Upload Images" : "Upload images"}</legend>
    <div className={`bulk-images-start${uploadImmediately ? "" : " bulk-images-drop"}${dragging ? " is-dragging" : ""}`}
      onDragOver={event => {
        if (uploadImmediately || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled || busy ? "none" : "copy";
        setDragging(!disabled && !busy);
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={event => {
        if (uploadImmediately || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(false);
        if (!disabled && !busy) void addFiles(Array.from(event.dataTransfer.files));
      }}>
      <label className="bulk-images-pick">
        {selections.length ? "Choose more images" : "Choose images"}
        <input type="file" multiple accept={packageImageAccept} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void addFiles(files);
        }} />
      </label>
      <div className="bulk-images-help">
        <p>{uploadImmediately ? "Choose several photos at once." : "Drop photos here or choose files."} Match by Listing SKU, e.g. <b>SS01.jpg</b>.</p>
        <small>JPG or PNG · Square (1:1) · Under 2 MB each</small>
      </div>
    </div>
    <details className="bulk-images-options">
      <summary>Image options <span>{kind === "package" ? "Package images" : "Main images"}{supportsSg && (sgOnly ? " · SG only" : " · Shared for MY / SG")}</span></summary>
      <div className="bulk-images-option-fields">
        <label>Image type
          <select value={kind} onChange={event => setKind(event.currentTarget.value as PackageImageKind)}>
            <option value="package">Package image</option>
            <option value="main">Main image (optional)</option>
          </select>
        </label>
        {supportsSg && <label>Image market
          <select value={sgOnly ? "SG" : "shared"} onChange={event => setSgOnly(event.currentTarget.value === "SG")}>
            <option value="shared">Shared for MY and SG</option>
            <option value="SG">SG only</option>
          </select>
        </label>}
      </div>
      <p>Name a main image <b>MAIN.jpg</b>. We add the upload date in Drive. If several packages are listed, choose which one it belongs to.</p>
    </details>
    {busy && <p role="status">Processing images…</p>}
    {done > 0 && <p role="status" className="bulk-images-done">
      {done} {done === 1 ? "image" : "images"} {uploadImmediately ? "uploaded." : "matched. Uploads when you create the packages."}
    </p>}
    {!!issues.length && <div role="alert" className="package-image-error">
      <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
    </div>}
    {!!selections.length && <div className="bulk-images-review">
      <p role="status"><b>{countLabel} selected</b> · {needsReview || duplicateKeys.size || issues.length ? "Needs attention" : "All matched"}</p>
      <ul className="bulk-images-list">
        {selections.map(selection => {
          const target = byId.get(selection.targetId);
          const slot = target && targetSlot(selection.slot, target);
          const matchedTarget = slot && !selection.issue ? target : undefined;
          const duplicate = matchedTarget && duplicateKeys.has(matchedTarget.id + ":" + slot);
          const sku = matchedTarget?.skus.find(value => imageListingKey(value) === imageListingKey(selection.identifier)) ?? matchedTarget?.skus[0];
          const choosePackage = <select aria-label={"Package for " + selection.file.name} value={matchedTarget?.id ?? ""} onChange={event => {
            setPackage(selection.key, event.currentTarget.value);
          }}>
            <option value="">Choose package</option>
            {targets.filter(candidate => targetSlot(selection.slot, candidate)).map(candidate =>
              <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.skus[0] ? " · " + candidate.skus[0] : ""}</option>)}
          </select>;
          return <li key={selection.key}>
            <div className="bulk-images-file">
              <b>{selection.file.name}</b>
              <small>{selection.slot.startsWith("sg-") ? "SG only · " : ""}{selection.slot.endsWith("main") ? "Main image" : "Package image"}</small>
              {matchedTarget && <span>{matchedTarget.name}{sku ? " · " + sku : ""}</span>}
              {duplicate && <small role="alert" className="bulk-images-warning">More than one image uses this slot. Skip one or choose a different package.</small>}
              {selection.issue && <small role="alert" className="bulk-images-warning">{selection.issue}</small>}
              {!matchedTarget && !selection.issue && <>
                {selection.message && <small className="bulk-images-warning">{selection.message}</small>}
                {choosePackage}
              </>}
            </div>
            <div className="bulk-images-row-actions">
              {matchedTarget && <details><summary>Change package</summary>{choosePackage}</details>}
              <button className="bulk-images-skip" type="button" aria-label={"Skip " + selection.file.name}
                onClick={() => skipImage(selection.key)}>Skip</button>
            </div>
          </li>;
        })}
      </ul>
      {uploadImmediately && <button className="bulk-images-confirm" type="button" disabled={!canConfirm}
        onClick={() => void confirm()}>Upload {countLabel}</button>}
    </div>}
  </fieldset>;
}
