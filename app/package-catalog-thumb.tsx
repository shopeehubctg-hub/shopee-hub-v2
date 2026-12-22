"use client";

/* eslint-disable @next/next/no-img-element -- Keep the browser on the authenticated image proxy. */

import { useEffect, useRef, useState } from "react";
import type { MarketCode } from "./markets";

export function PackageCatalogThumb({ packageId, version, market, name, canOpenFolder }: {
  packageId?: string; version: number; market?: MarketCode; name: string; canOpenFolder?: boolean;
}) {
  const src = packageId && (market === "MY" || market === "SG") ? "/api/packages/images?" + new URLSearchParams({
    thumbnail: packageId, version: String(version), market,
  }) : "";
  const [failedSrc, setFailedSrc] = useState("");
  const [loadedSrc, setLoadedSrc] = useState("");
  const [preview, setPreview] = useState<{ src: string; name: string } | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible,setVisible] = useState(false);
  const tile = useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    if (!src || visible || !tile.current) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = setTimeout(() => setVisible(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(([entry])=>{
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    });
    observer.observe(tile.current);
    return ()=>observer.disconnect();
  },[src,visible]);
  const showImage = visible && src && failedSrc !== src;
  return <>
    <span className="package-catalog-photo">
      <span ref={tile} className="package-catalog-thumbnail">
        {showImage ? <button type="button" aria-label={`Enlarge image for ${name}`} aria-haspopup="dialog"
          disabled={loadedSrc !== src} onClick={() => {
            setPreview({ src, name });
            setPreviewFailed(false);
            dialog.current?.showModal();
          }}>
          <img alt="" src={src} width={56} height={56} loading="lazy" decoding="async"
            onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)}/>
        </button> : <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35">
          <path d="M4 8 12 4l8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4m-8 4v8m-4-14 8 4"/>
        </svg>}
      </span>
      {canOpenFolder && showImage && loadedSrc === src && <a className="package-catalog-drive" href={src + "&open=drive"} target="_blank"
        rel="noopener noreferrer" title="Open upload folder in Google Drive" aria-label="Open upload folder in Google Drive (new tab)">
        <span aria-hidden="true">↗</span>
      </a>}
    </span>
    {showImage && <dialog ref={dialog} className="package-image-preview" aria-label={`Package image for ${preview?.name ?? name}`}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      onClose={() => setPreview(null)}>
      <header>
        <strong>{preview?.name}</strong>
        <button type="button" aria-label="Close image preview" onClick={() => dialog.current?.close()}>×</button>
      </header>
      {preview && (previewFailed ? <p role="status">Could not load the package image.</p>
        : <img src={preview.src} alt={preview.name} onError={() => setPreviewFailed(true)}/>)}
    </dialog>}
  </>;
}
