"use client";

import { useEffect, useRef, useState } from "react";
import { AccountSecurityPanel } from "./account-security-panel";
import { useAccountSecurity } from "./account-security-context";
import { useFeePlans } from "./fee-plan-context";
import type { MarketCode } from "./markets";
import {
  AccountSetupFields, accountSetupPayload, emptyAccountSetup, resetAccountSetupSelection,
} from "./store-account-setup-fields";
import "./store-projects.css";

type Company = { name: string | null; needsConfirmation: boolean; market: MarketCode; projectVersion: string; accountVersion: string };

export function DeferredStoreBilling({ store, onClose, onSaved }: {
  store: { id: string; name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const security = useAccountSecurity();
  const { lockLocal } = security;
  const unlocked = !security.enabled || security.phase === "unlocked";
  const { plans } = useFeePlans();
  const [company, setCompany] = useState<Company | null>(null);
  const [draft, setDraft] = useState(emptyAccountSetup);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retryRead, setRetryRead] = useState(0);
  const requestId = useRef<{ body: string; id: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => trigger?.focus();
  }, []);

  useEffect(() => {
    setCompany(null);
    setDraft(emptyAccountSetup());
    setError("");
    if (!unlocked) return;
    const controller = new AbortController();
    void fetch(`/api/admin/storefronts/billing?storeId=${encodeURIComponent(store.id)}`, {
      cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 423) { lockLocal(); return; }
      if (!response.ok || !result.company) throw Error(result.error ?? "Unable to load billing setup.");
      const next = result.company as Company;
      setCompany(next);
      setDraft({ ...resetAccountSetupSelection(emptyAccountSetup(), next.market), legalEntity: next.name ?? "" });
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load billing setup.");
    });
    return () => controller.abort();
  }, [unlocked, store.id, retryRead, lockLocal]);

  async function save() {
    if (!company || !unlocked || saving) return;
    setError("");
    let body;
    try {
      body = { storeId: store.id, market: company.market, projectVersion: company.projectVersion,
        accountVersion: company.accountVersion, setup: accountSetupPayload(draft, company.market, plans) };
    } catch (error) {
      setError(error instanceof Error ? error.message : "Review the billing settings.");
      return;
    }
    const serialized = JSON.stringify(body);
    if (requestId.current?.body !== serialized) requestId.current = { body: serialized, id: crypto.randomUUID() };
    setSaving(true);
    try {
      const response = await fetch("/api/admin/storefronts/billing", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, requestId: requestId.current.id }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 423) { lockLocal(); return; }
      if (!response.ok || !result?.saved) throw Error(result?.error ?? "The save could not be confirmed. Try again.");
      onSaved();
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The save could not be confirmed. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog className="store-status-dialog store-project-dialog" ref={dialog} aria-labelledby="deferred-billing-title"
      onCancel={event=>{event.preventDefault();if(!saving)onClose();}}>
      <div className="store-project-editor">
        <div className="access-editor-head">
          <div><h3 id="deferred-billing-title">Set up billing</h3><p>{store.name}</p></div>
          <button type="button" aria-label="Close billing setup" disabled={saving} onClick={onClose}>×</button>
        </div>
        {!unlocked && <AccountSecurityPanel />}
        {unlocked && !company && !error && <p role="status">Loading billing setup…</p>}
        {unlocked && company && <form onSubmit={event=>{event.preventDefault();void save();}}>
          {company.needsConfirmation &&
            <p className="store-access-note">This project has different registered names on file. Confirm the company to use for new markets.</p>}
          <AccountSetupFields draft={draft} market={company.market} projectCompany={{ readOnly: company.name !== null }}
            update={patch=>setDraft(current=>({ ...current, ...patch }))} />
          <div className="project-editor-actions">
            <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>{saving ? "Saving…" : "Save billing setup"}</button>
          </div>
        </form>}
        {error && <p className="store-form-error" role="alert">{error}</p>}
        {unlocked && !company && error && <button type="button" onClick={()=>setRetryRead(count=>count+1)}>Retry</button>}
      </div>
    </dialog>
  );
}
