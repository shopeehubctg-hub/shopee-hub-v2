"use client";

import { useEffect, useId, useRef, useState } from "react";
import "./portal-sign-out.css";

export function PortalSignOut({ account }: { account?: { email: string; access: string } } = {}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const disclosure = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !disclosure.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  async function signOut() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch("/api/auth/session", { method: "DELETE" });
      if (!response.ok && response.status !== 401) throw new Error("Sign-out failed");
      window.location.replace("/login");
    } catch {
      setError(true);
      setPending(false);
    }
  }

  const action = <>
    <button type="button" className="portal-sign-out-action" onClick={signOut} disabled={pending}>
      {pending ? "Signing out…" : "Sign out"}
    </button>
    {error && <p className="portal-sign-out-error" role="alert">Could not sign out. Try again.</p>}
  </>;

  if (!account) return <div className="portal-sign-out">{action}</div>;

  return <div className="portal-account" ref={disclosure}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
    <button type="button" className="portal-account-trigger" ref={trigger}
      aria-label={`Account menu for ${account.email}`} aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen(value => !value)}>
      <span className="portal-account-avatar" aria-hidden="true">{account.email.charAt(0).toUpperCase()}</span>
      <span className="portal-account-trigger-text"><strong>{account.email}</strong><small>{account.access}</small></span>
      <span className="portal-account-chevron" aria-hidden="true" />
    </button>
    <div className="portal-account-panel" id={panelId} hidden={!open}>
      <div className="portal-account-identity"><strong>{account.email}</strong><small>{account.access}</small></div>
      {action}
    </div>
  </div>;
}
