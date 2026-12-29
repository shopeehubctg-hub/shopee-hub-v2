"use client";

import { useEffect, useRef, useState } from "react";
import { packageImageAccept, packageImageIssue } from "./package-image-validation";

import { packageImageSlotTarget, type PackageImageMarket, type PackageImageSlot } from "./package-image-markets";

export type { PackageImageKind } from "./package-image-markets";
export type PackageImageSelection = Partial<Record<PackageImageSlot, File>>;
export type PackageImageValidation = "checking" | "rejected" | undefined;

function ImageField({ label, file, savedImage, disabled, compact = false, onChange, onValidationChange }: {
  label: string;
  compact?: boolean;
  file?: File;
  savedImage?: string;
  disabled: boolean;
  onChange: (file?: File) => void;
  onValidationChange?: (state: PackageImageValidation) => void;
}) {
  const [preview, setPreview] = useState("");
  const [loadedSavedImage, setLoadedSavedImage] = useState("");
  const [issue, setIssue] = useState("");
  const [checking, setChecking] = useState(false);
  const selection = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { selection.current++; }, []);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    setIssue("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!file && !checking && inputRef.current) inputRef.current.value = "";
  }, [file, checking]);

  function clearSelection() {
    selection.current++;
    if (inputRef.current) inputRef.current.value = "";
    setIssue("");
    setChecking(false);
    onChange();
    onValidationChange?.(undefined);
  }

  return <div className={compact ? "package-image-quick" : undefined} style={compact ? undefined : { display: "grid", gap: 6, alignContent: "start" }}>
    {compact && preview && <img src={preview} alt={label + " preview"} width={48} height={48} />}
    <label className={compact ? "package-image-pick" : undefined} style={compact ? undefined : { display: "grid", gap: 6 }}>
      <span>{compact ? (file ? "Replace image" : "Upload") : label}</span>
      <input ref={inputRef} type="file" accept={packageImageAccept}
        aria-label={compact ? `${file ? "Replace" : "Upload"} ${label}` : undefined}
        aria-invalid={!!issue} disabled={disabled}
        onChange={async event => {
          const candidate = event.currentTarget.files?.[0];
          if (!candidate) return;
          const attempt = ++selection.current;
          onChange();
          setIssue("");
          setChecking(true);
          onValidationChange?.("checking");
          const error = await packageImageIssue(candidate).catch(() => "The image could not be read.");
          if (attempt !== selection.current) return;
          setChecking(false);
          if (error) {
            setIssue(error);
            onValidationChange?.("rejected");
            return;
          }
          onChange(candidate);
          onValidationChange?.(undefined);
        }} />
    </label>
    {checking && <small role="status">Checking image…</small>}
    {file && <small style={{ overflowWrap: "anywhere" }}>{compact ? file.name : `Ready to upload: ${file.name}`}</small>}
    {issue && <p className="package-image-error" role="alert"><strong>Image rejected.</strong> {issue}</p>}
    {!compact && preview && <img src={preview} alt={label + " preview"} width={80} height={80} style={{ objectFit: "contain" }} />}
    {savedImage && !file && <div hidden={loadedSavedImage !== savedImage}>
      <img key={savedImage} src={savedImage} alt={`Current ${label.replace(" (optional)", "").toLowerCase()}`}
        width={80} height={80} style={{ objectFit: "contain" }}
        onLoad={() => setLoadedSavedImage(savedImage)} onError={() => setLoadedSavedImage("")} />
      <small>Current image</small>
    </div>}
    {(file || issue || checking) && <button className="secondary" type="button" disabled={disabled}
      aria-label={`Clear ${label.toLowerCase()} selection`} onClick={clearSelection}>Clear selection</button>}
  </div>;
}

export function PackageImageFields({ images, onChange, onValidationChange, markets, savedVersion, pending = [],
  mizino, project, onProjectChange, disabled, projectLocked = false, packageRequired = false, compact = false }: {
  images: PackageImageSelection;
  onChange: (slot: PackageImageSlot, file?: File) => void;
  onValidationChange?: (slot: PackageImageSlot, state: PackageImageValidation) => void;
  markets: readonly PackageImageMarket[];
  savedVersion?: { packageId: string; version: number };
  pending?: readonly PackageImageSlot[];
  mizino: boolean;
  project: string;
  onProjectChange: (project: string) => void;
  projectLocked?: boolean;
  packageRequired?: boolean;
  compact?: boolean;
  disabled: boolean;
}) {
  const [separateSG, setSeparateSG] = useState(false);
  const both = markets.length === 2;
  const pendingSG = pending.includes("sg-main") || pending.includes("sg-package");
  const split = both && (separateSG || pendingSG || Boolean(images["sg-main"] || images["sg-package"]));
  const imageField = (slot: PackageImageSlot, label: string, quick = false) => {
    const target = packageImageSlotTarget(slot, markets);
    const savedImage = savedVersion && target ? "/api/packages/images?" + new URLSearchParams({
      thumbnail: savedVersion.packageId, version: String(savedVersion.version), ...target,
    }) : undefined;
    return <ImageField label={label} file={images[slot]} savedImage={savedImage} disabled={disabled} compact={quick}
      onChange={file => onChange(slot, file)} onValidationChange={state => onValidationChange?.(slot, state)} />;
  };

  const options = <>
    <p><small>JPG or PNG · Square (1:1) · Under 2 MB each · <a href="/drive-privacy.html" target="_blank" rel="noopener noreferrer">Drive privacy notice</a></small></p>
    {mizino && <label>Project
      <select disabled={projectLocked} value={project} onChange={event => onProjectChange(event.currentTarget.value)}>
        <option value="">Select project</option>
        <option>Mizino Placenta</option>
        <option>Mizino SlimPro</option>
      </select>
    </label>}
    {both && <div style={{ marginBlock: 10 }}>
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" style={{ width: 16, height: 16, minWidth: 16, minHeight: 16, flex: "0 0 16px", padding: 0, margin: 0 }}
          checked={split} disabled={pendingSG} onChange={event => {
        const enabled = event.currentTarget.checked;
        setSeparateSG(enabled);
        if (!enabled) {
          onChange("sg-main");
          onChange("sg-package");
          onValidationChange?.("sg-main", undefined);
          onValidationChange?.("sg-package", undefined);
        }
      }} /> Use different images for SG</label>
      <p><small>{savedVersion ? "Open the SG fields to view or replace separate SG images."
        : split ? "Add only the SG images that differ. Empty SG slots use the shared images."
        : "Upload once for both MY and SG."}</small></p>
    </div>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
      {imageField("main", split ? "MY main image (optional)" : "Main image (optional)")}
      {!compact && imageField("package", (split ? "MY package image" : "Package image") + (packageRequired ? " (required)" : ""))}
    </div>
    {split && <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 14 }}>
      {imageField("sg-main", "SG main image")}
      {imageField("sg-package", "SG package image")}
    </div>}
  </>;
  return <fieldset className={compact ? "package-image-quick-fields" : undefined} disabled={disabled}>
    {!compact&&<legend>Package Images</legend>}
    {compact&&imageField("package","package image",true)}
    {compact&&!mizino?<details className="package-image-options" open={pendingSG||undefined}>
      <summary>Optional images{images.main||images["sg-main"]||images["sg-package"]?" · Added":""}</summary>{options}
    </details>:options}
  </fieldset>;
}
