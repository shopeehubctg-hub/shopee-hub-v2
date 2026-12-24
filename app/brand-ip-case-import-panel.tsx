"use client";

import { useState } from "react";

export function BrandIpCaseImport({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();

  async function submit() {
    if (!file || busy) return;
    if (file.size > 180000) {
      setFeedback({ message: "Choose a case status file smaller than 180 KB.", error: true });
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/brand-ip-case-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await file.text(),
      });
      const result = await response.json();
      if (!response.ok || typeof result.saved !== "number" || typeof result.unchanged !== "number")
        throw Error(result.error ?? "Case statuses could not be imported.");
      setFeedback({ message: `${result.saved} cases saved. ${result.unchanged} unchanged.` });
      onSaved();
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Case statuses could not be imported.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="protection-export" aria-expanded={open} aria-controls="brand-ip-case-import"
      onClick={() => setOpen(value => !value)}>Import Case Status</button>
    {open && <section id="brand-ip-case-import" className="card protection-bulk-toolbar" aria-label="Import Brand IP case status">
      <label>Case status JSON <input aria-label="Case status JSON" type="file" accept=".json,application/json"
        disabled={busy} onChange={event => { setFile(event.target.files?.[0]); setFeedback(undefined); }}/></label>
      <button type="button" className="protection-export" disabled={!file || busy}
        onClick={() => void submit()}>{busy ? "Importing…" : "Import cases"}</button>
      {feedback && <span role={feedback.error ? "alert" : "status"}>{feedback.message}</span>}
    </section>}
  </>;
}
