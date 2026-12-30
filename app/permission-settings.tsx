"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {StoreProjectEditor} from "./store-project-editor";
import "./permission-settings-refined.css";
import { StoreStatusControl } from "./store-status-control";
import { StoreExchangeRateField } from "./store-exchange-rate-field";
import { MARKET_CODES, MARKET_CONFIG, marketFromPlatform, type MarketCode } from "./markets";
import { PORTAL_MODULES, CLIENT_DEFAULT_MODULES, OVERVIEW_LEADERBOARD_PERMISSION, OVERVIEW_STORE_SALES_PERMISSION, OVERVIEW_PAYMENT_GATEWAY_PERMISSION, OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION, OVERVIEW_SECTION_MODULES, RELEASABLE_PERMISSION_IDS, type OverviewSectionChanges, type PortalModuleId } from "./module-permissions";
import { malaysiaMonth } from "./store-account-setup-fields";
import { DeferredStoreBilling } from "./deferred-store-billing";

type Props = { staging?:boolean; accountSetupPreview?:boolean; initialEnabledModules: PortalModuleId[]; onStoreChanged?: () => void };
type Role = "customer" | "manager" | "superadmin";
type AdsTopUpOwner = "Client" | "Client Approval" | "Shopee Hub";
type ProjectLink = { project: string; href: string; driveLink?: string };
type StoreLinks = {
  projectLinks: ProjectLink[];
  storeGroupLink: string;
  googleDriveLink: string;
  adsTopUpOwner: AdsTopUpOwner | "";
};
type StoreDraft = StoreLinks & { name: string; market: MarketCode };
type Store = { id: string; name: string; serviceStatus?: "active"|"inactive"|"ended"; platform: string; bigseller_name?: string; accountUnit?: { rosterKey: string; legalEntity: string; billingEntity?: string | null; latestVersion: string } | null; accountUnitCount?: number; billingSetupPending?: boolean; projectId?: string | null; projectVersion?: string } & Partial<StoreLinks>;
const emptyStoreDraft = (): StoreDraft => ({ name: "", market: "MY", projectLinks: [], storeGroupLink: "", googleDriveLink: "", adsTopUpOwner: "" });

function projectLinkError(link: ProjectLink) {
  if (!link.project.trim() && !link.href.trim() && !link.driveLink?.trim()) return "";
  if (link.driveLink?.trim() && (!link.project.trim() || !link.href.trim())) return "Add a project name and Project Group Link to save this Drive Link.";
  if (!link.project.trim() || !link.href.trim()) return "Enter both a project name and Project Group Link.";
  return "";
}

function StoreLinkFields({ draft, update, idPrefix }: { draft: StoreDraft; update: (patch: Partial<StoreDraft>) => void; idPrefix: string }) {
  const updateProjectLink = (index: number, patch: Partial<ProjectLink>) => update({
    projectLinks: draft.projectLinks.map((link, position) => position === index ? { ...link, ...patch } : link),
  });
  return <>
    <fieldset className="store-link-fields">
      <legend>Project Group Links</legend>
      <p id={`${idPrefix}-project-limit`} className="store-access-note">Add one row per project, up to 20 ({draft.projectLinks.length}/20).</p>
      {draft.projectLinks.map((link, index) => {
        const error = projectLinkError(link);
        const errorId = `${idPrefix}-project-${index}-error`;
        return <div className="store-project-link" key={index}>
        <label>Project name<input maxLength={120} value={link.project} aria-invalid={!!error && !link.project.trim()} aria-describedby={error ? errorId : undefined} onChange={event => updateProjectLink(index, { project: event.target.value })} placeholder="Project name" /></label>
        <label>Project Group Link<input type="url" maxLength={2048} value={link.href} aria-invalid={!!error && !link.href.trim()} aria-describedby={error ? errorId : undefined} onChange={event => updateProjectLink(index, { href: event.target.value })} placeholder="https://…" /></label>
        <label className="store-project-drive">Project Google Drive Link (optional)<input type="url" maxLength={2048} value={link.driveLink ?? ""} onChange={event => updateProjectLink(index, { driveLink: event.target.value })} placeholder="https://…" /></label>
        <button type="button" className="edit-access" aria-label={`Remove project link ${index + 1}`} onClick={() => update({ projectLinks: draft.projectLinks.filter((_, position) => position !== index) })}>Remove</button>
        {error && <p id={errorId} className="store-field-error" role="alert">{error}</p>}
      </div>})}
      <button type="button" className="edit-access" disabled={draft.projectLinks.length >= 20} aria-describedby={`${idPrefix}-project-limit`} onClick={() => update({ projectLinks: [...draft.projectLinks, { project: "", href: "", driveLink: "" }] })}>+ Add project link</button>
    </fieldset>
    <label>Store Group Link<input type="url" maxLength={2048} value={draft.storeGroupLink} onChange={event => update({ storeGroupLink: event.target.value })} placeholder="https://…" /></label>
    <label>Store Google Drive Link (default)<input type="url" maxLength={2048} value={draft.googleDriveLink} onChange={event => update({ googleDriveLink: event.target.value })} placeholder="https://…" /></label>
    <label>Ads Top Up List<select value={draft.adsTopUpOwner} onChange={event => update({ adsTopUpOwner: event.target.value as StoreLinks["adsTopUpOwner"] })}>
      <option value="">Not set</option><option value="Client">Client</option><option value="Client Approval">Client Approval</option><option value="Shopee Hub">Shopee Hub</option>
    </select></label>
  </>;
}
type PortalUser = {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  moduleAccessMode: "role_default" | "custom";
  storeAccessMode: "all" | "selected";
  enabledModules: PortalModuleId[];
  storeIds: string[];
  createdAt: string;
  canManagePermissions: boolean;
  canOpenDashboardUpload?: boolean;
  canViewNotificationCenter?: boolean;
  voucherPerformanceOverride?: boolean|null;
  overviewSectionChanges?: OverviewSectionChanges;
  hasExplicitStoreHealth?: boolean;
  storeHealthSelection?: boolean;
  editable: boolean;
  permissionsVersion: number;
};
const STANDARD_CLIENT_MODULES: PortalModuleId[] = ["calculator", "packages", "advertising", "actions"];
const SEPARATE_MODULES = [
  { id: "overview_leaderboard_all_stores", label: "Leaderboard · All stores", description: "Grant to selected users with Custom access" },
  { id: "live_sales_monitor", label: "Live Sales Monitor", description: "Manage viewers in the live session" },
] as const;
const ACCESS_MODULES = [...PORTAL_MODULES, OVERVIEW_LEADERBOARD_PERMISSION, OVERVIEW_STORE_SALES_PERMISSION, OVERVIEW_PAYMENT_GATEWAY_PERMISSION];
const BULK_FEATURES = [...ACCESS_MODULES, ...SEPARATE_MODULES];
const OVERVIEW_SECTION_IDS = new Set<PortalModuleId>(["health", OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id, ...OVERVIEW_SECTION_MODULES.map(section => section.id)]);

type PermissionAccess = { isSuperAdmin: boolean; canManageStores: boolean; canRegisterStorefronts?: boolean; canManageDefaults: boolean; grantableModules: PortalModuleId[]; canConfigureVoucherPerformance?: boolean };
type UserData = {
  users: PortalUser[];
  stores: Store[];
  clientDefaults: PortalModuleId[];
  accountSettingsAvailable: boolean;
  accountRegisteredNamesAvailable?: boolean;
  access: PermissionAccess;
};

