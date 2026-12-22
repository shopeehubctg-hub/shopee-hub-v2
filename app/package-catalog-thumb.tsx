"use client";

/* eslint-disable @next/next/no-img-element -- Keep the browser on the authenticated image proxy. */

import { useEffect, useRef, useState } from "react";
import type { MarketCode } from "./markets";

export function PackageCatalogThumb({ packageId, version, market, canOpenFolder }: {
  packageId?: string; version: number; market?: MarketCode; canOpenFolder?: boolean;
}) {
  const src = packageId && (market === "MY" || market === "SG") ? "/api/packages/images?" + new URLSearchParams({
    thumbnail: packageId, version: String(version), market,
  }) : "";
  const [failedSrc, setFailedSrc] = useState("");
  const [loadedSrc, setLoadedSrc] = useState("");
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
  return <span className="package-catalog-photo">
    <span ref={tile} className="package-catalog-thumbnail" aria-hidden="true">
      {showImage
        ? <img alt="" src={src} width={56} height={56} loading="lazy" decoding="async"
          onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)}/>
        : <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35">
          <path d="M4 8 12 4l8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4m-8 4v8m-4-14 8 4"/>
        </svg>}
    </span>
    {canOpenFolder && showImage && loadedSrc === src && <a className="package-catalog-drive" href={src + "&open=drive"} target="_blank"
      rel="noopener noreferrer" title="Open upload folder in Google Drive" aria-label="Open upload folder in Google Drive (new tab)">
      <span aria-hidden="true">↗</span>
    </a>}
  </span>;
}