export function PermissionSettings({ staging=false, initialEnabledModules, onStoreChanged, accountSetupPreview=false }: Props) {
  const [tab, setTab] = useState<"users" | "stores" | "modules">("users");
  const [enabled, setEnabled] = useState(new Set(initialEnabledModules));
  const [saved, setSaved] = useState(new Set(initialEnabledModules));
  const [data, setData] = useState<UserData | null>(null);
  const [editing, setEditing] = useState<PortalUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [releaseModule,setReleaseModule]=useState<PortalModuleId>("overview");
  const [selectedUsers, setSelectedUsers] = useState<number[]>([]);
  const [bulkModule, setBulkModule] = useState("");
  const [bulkAction, setBulkAction] = useState<"grant" | "revoke" | null>(null);
  const [bulkError, setBulkError] = useState("");
  const bulkRequest = useRef<string | null>(null);
  const [releaseOpen,setReleaseOpen]=useState(false);
  const [releaseResult,setReleaseResult]=useState("");
  const releaseRequest=useRef<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [userError, setUserError] = useState("");
  const [storeError, setStoreError] = useState("");
  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState<PortalModuleId | "all" | "outside_standard" | "missing_standard">("all");
  const [storeSearch,setStoreSearch]=useState("");
  const [storeCountry,setStoreCountry]=useState<"all"|MarketCode>("all");
  const [storeService,setStoreService]=useState("all");
  const [pendingBillingOnly,setPendingBillingOnly]=useState(false);
  const [adding, setAdding] = useState(false);
  const [addingStore, setAddingStore] = useState<{anchor?: Pick<Store, "id" | "name" | "projectId" | "projectVersion">} | null>(null);
  const [newProjectName, setNewProjectName] = useState("");
  const [billingStore, setBillingStore] = useState<Store | null>(null);
  const [projectEditor,setProjectEditor]=useState<{storeId?:string}|null>(null);
  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [storeDraft, setStoreDraft] = useState<StoreDraft>(emptyStoreDraft);
  const [newStore, setNewStore] = useState<StoreDraft>(emptyStoreDraft);
  const [editLegalEntity, setEditLegalEntity] = useState("");
  const [editBillingEntity, setEditBillingEntity] = useState("");
  const [editEntityMonth, setEditEntityMonth] = useState(malaysiaMonth);
  const storeRequest = useRef<{ payload: string; id: string } | null>(null);
  const defaultsRequest = useRef<{payload:string; id:string} | null>(null);
  const userRequest = useRef<{ payload: string; id: string } | null>(null);
  const storeModalRef = useRef<HTMLDivElement>(null);
  const storeNameInputRef = useRef<HTMLInputElement>(null);
  const storeReturnFocusRef = useRef<HTMLElement | null>(null);
  const updateNewStore = (patch: Partial<StoreDraft>) => { setStoreError(""); setNewStore(current => ({ ...current, ...patch })); };
  const updateStoreDraft = (patch: Partial<StoreDraft>) => { setStoreError(""); setStoreDraft(current => ({ ...current, ...patch })); };
  function closeStoreModal() {
    setAddingStore(null);
    setEditingStore(null);
    setStoreError("");
    requestAnimationFrame(() => {
      if (storeReturnFocusRef.current?.isConnected) storeReturnFocusRef.current.focus();
    });
  }
  function handleStoreModalKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && !saving) {
      event.preventDefault();
      closeStoreModal();
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(storeModalRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]'
    ) ?? []);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !storeModalRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !storeModalRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
  const [newUser, setNewUser] = useState({
    displayName: "",
    email: "",
    role: "customer" as Role,
  });
  const access = data?.access;
  const isSuperAdmin = access?.isSuperAdmin === true;
  const canConfigureVoucherPerformance = isSuperAdmin && access?.canConfigureVoucherPerformance === true;
  const voucherPermission = OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION;
  const accessModules = canConfigureVoucherPerformance ? [...ACCESS_MODULES, voucherPermission] : ACCESS_MODULES;
  const defaultModules = canConfigureVoucherPerformance ? [...CLIENT_DEFAULT_MODULES, voucherPermission] : CLIENT_DEFAULT_MODULES;
  const bulkFeatures = canConfigureVoucherPerformance ? [...BULK_FEATURES, voucherPermission] : BULK_FEATURES;
  const releaseModules = [...PORTAL_MODULES, OVERVIEW_LEADERBOARD_PERMISSION, OVERVIEW_STORE_SALES_PERMISSION,
    ...(canConfigureVoucherPerformance ? [voucherPermission] : [])].filter(item=>RELEASABLE_PERMISSION_IDS.includes(item.id));
  const grantableModules = [PORTAL_MODULES[0],OVERVIEW_LEADERBOARD_PERMISSION,OVERVIEW_STORE_SALES_PERMISSION,OVERVIEW_PAYMENT_GATEWAY_PERMISSION,...PORTAL_MODULES.slice(1)].filter(module=>isSuperAdmin||access?.grantableModules.includes(module.id));
  const dirty = defaultModules.some(({id}) => enabled.has(id) !== saved.has(id));
  async function loadUsers() {
    setLoadError("");
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.access) throw Error(result?.error ?? "Unable to load Permission Settings.");
      setData(result);
      setTab(current => current === "stores" && !result.access.canManageStores || current === "modules" && !result.access.canManageDefaults ? "users" : current);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load Permission Settings.");
    }
  }
  useEffect(() => {
    loadUsers();
  }, []);
  useEffect(() => {
    const next = new Set(initialEnabledModules);
    setEnabled(next);
    setSaved(next);
  }, [initialEnabledModules]);
  useEffect(() => {
    if (addingStore || editingStore) storeNameInputRef.current?.focus();
  }, [addingStore, editingStore]);
  async function saveDefaults() {
    setSaving(true);
    try {
      const enabledModules = CLIENT_DEFAULT_MODULES.filter(({id}) => enabled.has(id)).map(({id}) => id);
      const choices = {enabledModules, ...(canConfigureVoucherPerformance ? {voucherPerformanceDefault:enabled.has(voucherPermission.id)} : {})};
      const payload = JSON.stringify(choices);
      if (defaultsRequest.current?.payload !== payload) defaultsRequest.current = {payload, id:crypto.randomUUID()};
      const response = await fetch("/api/admin/permissions", {
        method: "PATCH",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({...choices, requestId:defaultsRequest.current.id}),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw Error(result?.error ?? "Unable to save module visibility.");
      defaultsRequest.current = null;
      setSaved(new Set(result.enabledModules));
      setMessage("Default client access updated.");
      await loadUsers();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save module visibility.");
    } finally {
      setSaving(false);
    }
  }
  async function saveBulkAccess() {
    const targets = selectableUsers.filter(user => selectedUsers.includes(user.id));
    if (!bulkAction || !bulkModule || !targets.length || targets.length !== selectedUsers.length) return;
    setSaving(true);
    setBulkError("");
    bulkRequest.current ??= crypto.randomUUID();
    try {
      const response = await fetch("/api/admin/feature-release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleId: bulkModule, action: bulkAction, users: targets.map(user => ({ id: user.id, version: user.permissionsVersion })), requestId: bulkRequest.current }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw Error(result?.error ?? "Unable to update feature access.");
      setMessage(`${result.changed} updated · ${result.unchanged} already set${result.skipped ? ` · ${result.skipped} ineligible` : ""}.`);
      setBulkAction(null);
      setSelectedUsers([]);
      await loadUsers();
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : "Unable to update feature access.");
    } finally {
      setSaving(false);
    }
  }
  async function releaseFeature(){
    setSaving(true);setReleaseResult("");
    if(!releaseRequest.current)releaseRequest.current=crypto.randomUUID();
    try{
      const response=await fetch("/api/admin/feature-release",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({moduleId:releaseModule,requestId:releaseRequest.current})});
      const result=await response.json().catch(()=>null);
      if(!response.ok)throw Error(result?.error??"Unable to release feature");
      setReleaseOpen(false);
      setReleaseResult(`Released to ${result.granted ?? 0} users · ${result.alreadyEnabled ?? 0} already had access${result.skipped?` · ${result.skipped} skipped`:""}.`);
      releaseRequest.current=null;
      await loadUsers();
    }catch(error){setReleaseResult(error instanceof Error?error.message:"Unable to release feature");}
    finally{setSaving(false);}
  }
  async function addUser() {
    setUserError("");
    setSaving(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isSuperAdmin ? newUser : { displayName: newUser.displayName, email: newUser.email, role: "customer", canManagePermissions: false, moduleAccessMode: "custom", enabledModules: [], storeAccessMode: "selected", storeIds: [] }),
      });
      const result = await response
        .json()
        .catch(() => ({ error: "The server returned an invalid response" }));
      if (!response.ok) {
        setUserError(result.error ?? "Unable to add user");
        return;
      }
      setData(result);
      setAdding(false);
      setNewUser({ displayName: "", email: "", role: "customer" });
      setMessage("User access created.");
    } catch {
      setUserError("Unable to add user. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  const accountSetupAvailable = accountSetupPreview && data?.accountSettingsAvailable === true;
  const editAccountPreview = accountSetupAvailable && !!editingStore;
  const canRegisterStorefronts = access?.canRegisterStorefronts ?? isSuperAdmin;

  function beginAddStore(trigger: HTMLElement, anchor?: Pick<Store, "id" | "name" | "projectId" | "projectVersion">, market?: MarketCode) {
    const menu = trigger.closest("details");
    const summary = menu?.querySelector("summary");
    if (menu) menu.open = false;
    storeReturnFocusRef.current = summary ?? trigger;
    setMessage("");
    setStoreError("");
    setNewProjectName("");
    setNewStore({ ...emptyStoreDraft(), market: market ?? "MY" });
    setAddingStore({ anchor });
  }

  async function addStore() {
    if (!addingStore || newStore.projectLinks.some(projectLinkError)) return;
    const { name, market, ...links } = newStore;
    const payload = {
      ...(addingStore.anchor ? { anchorId: addingStore.anchor.id } : { projectName: newProjectName.trim() }),
      name: name.trim(),
      market,
      expectedProjectId: addingStore.anchor?.projectId ?? null,
      expectedProjectVersion: addingStore.anchor?.projectVersion ?? "0",
      details: { ...links, adsTopUpOwner: links.adsTopUpOwner || null },
    };
    const payloadText = JSON.stringify(payload);
    if (storeRequest.current?.payload !== payloadText) storeRequest.current = { payload: payloadText, id: crypto.randomUUID() };
    setStoreError("");
    setSaving(true);
    try {
      const response = await fetch("/api/admin/storefronts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: storeRequest.current.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.store?.id) {
        setStoreError(result?.error ?? "The store could not be confirmed. Try again.");
        return;
      }
      await loadUsers();
      onStoreChanged?.();
      closeStoreModal();
      storeRequest.current = null;
      setMessage("Store created. Billing can be set up later.");
    } catch {
      setStoreError("The store could not be confirmed. Try again.");
    } finally {
      setSaving(false);
    }
  }
  async function saveStore() {
    if (!editingStore) return;
    if (storeDraft.projectLinks.some(projectLinkError)) return;
    const companyChanged = editAccountPreview && !!editingStore.accountUnit && (editLegalEntity.trim() !== editingStore.accountUnit.legalEntity || (!!editBillingEntity.trim() && editBillingEntity.trim() !== (editingStore.accountUnit.billingEntity ?? "")));
    if (companyChanged && (!editLegalEntity.trim() || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(editEntityMonth) || editEntityMonth < malaysiaMonth())) {
      setStoreError("Enter a legal company name and current or future effective month.");
      return;
    }
    setStoreError("");
    setSaving(true);
    try {
      const payload = { id: editingStore.id, ...storeDraft, adsTopUpOwner: storeDraft.adsTopUpOwner || null,
        ...(companyChanged && editingStore.accountUnit ? { legalEntity: editLegalEntity.trim(), ...(data?.accountRegisteredNamesAvailable && editBillingEntity.trim() ? { billingEntity: editBillingEntity.trim() } : {}), effectiveMonth: editEntityMonth, accountRosterKey: editingStore.accountUnit.rosterKey, expectedAccountVersion: editingStore.accountUnit.latestVersion } : {}) };
      const payloadText = JSON.stringify(payload);
      if (storeRequest.current?.payload !== payloadText) storeRequest.current = { payload: payloadText, id: crypto.randomUUID() };
      const response = await fetch("/api/admin/stores", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: storeRequest.current.id }),
      });
      const result = await response.json().catch(() => ({ error: "The server returned an invalid response" }));
      if (!response.ok) {
        setStoreError(result.error ?? "Unable to update store");
        return;
      }
      setData(current => current ? {
        ...current,
        stores: current.stores.map(store => store.id === editingStore.id ? result.store : store).sort((a, b) => a.name.localeCompare(b.name)),
      } : current);
      await loadUsers();
      onStoreChanged?.();
      closeStoreModal();
      storeRequest.current = null;
      setMessage("Store updated.");
    } catch {
      setStoreError("Unable to update store. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  function hasStoreHealthGrant(user: PortalUser) {
    return user.role === "superadmin" || user.hasExplicitStoreHealth === true;
  }
  async function saveUser() {
    if (!editing || !editing.editable) return;
    setUserError("");
    setSaving(true);
    try {
      const originalUser = data?.users.find(user => user.id === editing.id);
      const storeHealthAccess = editing.storeHealthSelection ?? hasStoreHealthGrant(editing);
      let enabledModules = (isSuperAdmin ? editing.enabledModules : editing.enabledModules.filter(id => access?.grantableModules.includes(id)))
        .filter(id => id !== OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.id && (editing.moduleAccessMode === "custom" || !id.startsWith("overview_")));
      if (isSuperAdmin && editing.role !== "superadmin") {
        enabledModules = enabledModules.filter(id => id !== "health");
      }
      const overviewSections: OverviewSectionChanges = {};
      if (isSuperAdmin && originalUser) {
        const voucher = editing.overviewSectionChanges?.voucherPerformance;
        if (canConfigureVoucherPerformance && voucher !== undefined && editing.role !== "superadmin"
          && (voucher !== true || editing.enabledModules.includes("overview"))
          && voucher !== (originalUser.voucherPerformanceOverride ?? "default")) {
          overviewSections.voucherPerformance = voucher;
        }
        if (editing.moduleAccessMode === "role_default") {
          for (const {id} of OVERVIEW_SECTION_MODULES) {
            const changed = editing.overviewSectionChanges?.[id];
            if (changed !== undefined && changed !== originalUser.enabledModules.includes(id)) overviewSections[id] = changed;
          }
        }
        if (editing.role === "manager" && originalUser.role === "manager" && editing.canViewNotificationCenter !== undefined &&
            editing.canViewNotificationCenter !== originalUser.canViewNotificationCenter) {
          overviewSections.notificationCenter = editing.canViewNotificationCenter;
        }
      }
      const payload = {
        id: editing.id, displayName: editing.displayName, active: editing.active,
        moduleAccessMode: isSuperAdmin ? editing.moduleAccessMode : "custom",
        enabledModules,
        storeAccessMode: isSuperAdmin ? editing.storeAccessMode : "selected", storeIds: editing.storeIds,
        ...(isSuperAdmin ? { role: editing.role, canManagePermissions: editing.canManagePermissions } : {}),
        ...(isSuperAdmin && editing.role !== "superadmin" && storeHealthAccess !== hasStoreHealthGrant(editing)
          ? { storeHealthAccess } : {}),
        ...(isSuperAdmin && editing.role==="manager" &&
          Boolean(editing.canOpenDashboardUpload)!==Boolean(originalUser?.canOpenDashboardUpload)
          ? {canOpenDashboardUpload: Boolean(editing.canOpenDashboardUpload)} : {}),
        ...(Object.keys(overviewSections).length ? { overviewSections } : {}),
        expectedVersion: editing.permissionsVersion,
      };
      const payloadText = JSON.stringify(payload);
      if (userRequest.current?.payload !== payloadText) userRequest.current = { payload: payloadText, id: crypto.randomUUID() };
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: userRequest.current.id }),
      });
      const result = await response.json().catch(() => ({ error: "The server returned an invalid response" }));
      if (!response.ok) { setUserError(result.error ?? "Unable to update user"); return; }
      setData(result);
      setEditing(null);
      userRequest.current = null;
      setMessage("User access updated.");
    } catch {
      setUserError("Unable to update user. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  function beginStoreEdit(store:Store,trigger:HTMLElement){
                  storeReturnFocusRef.current = trigger.closest('details')?.querySelector('summary') as HTMLElement ?? trigger;
                  const menu=trigger.closest('details');if(menu)menu.open=false;
                  setMessage("");
                  setStoreError("");
                  setEditingStore(store);
                  setStoreDraft({
                    name: store.name,
                    market: marketFromPlatform(store.platform),
                    projectLinks: store.projectLinks?.map(link => ({ ...link })) ?? [],
                    storeGroupLink: store.storeGroupLink ?? "",
                    googleDriveLink: store.googleDriveLink ?? "",
                    adsTopUpOwner: store.adsTopUpOwner ?? "",
                  });
                  setEditLegalEntity(store.accountUnit?.legalEntity ?? "");
                  setEditBillingEntity(store.accountUnit?.billingEntity ?? "");
                  setEditEntityMonth(malaysiaMonth());
                  }
  const pendingBillingCount=isSuperAdmin ? (data?.stores.filter(store=>store.billingSetupPending).length??0) : 0;
  const visibleStores=(data?.stores??[]).filter(store=>(!isSuperAdmin||!pendingBillingOnly||store.billingSetupPending)&&(!storeSearch.trim()||store.name.toLowerCase().includes(storeSearch.trim().toLowerCase()))&&(storeCountry==="all"||marketFromPlatform(store.platform)===storeCountry)&&(storeService==="all"||(store.serviceStatus??"active")===storeService));
  const users =
    data?.users.filter((user) =>
      `${user.displayName} ${user.email}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()) && (moduleFilter === "all" || (moduleFilter === "outside_standard"
        ? user.active && user.role !== "superadmin" && user.enabledModules.some(id => !STANDARD_CLIENT_MODULES.includes(id))
        : moduleFilter === "missing_standard"
          ? user.active && user.role !== "superadmin" && STANDARD_CLIENT_MODULES.some(id => !user.enabledModules.includes(id))
          : user.active && user.enabledModules.includes(moduleFilter))),
    ) ?? [];
  const selectableUsers = isSuperAdmin
    ? users.filter(user => user.editable && user.active && user.role !== "superadmin")
    : [];
  const selectableIds = new Set(selectableUsers.map(user => user.id));
  const selectedCount = selectedUsers.filter(id => selectableIds.has(id)).length;
  const allFilteredSelected = selectableUsers.length > 0 && selectedCount === selectableUsers.length;
  const needsOverview = OVERVIEW_SECTION_IDS.has(bulkModule as PortalModuleId);
  const selectedWithoutOverview = needsOverview ? selectableUsers.filter(user =>
    selectedUsers.includes(user.id) && !user.enabledModules.includes("overview"),
  ).length : 0;
  const grantUnavailable = needsOverview && selectedWithoutOverview === selectedCount;
  const bulkFeatureLabel = bulkFeatures.find(module => module.id === bulkModule)?.label;

  function updateEditing(patch: Partial<PortalUser>) {
    setEditing((current) => {
      if (!current) return current;
      const next={...current,...patch,...(!isSuperAdmin ? { role: current.role, canManagePermissions: current.canManagePermissions, moduleAccessMode: "custom" as const, storeAccessMode: "selected" as const } : {})};
      if (!next.enabledModules.includes("overview")) {
        next.enabledModules = next.enabledModules.filter(id => !OVERVIEW_SECTION_IDS.has(id) && id !== "overview_leaderboard_all_stores");
        if (next.storeHealthSelection === true) next.storeHealthSelection = undefined;
        if (next.overviewSectionChanges?.voucherPerformance === true)
          next.overviewSectionChanges = {...next.overviewSectionChanges, voucherPerformance: undefined};
      }
      if(!next.enabledModules.includes("overview_leaderboard"))next.enabledModules=next.enabledModules.filter(id=>id!=="overview_leaderboard_all_stores");
      if (next.role === "superadmin") next.canManagePermissions = false;
      if (next.role !== "manager" || (!next.active && !data?.users.find(user=>user.id===next.id)?.canOpenDashboardUpload))
        next.canOpenDashboardUpload = false;
      if(next.role==="customer"&&patch.enabledModules?.includes("live_calendar")&&next.storeAccessMode==="all")
        return {...next,storeAccessMode:"selected",storeIds:[]};
      return next;
    });
  }
  const editingHasOverview = editing?.enabledModules.includes("overview") === true;
  const originalEditingUser = data?.users.find(user => user.id === editing?.id);
  const canEditOverviewSections = editingHasOverview && originalEditingUser?.enabledModules.includes("overview") === true;
  const voucherChoice = editing?.overviewSectionChanges?.voucherPerformance ?? originalEditingUser?.voucherPerformanceOverride ?? "default";
  const voucherPerformanceChecked = Boolean(editing?.role === "superadmin" || (canEditOverviewSections &&
    (voucherChoice === "default" ? editing?.moduleAccessMode === "role_default" && data?.clientDefaults.includes(voucherPermission.id) : voucherChoice)));
  const setVoucherChoice = (value: NonNullable<OverviewSectionChanges["voucherPerformance"]>) =>
    updateEditing({overviewSectionChanges:{...editing?.overviewSectionChanges,voucherPerformance:value}});
  const storeHealthChecked = canEditOverviewSections && (editing && isSuperAdmin
    ? editing.storeHealthSelection ?? hasStoreHealthGrant(editing) : editing?.enabledModules.includes("health") === true);
  const dashboardUploadOption=isSuperAdmin&&editing?.role==="manager" ? (
    <label title="Google Drive sharing permissions apply.">
      <input type="checkbox" checked={editing.canOpenDashboardUpload===true}
        disabled={saving||!editing.editable||(!editing.active&&!editing.canOpenDashboardUpload)}
        onChange={event=>updateEditing({canOpenDashboardUpload:event.currentTarget.checked})} />
      <span>Dashboard Upload shortcut</span>
    </label>
  ) : null;
  if (!data) return <div className="permission-page"><section className="permission-hero permission-heading"><div><h2>Permission settings</h2></div></section>{loadError?<div className="access-error" role="alert">{loadError} <button type="button" onClick={loadUsers}>Retry</button></div>:<div className="access-toolbar card" role="status" aria-busy="true">Loading permissions…</div>}</div>;
  return (
    <div className="permission-page" onClick={event=>{if(!(event.target as HTMLElement).closest('.directory-menu'))document.querySelectorAll<HTMLDetailsElement>('.directory-menu[open]').forEach(menu=>{menu.open=false;});}}>
      <section className="permission-hero permission-heading">
        <div className="permission-heading-title"><h2>Permission settings</h2>{staging&&<span className="permission-stage" data-environment="staging">Staging</span>}</div>
        {isSuperAdmin && <span className="superadmin-badge">Super Admin</span>}
      </section>
      <div className="access-tabs">
        <button
          className={tab === "users" ? "active" : ""}
          onClick={() => setTab("users")}
        >
          Users & roles
        </button>
        {access?.canManageStores && <button
          className={tab === "stores" ? "active" : ""}
          onClick={() => setTab("stores")}
        >
          Stores
        </button>}
        {access?.canManageDefaults && <button
          className={tab === "modules" ? "active" : ""}
          onClick={() => setTab("modules")}
        >
          Client module defaults
        </button>}
      </div>
      {message && <div className="access-message">{message}</div>}
      {loadError && <div className="access-error" role="alert">{loadError} <button type="button" onClick={loadUsers}>Retry</button></div>}

      {tab === "users" && (
        <>
          <section className="access-toolbar card">
            <div>
              <strong>{data?.users.length ?? 0} portal users</strong>
              <span>
                {data?.users.filter((user) => user.active).length ?? 0} active
              </span>
            </div>
            <input
              type="search"
              aria-label="Search by name or email"
              placeholder="Search by name or email"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setSelectedUsers([]); }}
            />
            <button disabled={!data} onClick={() => { setUserError(""); setAdding(true); }}>+ Add user</button>
          </section>
          <label className="access-module-filter">
            Filter by access
            <select value={moduleFilter} onChange={event => { setModuleFilter(event.target.value as typeof moduleFilter); setSelectedUsers([]); }}>
              <option value="all">All users</option>
              <option value="outside_standard">Users with extra access</option>
              <option value="missing_standard">Users missing standard access</option>
              {accessModules.map(module => <option key={module.id} value={module.id}>{module.label}</option>)}
            </select>
          </label>
          <p role="status">{users.length} matching {users.length === 1 ? "user" : "users"}{isSuperAdmin && ` · ${selectableUsers.length} selectable`}</p>
          {isSuperAdmin && <label className="access-module-filter">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              ref={input => { if (input) input.indeterminate = selectedCount > 0 && !allFilteredSelected; }}
              disabled={!selectableUsers.length || saving || bulkAction !== null}
              onChange={event => setSelectedUsers(event.target.checked ? selectableUsers.map(user => user.id) : [])}
            />
            Select all filtered users
          </label>}
          {isSuperAdmin && selectedUsers.length > 0 && <section className="feature-release-bar card" aria-label="Selected users">
            <strong>{selectedUsers.length} selected</strong>
            <div className="feature-release-actions">
              <select aria-label="Feature to update" value={bulkModule} onChange={event => setBulkModule(event.target.value)}>
                <option value="">Choose a feature</option>
                {bulkFeatures.map(module => (
                  <option key={module.id} value={module.id} disabled={module.id === "live_sales_monitor"}>
                    {module.label}{module.id === "live_sales_monitor" ? " — manage in the live session" : ""}
                  </option>
                ))}
              </select>
              <button className="edit-access" onClick={() => setSelectedUsers([])}>Clear</button>
              {(["grant", "revoke"] as const).map(action =>
                <button key={action} className={action === "grant" ? "primary" : "edit-access"} disabled={!bulkModule || saving || (action === "grant" && grantUnavailable)}
                  onClick={() => { bulkRequest.current = null; setBulkError(""); setBulkAction(action); }}>
                  {action === "grant" ? "Grant access" : "Revoke access"}
                </button>
              )}
            </div>
            {needsOverview && selectedWithoutOverview > 0 &&
              <p role="status">{selectedWithoutOverview} selected {selectedWithoutOverview === 1 ? "user needs" : "users need"} Overview access before receiving {bulkFeatureLabel}.</p>}
          </section>}
          <section className="user-access-list" aria-label="User permissions">
            {data && !users.length && <p>No users match these filters.</p>}
            {users.map((user) => (
              <article
                className={`card user-access-row${user.active ? "" : " inactive"}`}
                key={user.id}
              >
                {selectableIds.has(user.id) ?
                  <input type="checkbox" aria-label={`Select ${user.email}`} checked={selectedUsers.includes(user.id)}
                    onChange={event => setSelectedUsers(current => event.target.checked ? [...current, user.id] : current.filter(id => id !== user.id))} /> :
                  <div className="user-avatar">{(user.displayName || user.email).slice(0, 1).toUpperCase()}</div>}

                <div className="user-identity">
                  <h3>{user.displayName || "Unnamed user"}</h3>
                  <p>{user.email}</p>
                </div>
                <span className={`role-badge ${user.role}`}>
                  {user.role === "superadmin"
                    ? "Super Admin"
                    : user.role === "manager"
                      ? "Manager"
                      : "Customer"}
                </span>
                <div className="access-scope">
                  <b>
                    {user.storeAccessMode === "all"
                      ? "All stores"
                      : `${user.storeIds.length} stores`}
                  </b>
                  <span>
                    {user.moduleAccessMode === "custom"
                      ? `${user.enabledModules.length} custom modules`
                      : "Role defaults"}
                  </span>
                  {user.active && <div className="access-module-labels" aria-label="Enabled modules">
                    {user.enabledModules.length === 0 ? <span>No modules</span> :
                      accessModules.filter(module => user.enabledModules.includes(module.id)).map(module =>
                        <span key={module.id}>{module.label}{module.id === "overview_leaderboard" &&
                          user.enabledModules.includes("overview_leaderboard_all_stores") ? " · All stores" : ""}</span>)}
                  </div>}
                </div>
                <span
                  className={
                    user.active ? "account-status active" : "account-status"
                  }
                >
                  {user.active ? "Active" : "Disabled"}
                </span>
                <button
                  className="edit-access"
                  disabled={!user.editable}
                  onClick={() => {
                    setUserError("");
                    userRequest.current = null;
                    setEditing(isSuperAdmin ? { ...user } : { ...user, moduleAccessMode: "custom", storeAccessMode: "selected", enabledModules: user.enabledModules.filter(id => access?.grantableModules.includes(id)) });
                  }}
                >
                  Manage
                </button>
              </article>
            ))}
          </section>
        </>
      )}

      {tab === "modules" && access?.canManageDefaults && (
        <>
          {isSuperAdmin&&<section className="feature-release card" aria-label="Release a feature">
            <strong>Release a feature</strong>
            <label><select aria-label="Feature to release" value={releaseModule} onChange={event=>{setReleaseModule(event.target.value as PortalModuleId);releaseRequest.current=null;}}>{releaseModules.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <button type="button" onClick={()=>{setReleaseResult("");setReleaseOpen(true);}}>Release to everyone</button>
            {releaseResult&&<p className="feature-release-result" role="status">{releaseResult}</p>}
          </section>}
          <section className="permission-summary card">
            <div>
              <span>Default customer access</span>
              <strong>
                {defaultModules.filter(module => enabled.has(module.id)).length} of {defaultModules.length} modules
              </strong>
            </div>
            <div className="permission-quick-actions">
              <button
                onClick={() =>
                  setEnabled(new Set(defaultModules.map(({ id }) => id)))
                }
              >
                Enable all
              </button>
              <button onClick={() => setEnabled(new Set())}>Disable all</button>
            </div>
          </section>
          <section className="permission-list">
            {defaultModules.map((module) => (
              <article className="card permission-row" key={module.id}>
                <div className="permission-module-icon">{module.label[0]}</div>
                <div>
                  <h3>{module.label}</h3>
                  <p>{module.id === voucherPermission.id ? "Applies to users on role defaults who can access Overview." : module.description}</p>
                </div>
                <div className="permission-state">
                  <span>
                    {enabled.has(module.id) ? "Visible by default" : "Internal only"}
                  </span>
                  <button
                    role="switch"
                    aria-label={module.label}
                    aria-checked={enabled.has(module.id)}
                    className={
                      enabled.has(module.id)
                        ? "permission-switch on"
                        : "permission-switch"
                    }
                    onClick={() =>
                      setEnabled((current) => {
                        const next = new Set(current);
                        next.has(module.id)
                          ? next.delete(module.id)
                          : next.add(module.id);
                        return next;
                      })
                    }
                  >
                    <i />
                  </button>
                </div>
              </article>
            ))}
            <h3 style={{gridColumn: "1 / -1"}}>Managed separately</h3>
            {bulkFeatures.filter(module => !defaultModules.some(item => item.id === module.id)).map(module => (
              <article className="card permission-row" key={module.id}>
                <div className="permission-module-icon">{module.label[0]}</div>
                <div>
                  <h3>{module.label}</h3>
                  <p>{module.description}</p>
                </div>
                <div className="permission-state">
                  <span>{module.id === "live_sales_monitor" ? "Live session" : "Users & roles"}</span>
                </div>
              </article>
            ))}
          </section>
          <div className="permission-savebar">
            <div>
              <b>{dirty ? "Unsaved changes" : "All changes saved"}</b>
              <span>Used by Customer accounts set to role defaults.</span>
            </div>
            <button disabled={!dirty || saving} onClick={saveDefaults}>
              {saving ? "Saving…" : "Save defaults"}
            </button>
          </div>
        </>
      )}

      {bulkAction && <div className="access-modal">
        <div className="access-editor card feature-release-confirm" role="dialog" aria-modal="true" aria-labelledby="bulk-access-title"
          onKeyDown={event => { if (event.key === "Escape" && !saving) setBulkAction(null); }}>
          <h3 id="bulk-access-title">{bulkAction === "grant" ? "Grant" : "Revoke"} access for {selectedUsers.length} {selectedUsers.length === 1 ? "user" : "users"}?</h3>
          <p>{bulkFeatureLabel} · Store access stays the same.</p>
          <p>{data?.users.filter(user => selectedUsers.includes(user.id)).map(user => user.displayName || user.email).join(", ")}</p>
          {bulkModule === voucherPermission.id && <p>This sets a Voucher Performance override for the selected users.</p>}
          {bulkAction === "revoke" && bulkModule !== "health" && bulkModule !== voucherPermission.id && <p>Users who inherit this feature switch to Custom access. They keep their other current modules and stop following future role defaults.
            {bulkModule === "overview" && " Overview sections also become unavailable."}</p>}
          {bulkAction === "grant" && needsOverview && <p>Users without Overview access will be skipped.</p>}
          {bulkAction === "grant" && bulkModule === "overview" && <p>Grant each Overview section separately.</p>}
          {bulkModule === "overview_leaderboard_all_stores" && <p>{bulkAction === "grant"
            ? "This applies to users with Custom access and Leaderboard enabled. It lets them see all participating stores on the Leaderboard."
            : "Users with Leaderboard access will return to their assigned stores on the board."}</p>}
          {bulkError && <p className="access-error" role="alert">{bulkError}</p>}
          <div className="feature-release-actions">
            <button autoFocus className="edit-access" disabled={saving} onClick={() => setBulkAction(null)}>Cancel</button>
            <button className="primary" disabled={saving} onClick={saveBulkAccess}>{saving ? "Saving…" : "Confirm"}</button>
          </div>
        </div>
      </div>}

      {releaseOpen&&<div className="access-modal" role="dialog" aria-modal="true" aria-labelledby="feature-release-title">
        <div className="access-editor card feature-release-confirm">
          <div className="access-editor-head"><div><p className="kicker">CONFIRM RELEASE</p><h3 id="feature-release-title">Release this feature to everyone?</h3></div><button aria-label="Close" disabled={saving} onClick={()=>setReleaseOpen(false)}>×</button></div>
          <p>This adds <b>{releaseModules.find(item=>item.id===releaseModule)?.label}</b> to every active non-Super Admin user{releaseModule === voucherPermission.id ? " with Overview access" : ""}. Their existing store access and other custom permissions stay unchanged.</p>
          <div className="feature-release-actions"><button type="button" className="edit-access" disabled={saving} onClick={()=>setReleaseOpen(false)}>Cancel</button><button type="button" className="primary" disabled={saving} onClick={releaseFeature}>{saving?"Releasing…":"Confirm release"}</button></div>
        </div>
      </div>}

      {tab === "stores" && access?.canManageStores && (
        <>
          <section className="store-directory card" aria-labelledby="store-directory-title">
            <div className="directory-heading"><div><h3 id="store-directory-title">Stores <span>{data.stores.length}</span></h3></div>{canRegisterStorefronts && <button type="button" className="directory-add" onClick={event=>beginAddStore(event.currentTarget)}><span aria-hidden="true">＋</span> Add store</button>}</div>
            <div className="directory-filters">
              <label className="directory-search"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input type="search" aria-label="Search stores" placeholder="Search stores…" value={storeSearch} onInput={event=>setStoreSearch(event.currentTarget.value)} onChange={event=>setStoreSearch(event.target.value)}/></label>
              <select aria-label="Filter stores by country" value={storeCountry} onChange={event=>setStoreCountry(event.target.value as "all"|MarketCode)}><option value="all">All countries</option>{MARKET_CODES.map(market=><option key={market} value={market}>{MARKET_CONFIG[market].name}</option>)}</select>
              <select aria-label="Filter stores by service status" value={storeService} onChange={event=>setStoreService(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Paused</option><option value="ended">Service ended</option></select>
              {(isSuperAdmin||storeSearch||storeCountry!=="all"||storeService!=="all"||pendingBillingOnly)&&<div className="directory-filter-actions">
                {isSuperAdmin&&<button type="button" className="directory-billing-filter" aria-pressed={pendingBillingOnly} onClick={()=>{
                  if(!pendingBillingOnly){setStoreSearch("");setStoreCountry("all");setStoreService("all");}
                  setPendingBillingOnly(!pendingBillingOnly);
                }}>Billing pending ({pendingBillingCount})</button>}
                {(storeSearch||storeCountry!=="all"||storeService!=="all"||pendingBillingOnly)&&<button type="button" className="directory-clear" onClick={()=>{setStoreSearch("");setStoreCountry("all");setStoreService("all");setPendingBillingOnly(false);}}>Reset</button>}
              </div>}
            </div>
            <table className="store-directory-table" aria-label="Store directory"><colgroup><col/><col className="directory-country-col"/><col className="directory-platform-col"/><col className="directory-status-col"/><col className="directory-actions-col"/></colgroup><thead><tr><th scope="col">Store</th><th scope="col" className="directory-country">Country</th><th scope="col" className="directory-platform">Platform</th><th scope="col">Service</th><th scope="col" className="directory-actions">Actions</th></tr></thead><tbody>
            {visibleStores.map(store=> {
              const pendingBilling=isSuperAdmin&&store.billingSetupPending;
              const manageProject=(trigger:HTMLElement)=>{
                const menu=trigger.closest("details");
                if(menu)menu.open=false;
                storeReturnFocusRef.current=menu?.querySelector("summary")??trigger;
                setProjectEditor({storeId:store.id});
              };
              return (
              <tr key={store.id}><th scope="row"><span className="directory-store-name" title={store.name}>{store.name}</span><span className="directory-mobile-market">{marketFromPlatform(store.platform)} · Shopee</span>{pendingBilling&&<span className="directory-billing-status">Billing pending</span>}</th>
                <td className="directory-country"><span className="directory-country-code">{marketFromPlatform(store.platform)}</span></td><td className="directory-platform">Shopee</td>
                <td><span className={`directory-status ${store.serviceStatus??"active"}`}><i aria-hidden="true"/>{store.serviceStatus==="ended"?"Ended":store.serviceStatus==="inactive"?"Paused":"Active"}</span></td>
                <td className="directory-actions"><div className="directory-row-actions">
                {pendingBilling
                  ? <button type="button" className="directory-manage directory-billing-action" aria-label={`Set up billing for ${store.name}`} onClick={()=>setBillingStore(store)}>Set up billing</button>
                  : isSuperAdmin&&<button type="button" className="directory-manage" aria-label={`Manage ${store.name}`} onClick={event=>manageProject(event.currentTarget)}>Manage</button>}
                {!isSuperAdmin&&<button type="button" className="directory-manage" onClick={event=>beginStoreEdit(store,event.currentTarget)}>Edit</button>}
                <details className="directory-menu" onToggle={event=>{if(event.currentTarget.open)document.querySelectorAll<HTMLDetailsElement>('.directory-menu[open]').forEach(menu=>{if(menu!==event.currentTarget)menu.open=false;});}} onKeyDown={event=>{if(event.key==='Escape'&&!(event.target as Element).closest('dialog')){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}><summary aria-label={`More actions for ${store.name}`}><span aria-hidden="true">⋯</span></summary><div className="directory-menu-panel">
                {canRegisterStorefronts && (store.serviceStatus??"active")==="active" && /^Shopee(?: (?:MY|SG|TH|PH))?$/.test(store.platform) &&
                  <button type="button" className="directory-menu-item" aria-label={`Add market to ${store.name}`} onClick={event=>beginAddStore(event.currentTarget,store)}>Add market</button>}
                {pendingBilling&&<button type="button" className="directory-menu-item" aria-label={`Manage ${store.name}`} onClick={event=>manageProject(event.currentTarget)}>Manage project</button>}
                <button type="button" className="directory-menu-item" aria-label={`Edit details for ${store.name}`} onClick={event=>beginStoreEdit(store,event.currentTarget)}>Edit details</button>
                {isSuperAdmin&&<StoreStatusControl storeId={store.id} storeName={store.name} status={store.serviceStatus} triggerLabel="Change service status" onSaved={()=>{void loadUsers();onStoreChanged?.();}}/>}
                </div></details></div></td>
              </tr>
            );})}
            </tbody></table>
            {!visibleStores.length&&<div className="directory-empty">
              <strong>{pendingBillingOnly&&pendingBillingCount===0?"No stores awaiting billing setup":"No stores found"}</strong>
              {(!pendingBillingOnly||pendingBillingCount>0)&&<span>Try a different search or filter.</span>}
            </div>}
            <div className="directory-footer">{visibleStores.length} of {data.stores.length} stores</div>
          </section>
        </>
      )}

      {projectEditor&&<StoreProjectEditor initialStoreId={projectEditor.storeId} onClose={()=>setProjectEditor(null)}
        onAddStorefront={market=>{
          const anchor=data?.stores.find(store=>store.id===projectEditor.storeId);
          if(!anchor)return;
          const trigger=storeReturnFocusRef.current;
          if(!trigger)return;
          setProjectEditor(null);
          beginAddStore(trigger,anchor,market);
        }}
        onSaved={()=>{void loadUsers();onStoreChanged?.();}}/>}
      {billingStore&&<DeferredStoreBilling store={billingStore} onClose={()=>setBillingStore(null)} onSaved={()=>{void loadUsers();setMessage("Billing setup saved.");}}/>}
      {addingStore && (
        <div className="access-modal" role="dialog" aria-modal="true" aria-labelledby="add-store-title" onKeyDown={handleStoreModalKeyDown}>
          <div className="access-editor card" ref={storeModalRef}>
            <div className="access-editor-head">
              <h3 id="add-store-title">{addingStore.anchor ? "Add market" : "Add store"}</h3>
              <button aria-label="Close" disabled={saving} onClick={closeStoreModal}>×</button>
            </div>
            <form className="access-form" aria-busy={saving} onSubmit={event=>{event.preventDefault();void addStore();}}>
              {addingStore.anchor
                ? <p className="store-access-note">Add a storefront to the project for <strong>{addingStore.anchor.name}</strong>.</p>
                : <label>Project name<input maxLength={120} required value={newProjectName} onChange={event=>setNewProjectName(event.target.value)} /></label>}
              <label>Market<select value={newStore.market} onChange={event=>updateNewStore({ market: event.target.value as MarketCode })}>
                {MARKET_CODES.map(market=><option key={market} value={market}>{MARKET_CONFIG[market].name} ({market})</option>)}
              </select></label>
              <label>Storefront name<input ref={storeNameInputRef} maxLength={120} required
                placeholder={addingStore.anchor ? `${addingStore.anchor.name} ${newStore.market}` : undefined}
                value={newStore.name} onChange={event=>updateNewStore({ name: event.target.value })} /></label>
              <details><summary>Links &amp; top-up owner</summary>
                <StoreLinkFields draft={newStore} update={updateNewStore} idPrefix="add-store" />
              </details>
              <p className="store-access-note">Billing can be set up later by a Super Admin.</p>
              {storeError && <p id="add-store-error" className="store-form-error" role="alert">{storeError}</p>}
              <button type="submit" className="primary" disabled={saving || !newStore.name.trim() ||
                (!addingStore.anchor && !newProjectName.trim()) || newStore.projectLinks.some(projectLinkError)}
                aria-describedby={storeError ? "add-store-error" : undefined}>{saving ? "Creating…" : "Create store"}</button>
            </form>
          </div>
        </div>
      )}

      {editingStore && (
        <div className="access-modal" role="dialog" aria-modal="true" aria-label="Edit store" onKeyDown={handleStoreModalKeyDown}>
          <div className="access-editor card" ref={storeModalRef}>
            <div className="access-editor-head">
              <div><p className="kicker">STORE</p><h3>Edit store</h3></div>
              <button aria-label="Close" disabled={saving} onClick={closeStoreModal}>×</button>
            </div>
            <div className="access-form" aria-busy={saving}>
              <label>Store name<input ref={storeNameInputRef} maxLength={120} required value={storeDraft.name} onChange={event => updateStoreDraft({ name: event.target.value })} /></label>
              <StoreExchangeRateField market={marketFromPlatform(editingStore.platform)} invoiceMonth={editEntityMonth} onInvoiceMonthChange={setEditEntityMonth} showInvoiceMonth />
              {editAccountPreview && (editingStore.accountUnit ? <fieldset><legend>Registered names</legend><div className="account-rate-fields"><label>Registered Name (Platform)<input maxLength={240} value={editLegalEntity} onChange={event => { setStoreError(""); setEditLegalEntity(event.target.value); }} required /></label><label>Registered Name (Billing)<input maxLength={240} value={editBillingEntity} disabled={saving || !data?.accountRegisteredNamesAvailable} onChange={event => { setStoreError(""); setEditBillingEntity(event.target.value); }} />{editingStore.accountUnit.billingEntity && !editBillingEntity.trim() && <small>The saved billing name will be kept.</small>}</label><label>Effective invoice month<input type="month" min={malaysiaMonth()} value={editEntityMonth} onChange={event => { setStoreError(""); setEditEntityMonth(event.target.value); }} required /></label></div></fieldset> : <p className="store-access-note">{(editingStore.accountUnitCount ?? 0) > 1 ? "This store has multiple billing projects. Edit each company in Account." : "No Account setup is linked to this store yet. Set up its billing project in Account."}</p>)}
              <StoreLinkFields draft={storeDraft} update={updateStoreDraft} idPrefix="edit-store" />
              {accountSetupPreview && !accountSetupAvailable && <p className="store-access-note" role="status">Account setup is unavailable. Store details can still be saved.</p>}
              {storeError && <p id="edit-store-error" className="store-form-error" role="alert">{storeError}</p>}
              <button className="primary" disabled={saving || !storeDraft.name.trim() || storeDraft.projectLinks.some(projectLinkError)} aria-describedby={storeError ? "edit-store-error" : undefined} onClick={saveStore}>{saving ? "Saving…" : "Save store"}</button>
            </div>
          </div>
        </div>
      )}

      {(adding || editing) && (
        <div className="access-modal" role="dialog" aria-modal="true">
          <div className="access-editor card">
            <div className="access-editor-head">
              <div>
                <p className="kicker">
                  {adding ? "NEW ACCESS" : "USER ACCESS"}
                </p>
                <h3>
                  {adding
                    ? "Add portal user"
                    : editing?.displayName || editing?.email}
                </h3>
              </div>
              <button
                aria-label="Close"
                onClick={() => {
                  setAdding(false);
                  setEditing(null);
                  setUserError("");
                  userRequest.current = null;
                }}
              >
                ×
              </button>
            </div>
            {adding ? (
              <div className="access-form">
                <label>
                  Name
                  <input
                    value={newUser.displayName}
                    onChange={(e) =>
                      setNewUser({ ...newUser, displayName: e.target.value })
                    }
                  />
                </label>
                <label>
                  Email
                  <input
                    type="email"
                    value={newUser.email}
                    onChange={(e) =>
                      setNewUser({ ...newUser, email: e.target.value })
                    }
                  />
                </label>
                {isSuperAdmin && <label>
                  Role
                  <select
                    value={newUser.role}
                    onChange={(e) =>
                      setNewUser({ ...newUser, role: e.target.value as Role })
                    }
                  >
                    <option value="customer">Customer</option>
                    <option value="manager">Manager</option>
                    <option value="superadmin">Super Admin</option>
                  </select>
                </label>}
                {userError && <p className="access-error" role="alert">{userError}</p>}
                <button
                  className="primary"
                  disabled={saving || !newUser.email}
                  onClick={addUser}
                >
                  {saving ? "Adding…" : "Add user"}
                </button>
              </div>
            ) : (
              editing && (
                <div className="access-form">
                  <div className={isSuperAdmin ? "form-two" : "form-one"}>
                    <label>
                      Display name
                      <input
                        value={editing.displayName}
                        onChange={(e) =>
                          updateEditing({ displayName: e.target.value })
                        }
                      />
                    </label>
                    {isSuperAdmin && <label>
                      Role
                      <select
                        value={editing.role}
                        onChange={(e) =>
                          updateEditing({ role: e.target.value as Role })
                        }
                      >
                        <option value="customer">Customer</option>
                        <option value="manager">Manager</option>
                        <option value="superadmin">Super Admin</option>
                      </select>
                    </label>}
                  </div>
                  <label className="account-toggle">
                    <input
                      type="checkbox"
                      checked={editing.active}
                      onChange={(e) =>
                        updateEditing({ active: e.target.checked })
                      }
                    />
                    <span>
                      <b>Account enabled</b>
                      <small>Disabled users cannot access this portal.</small>
                    </span>
                  </label>
                  {isSuperAdmin && editing.role !== "superadmin" && <label className="account-toggle">
                    <input type="checkbox" checked={editing.canManagePermissions} onChange={event => updateEditing({ canManagePermissions: event.target.checked })} />
                    <span><b>Permission Settings</b><small>Allow this user to manage access for assigned users.</small></span>
                  </label>}
                  <fieldset>
                    <legend>Store access</legend>
                    {editing.role==="customer"&&isSuperAdmin&&<p>Live Calendar requires explicitly selected stores for this customer. All stores does not grant calendar access.</p>}
                    {isSuperAdmin ? <div className="access-choice">
                      <button
                        className={
                          editing.storeAccessMode === "all" ? "active" : ""
                        }
                        onClick={() =>
                          updateEditing({ storeAccessMode: "all" })
                        }
                      >
                        All stores
                      </button>
                      <button
                        className={
                          editing.storeAccessMode === "selected" ? "active" : ""
                        }
                        onClick={() =>
                          updateEditing({ storeAccessMode: "selected" })
                        }
                      >
                        Selected stores
                      </button>
                    </div> : <p className="access-scope-note">Selected stores</p>}
                    {editing.storeAccessMode === "selected" && (
                      <>
                        <div className="access-bulk-actions">
                          <span>
                            {editing.storeIds.length} of {data?.stores.length ?? 0}{" "}
                            selected
                          </span>
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                updateEditing({
                                  storeIds:
                                    data?.stores.filter(store=>editing.role==="superadmin"||!store.serviceStatus||store.serviceStatus==="active").map((store) => store.id) ?? [],
                                })
                              }
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              onClick={() => updateEditing({ storeIds: [] })}
                            >
                              Deselect all
                            </button>
                          </div>
                        </div>
                        <div className="access-check-grid">
                        {data?.stores.map((store) => (
                          <label key={store.id}>
                            <input
                              type="checkbox"
                              checked={editing.storeIds.includes(store.id)}
                              disabled={editing.role!=="superadmin"&&!!store.serviceStatus&&store.serviceStatus!=="active"}
                              onChange={() =>
                                updateEditing({
                                  storeIds: editing.storeIds.includes(store.id)
                                    ? editing.storeIds.filter(
                                        (id) => id !== store.id,
                                      )
                                    : [...editing.storeIds, store.id],
                                })
                              }
                            />
                            <span>
                              {store.name}
                              <small>{store.platform}{store.serviceStatus&&store.serviceStatus!=="active"?` · ${store.serviceStatus==="ended"?"Service ended":"Inactive"}`:""}</small>
                            </span>
                          </label>
                        ))}
                        </div>

                      </>
                    )}
                  </fieldset>
                  <fieldset>
                    <legend>Module access</legend>
                    {isSuperAdmin ? <div className="access-choice">
                      <button
                        className={
                          editing.moduleAccessMode === "role_default"
                            ? "active"
                            : ""
                        }
                        onClick={() =>
                          updateEditing({ moduleAccessMode: "role_default" })
                        }
                      >
                        Role defaults
                      </button>
                      <button
                        className={
                          editing.moduleAccessMode === "custom" ? "active" : ""
                        }
                        onClick={() =>
                          updateEditing({ moduleAccessMode: "custom" })
                        }
                      >
                        Custom access
                      </button>
                    </div> : <p className="access-scope-note">Custom access</p>}
                    {editing.moduleAccessMode !== "custom" && dashboardUploadOption &&
                      <div className="access-check-grid modules">{dashboardUploadOption}</div>}
                    {isSuperAdmin && editing.role !== "superadmin" && (
                      <button type="button" className="edit-access" onClick={() => updateEditing({
                        moduleAccessMode: "custom", enabledModules: [...STANDARD_CLIENT_MODULES], storeHealthSelection: false,
                        ...(dashboardUploadOption ? {canOpenDashboardUpload:false} : {}),
                      })}>
                        Set four standard modules
                      </button>
                    )}
                    {editing.moduleAccessMode === "custom" && (
                      <>
                        <div className="access-bulk-actions">
                          <span>
                            {editing.enabledModules.filter(id=>id!=="overview_leaderboard_all_stores" && id!=="health").length + Number(storeHealthChecked) + Number(Boolean(dashboardUploadOption && editing.canOpenDashboardUpload))} of{" "}
                            {grantableModules.length + Number(Boolean(dashboardUploadOption))} selected
                          </span>
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                updateEditing({
                                  enabledModules: grantableModules.filter(module =>
                                    !OVERVIEW_SECTION_IDS.has(module.id) || editing.enabledModules.includes(module.id)).map(
                                    (module) => module.id,
                                  ),
                                  ...(dashboardUploadOption && editing.active ? {canOpenDashboardUpload:true} : {}),
                                })
                              }
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateEditing({ enabledModules: [], ...(isSuperAdmin ? {storeHealthSelection:false} : {}), ...(dashboardUploadOption ? {canOpenDashboardUpload:false} : {}) })
                              }
                            >
                              Deselect all
                            </button>
                          </div>
                        </div>
                        <div className="access-check-grid modules">
                        {grantableModules.filter(module => !OVERVIEW_SECTION_IDS.has(module.id)).map(module => (
                          <label key={module.id}>
                            <input type="checkbox" checked={editing.enabledModules.includes(module.id)}
                              onChange={event => updateEditing({enabledModules: event.currentTarget.checked
                                ? [...editing.enabledModules, module.id]
                                : editing.enabledModules.filter(id => id !== module.id)})}/>
                            <span>{module.label}</span>
                          </label>
                        ))}
                        {dashboardUploadOption}
                        </div>
                      </>
                    )}
                    <fieldset className="overview-access-sections">
                      <legend>Overview sections</legend>
                      {editingHasOverview && !canEditOverviewSections && <p className="access-scope-note">Save Overview access first, then grant the sections this user needs.</p>}
                      <div className="access-check-grid modules">
                        {OVERVIEW_SECTION_MODULES.map(module => {
                          if (!isSuperAdmin && !grantableModules.some(option => option.id === module.id)) return null;
                          const id = module.id;
                          const custom = editing.moduleAccessMode === "custom";
                          const checked = canEditOverviewSections && ((custom ? undefined : editing.overviewSectionChanges?.[id]) ?? editing.enabledModules.includes(id));
                          return <label key={id}>
                            <input type="checkbox" checked={checked}
                              disabled={saving || editing.role === "superadmin" || (!custom && !isSuperAdmin) ||
                                !canEditOverviewSections || (!checked && !editing.active)}
                              onChange={event => {
                                const enabled = event.currentTarget.checked;
                                updateEditing(custom ? {enabledModules: enabled ? [...editing.enabledModules, id] : editing.enabledModules.filter(moduleId => moduleId !== id)} :
                                  {overviewSectionChanges:{...editing.overviewSectionChanges,[id]:enabled}});
                              }}/>
                            <span>{module.label}</span>
                          </label>;
                        })}
                        {canConfigureVoucherPerformance && <label title={OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.description}>
                          <input type="checkbox" checked={voucherPerformanceChecked}
                            disabled={saving || editing.role === "superadmin" || !canEditOverviewSections || (!voucherPerformanceChecked && !editing.active)}
                            onChange={event => setVoucherChoice(event.currentTarget.checked)}/>
                          <span>{OVERVIEW_VOUCHER_PERFORMANCE_PERMISSION.label}</span>
                        </label>}
                        {(isSuperAdmin || grantableModules.some(module => module.id === "health")) && <label>
                          <input type="checkbox" checked={storeHealthChecked}
                            disabled={saving || editing.role === "superadmin" || !canEditOverviewSections || !editing.active ||
                              (!isSuperAdmin && !editing.hasExplicitStoreHealth)}
                            onChange={event => isSuperAdmin ? updateEditing({storeHealthSelection: event.currentTarget.checked}) :
                              updateEditing({enabledModules: event.currentTarget.checked ? [...editing.enabledModules, "health"] : editing.enabledModules.filter(id => id !== "health")})}/>
                          <span>Store Health</span>
                        </label>}
                        {isSuperAdmin && (editing.role === "manager" || editing.role === "superadmin") &&
                          editing.canViewNotificationCenter !== undefined && <label>
                          <input type="checkbox" checked={editing.role === "superadmin" ||
                              (canEditOverviewSections && originalEditingUser?.role === "manager" && editing.canViewNotificationCenter)}
                            disabled={saving || editing.role === "superadmin" || !canEditOverviewSections ||
                              originalEditingUser?.role !== "manager" || (!editing.canViewNotificationCenter &&
                                (!editing.active || !editing.enabledModules.includes("packages")))}
                            onChange={event => updateEditing({canViewNotificationCenter:event.currentTarget.checked})}/>
                          <span>Notification Center</span>
                        </label>}
                      </div>
                      {canConfigureVoucherPerformance && editing.role !== "superadmin" && canEditOverviewSections && (
                        <div className="access-scope-note">
                          {voucherChoice === "default" ? (editing.moduleAccessMode === "role_default" ? "Voucher Performance follows the client default." : "Voucher Performance requires an individual grant in Custom access.") : <>
                            Voucher Performance uses a user override. {editing.moduleAccessMode === "role_default" &&
                              <button type="button" className="edit-access" disabled={saving} onClick={()=>setVoucherChoice("default")}>Use client default</button>}
                          </>}
                        </div>
                      )}
                        {editing.moduleAccessMode === "custom" && editing.enabledModules.includes("overview_leaderboard")&&<label>Leaderboard stores
                          <select value={editing.enabledModules.includes("overview_leaderboard_all_stores")?"all":"assigned"} onChange={event=>updateEditing({enabledModules:event.target.value==="all"?[...editing.enabledModules.filter(id=>id!=="overview_leaderboard_all_stores"),"overview_leaderboard_all_stores"]:editing.enabledModules.filter(id=>id!=="overview_leaderboard_all_stores")})}>
                            <option value="assigned">Assigned stores only</option>
                            {(isSuperAdmin||access?.grantableModules.includes("overview_leaderboard_all_stores"))&&<option value="all">All participating stores</option>}
                          </select>
                        </label>}
                    </fieldset>
                  </fieldset>
                  {userError && <p className="access-error" role="alert">{userError}</p>}
                  <button
                    className="primary"
                    disabled={saving}
                    onClick={saveUser}
                  >
                    {saving ? "Saving…" : "Save user access"}
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
