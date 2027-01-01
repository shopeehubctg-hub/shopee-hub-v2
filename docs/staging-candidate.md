## 31 December 2026 — Same Price Every Day on package cards

The Package integration queue adds `codex/package-same-price-label` (`69c64b2`), based on main `ed5ab3e`, to fixed Staging `4bea6ef`. The existing combined price row uses the label **Same Price Every Day** when the package has a saved uniform pricing mode. Its amount and stored date range are shown together. The Zeero CNY read-only review stays on this Staging candidate.

The feature uses existing package fields. The feature tests, integrated package display checks and Next.js build cover the preserved dates and the separate three-period presentation. Fixed Staging uses independent Supabase `ubjfuveoqbvouryldqfu`. Production approval remains a separate gate.

## 31 December 2026 — Zeero CNY read-only review

Fixed Staging combines the Package queue's tested campaign-card candidate `5d3d90b` and the separate review-only branch `codex/zeero-cny-staging-review` (`8b3b2dc`). The review uses the existing package cards and is restricted to active Staging Super Admin accounts on the fixed hostname. Its input is scoped to the Vercel Preview environment for the `staging` branch. No customer pricing data is stored in this repository, Supabase or Sheets by the preview.

The review-only branch and configuration are separate from the eventual Production PR for campaign-card presentation.

## 31 December 2026 — Monthly package card prices and Campaign dates

The Package integration queue adds feature `codex/package-card-campaign-months` (`ede0763`) from main `36c87f6` to fixed Staging on top of `3a64119`. Three-period monthly cards show Normal 1–15, Campaign, and Normal 16–end with separate amounts even when equal. Campaign dates stay inside the existing Malaysia or multi-market pricing panel, grouped by month and labeled from saved date windows. Cross-month Double Day lead-ins are listed under their event month. Dates, amounts, version history, and data contracts are read as before.

Feature checks 44/44 and the Next webpack build passed. Integrated checks 49/51 passed, including both January/February windows, same-price periods, and the Staging isolation guard. The same two Long-Term interaction assertions fail on the unchanged Staging base. Staging uses the existing isolated Supabase project `ubjfuveoqbvouryldqfu`; this candidate adds no schema or data changes.

Fixed Staging deployment verification, actual UI/UX and final functional QC are recorded in the delivery handoff. Production PR and deployment require separate approval.

## 8 December 2026 — Verified Google Sheets writer for monthly reports

This candidate adds the tested Google template chart fixes from `codex/payment-gateway-monthly-automation` at `ec4dfa6` to fixed Staging `79baa33`. The delegated Google runner separately read all 32 November source files and created and replayed a labelled QA workbook with two synthetic stores and three charts. No Google workbook or credential is configured in Staging. The portal's signed synthetic import remains on the isolated Staging database. The recurring Production schedule awaits long-term Google authorization and Production approval.

## 8 December 2026 — Signed monthly Payment Gateway import

This candidate adds `codex/payment-gateway-monthly-automation` at `22b122d` to fixed Staging `e2da662`. The scheduled Payment Gateway POST can reach its own HMAC verification without a browser session. The same browser session checks apply to report views and other APIs. The release includes delegated Google OAuth support for the monthly runner and excludes verified Singapore roster entries from Shopee MY coverage. The existing isolated database and other Staging features apply to this candidate. Fixed-host signed import, store report read-back, and Production approval are separate release gates.

## 8 December 2026 — Store-scoped Payment Gateway access

Payment Gateway feature commits through `f153584` open the report to active Dashboard users and use each account’s current store assignments for the page, JSON and Excel. An ordinary account with Dashboard-wide store scope requires an enabled shop assignment at the store’s current service-access version. Account roles, store assignments and existing Orders rules are evaluated as before. This candidate preserves the prior layout and fulfillment workflow and uses the existing isolated Staging schema. Actual restricted-user and fixed-host checks follow deployment.

## 8 December 2026 — Payment Gateway table layout

Payment Gateway feature commit `02dac08` keeps the report table inside its own column and stacks the chart beneath it when the content area is narrow. The change follows combined candidate `e821554` and retains its existing functionality and database schema. Thirty-three combined automated checks passed. Actual fixed-host layout and download checks follow deployment.

## 8 December 2026 — Payment Gateway and existing fulfillment workflow

The combined candidate adds Analytics → Payment Gateway from `codex/payment-gateway-monthly` (`bfe1219`) on top of fixed Staging `0f1f648`. The pending fulfillment-sheet and Overview completion flow remains in this candidate. Recheck both flows in fixed Staging. Local regression checks cover Payment Gateway, store scope, Late Shipment and package export.

The reviewed additive Payment Gateway schema is installed only in `ubjfuveoqbvouryldqfu` for this candidate (Staging migration receipt `20261208083737`). An isolated synthetic SQL transaction verified lease ownership, retry, stale versions, scoped read-back and rollback, leaving zero payment report rows. Actual browser UI/UX and final Function QC remain pending. Production approval and release are separate.

## 3 December 2026 — Direct Package Updates list

`codex/overview-package-updates-direct-list` (`c3c73eae1380a4bd50d8f8f3dd63c856b46cfaf2`) shows pending package updates in one list on Overview. The newest five rows open their own package history directly. Existing per-account read receipts and Package actions are reused. This is a Staging review candidate.

## 3 December 2026 — Packages & Pricing branding

`codex/package-brand-blue` (`91007780ddc14becf3febb0b9c677f130d14b72c`) applies the same module-hero blue gradient as Price Calculator to the compact Packages & Pricing header. Main action and dropdown contrast adjusted for the blue surface. Fixed Staging candidate.

## 3 December 2026 — Package handling location and Overview return

`codex/package-handling-navigation` (`7c0dbf5a42019b1e6e809bbdd3102fda3766a39d`) moves the exact-version action to Packages & Pricing Grid/List and leaves Overview as a read-only queue. Returning from a Package Updates link restores the previous Overview project; manual project changes keep their normal behavior. Leaderboard permission and All Stores scope are unchanged. Fixed Staging only.

## 3 December 2026 — Package update actions and shipment freshness follow-up

Combines `codex/package-update-handling` (`996fb3a66f8491c927898dffac8b9658a5e59e9b`) and `codex/late-shipment-freshness-banner` (`d01526d95772e4b05435189222c356b26af888b8`) on fixed Staging. The package detail list uses its existing exact-version account receipts as completion. Grid shows current New or Updated badges in the top-right; Overview retains only pending updates. Late Shipment shows today's list with an amber indicator and a dated previous batch only when today's list has not been imported. Existing APIs and database schema are reused.

Actual UI/UX review and final functional QC apply to this fixed-Staging revision. The Staging database remains `ubjfuveoqbvouryldqfu`. Production is outside this candidate's current authorization.

## 3 December 2026 — Package workspace review and Late Shipment presentation

Fixed Staging combines `codex/package-review-followups` (`513a3bb9110ab6d65e277bfca47b390707428a13`) and `codex/late-shipment-presentation` (`780bcf7e7927ffb5617d07ff15d5e346e2ddc8aa`) with the previous Staging candidate. Packages restores the four summary cards and button filters, keeps the streamlined header, exports explicit store scope and separate market-local start/end cells, and shows recent package change labels in the store's Grid and List. Overview uses the existing package read receipts. Late Shipment keeps the Today and Latest import behavior, permission scope, and the Staging-only example controls.

This candidate requires actual fixed-Staging UI/UX review followed by final functional QC. This commit does not record either gate as passed. The Staging Supabase is `ubjfuveoqbvouryldqfu`; the existing Package Updates read-receipt schema is reused. No Production release is included.

# Fixed Staging candidate — 2 November 2026

## 6 November — manual whole-month price source correction

Package queue feature `codex/package-manual-uniform-price-20261106` at `da9e648ce620dea6a11287a1b8c7ead5c7037161`, based on main `45abc8d2c944b5194b2ea6f83139579843fa96c0`, is integrated onto Staging `c45cba822c2237fbd4cefafcd5bae77a2220ffa9`. Existing Xero, Account, permissions and sign-out changes are retained. Manual single-package creation hides and does not require the Calculator-only source selector; genuine three-recommendation handoffs keep source selection and all calculation evidence.

Feature validation: 12 focused component/pricing tests, TypeScript, Next webpack build and diff checks PASS. No Supabase changes, migrations, business-data copying or cleanup. Independent Staging DB remains `ubjfuveoqbvouryldqfu`. Actual fixed-Staging UI/UX and Function QC remain pending until the deployed page is reviewed; automated checks are not these gates. No Production PR, merge or deployment for this fix. Release notes: `docs/releases/package-manual-uniform-price-20261106.md`.

## Store master and service status — 3 November 2026

Integration starts from main `1b0d347` and preserves Staging `5efafda`, including Xero, Registered Names and Package work below. Store status feature `39bd252` was integrated as `60c2b2a`; the only conflict combined Billing identity and service-status Store fields. `e77e0a3` retains existing saved currency for later mapping/name/fee edits, preventing imported SG units from failing future saves.

Independent Staging data only: 58 Sheet clients imported as November-effective name versions (44 Billing known), with all six source columns retained in the existing request receipt. Fourteen exact unique Shop identities received explicit mapping versions; all October history remains. SkinDae SG display label now follows the Sheet. No new store, invented fee/invoice, deletion, real service-status change or Production write occurred.

Store lifecycle schema and actual rollback tests PASS; all real stores remain Active/version 0. Combined Node 24 build PASS. Focused status/access, Calendar, Account names and currency tests PASS. The pre-existing delegated Rate Card GET expectation (200 versus actual 403) remains separately documented and is not represented as passed. Actual UI/UX and final function QC are pending for this combined deployment.

Production data import remains gated: existing Store-based billing setup and legacy roster clients need an explicit canonical-unit crosswalk first; never copy the Staging manifest or overwrite currency/financial history. ILADY SG has contradictory existing MY metadata, and KATA SG has no supplied Shop Name. These remain pending rather than being guessed.

Store Status actual UI/UX PASS on `8734869`, followed by independent final function QC PASS (mock API plus actual rollback-only Stage identities; no real store stopped and no ordinary-user browser-login claim). Account crosswalk `5f3fbb5` separately received Database Structure code GO, independent 55/55 checks, TypeScript/lint and combined Node24 build PASS. It reuses only six audited November-effective canonical SG unit configurations, preserves source Client provenance, and leaves all ledger-backed rows/history/FX and raw Xero bindings intact. Actual Account visual/readback review and final function QC remain pending for the next combined deployment.

Retains Xero/Account from integration base 6213e0c7c4d772e354ebc848a1c0d9e385a4d5f2 and Package order fix PR #47. User authorized combined Staging; no Xero files enter the Package main PR.

Start Date feature: codex/package-start-date-lock-20261102 at d0b5652176ecafcaf9ca236f79cfbf115842dc3f. Future custom Campaign start remains editable; started market/day-type origins are preserved. Automated 57/57 PASS; webpack/TypeScript build PASS; Database Structure/final guard PASS. Actual UI/UX and function QC in progress, required before main merge.

Fixed Staging: https://shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app/
DB only ubjfuveoqbvouryldqfu. No Production auth/data replication.

Account Store Name matching: codex/account-invoice-store-matching at 123f7cdd55e67552155e47a5a740faabf7b92870. Includes queued Registered Name (Platform/Billing) prerequisite28e008c8. Fresh explicit STORE NAME evidence drives per-invoice matching; unknown/conflicting/multi-store invoices remain pending. Stage names and evidence migrations applied, actual rollback checks PASS. Automated186 related checks and TypeScript PASS. Actual fresh source review, UI/UX and final function QC pending. No Production release authorized.


## Three pricing modes — 4 November 2026
User approved combined review with current permission work. Feature codex/calculator-three-period-pricing at 331c009d832340b9f46bd0d637f9cd4504585d76 is integrated on Stage base 1526c4ed5f178eb4b8652f3eb08dc1db20e0d4bc. Canonical Normal availability + versioned early/late price rule, immutable Calculator period evidence, single/batch/Excel/reprice/History all retain explicit mode. No DDL/backfill/business data copying/deletion. Stage DB only ubjfuveoqbvouryldqfu.
49 feature/regression checks, TypeScript and webpack build PASS before integration. Permission UI/API and Xero runtime versions retained from Stage during conflict resolution; no Stage feature replaced by main's older presentation. Combined 40 checks PASS (feature + store-scope + permission UI); combined Next webpack / TypeScript build PASS. Real UI/UX and Function QC PENDING; Chrome page execution timed out and deployment connector has403; user confirmed Chrome is busy and deferred real browser checks. No Production PR/release authorized for this candidate.

## Three pricing modes live verification follow-up
Feature code d53f941; review notes 93b9013. Fixed Staging code deployment 8e7f21a (dpl_4yNngHnrSqqpaFYXfj9mWjJv2YM5) READY, exact alias verified by authenticated CLI. User manually logged into a separate Staging-only Chrome profile as Super Admin. Authenticated health confirms independent ubjfuveoqbvouryldqfu. Desktop1440/mobile390 Calculator UI review PASS after scoped Price Goal fit fix. Actual mode switching, selected two-package handoff, Excel download, single and batch synthetic creation, persisted History, late-only repricing and locked started dates verified. Duplicate SKU/retry409 and anonymous401 verified. Full Function QC remains PENDING ordinary-customer module/store permissions and relogin. No ordinary-user browser pass is claimed. All prior permission/Xero changes retained; no Production PR, main merge, release or cleanup. See docs/releases/three-period-pricing-20261104.md for limits and test evidence. This paragraph supersedes the resolved Chrome/connector blockers above.

## Fixed three-price Calculator — 5 November 2026

Queued feature `codex/calculator-fixed-three-prices-20261105` at `aa174b7e6ee2e4f7f7f2c1a2f8f4e2236409797b` is combined with Stage base `59a09c260892a4e228bf4e9b912b39143cca01bc`. The merge retains all preceding Store permission/service-status, Account and Xero changes. Calculator now always returns three recommendations without a mode selector; new single/batch creation selects either uniform or early/Campaign/late application. Excel uses one Original + three Disc layout per market with the existing two entry tabs, Product Library and 20 items. Uniform application records its explicit source and retains all three original calculations. Legacy two-price package reads/edits/repricing remain supported without conversion.

Database Structure review: reuse existing canonical tables and immutable export payloads; no DDL, backfill, customer-row copying or deletion. Independent Staging only `ubjfuveoqbvouryldqfu`. Focused automated checks 27 PASS; TypeScript and webpack build PASS before integration. Combined check/deployment evidence is recorded in the handoff; a Git update alone is not a verified fixed-alias deployment.

Actual UI/UX and Function QC: PENDING USER by explicit request. The prior candidate's browser PASS is not carried forward to this changed version. No real-browser QC, ordinary-customer login claim, Production PR/main merge or Production deployment is performed. Release notes: `docs/releases/calculator-fixed-three-prices-20261105.md`. Vercel connector access currently fails 404; prior local login returns invalid-token 403. Fixed alias verification remains blocked pending authorized Vercel session recovery.

## 5 November — approved release supplement
Feature branch codex/release-fixed-three-platform-voucher-20261105. Preserves all existing Staging permissions/Xero work; only adds the accepted By Product Name batch default and scoped Supabase-backed Platform Voucher lookup. Stage database ubjfuveoqbvouryldqfu: nullable late_month_average migration applied; 35 independently mapped source Sheet rows imported and read back with zero mismatches. Main base 0e4a22a941e643ef09e5fff4dbff6abb5822aa86. User accepted the three-price workflow/UI and explicitly approved Production on 5 November. No agent browser QC repeated. 30 focused tests, TypeScript and webpack build PASS on release source. Production delivery only through GitHub PR/main automatic Vercel release.


## 5 November — same-price summary display fix

- Package integration queue: `codex/package-same-price-summary-20261105`, feature commit `8c6e767ac6af421c9ba773c942a1ff2a5f7d8ddc`, based on Production `fed634cc32b3743c120c820122a491ff985c16b0`.
- Integrated onto Staging `97061a530a711cc850fc4c49e1d002517a311b53`; retain the current permissions/Xero candidate and Platform Voucher supplement.
- Same early-month, Campaign and late-month prices collapse to one price/Original/Period per market; differing prices remain detailed. Display-only: no schema or saved customer records changed.
- 9 component checks, 10 pricing checks, TypeScript and feature build PASS. Existing country-filter test has the same stale-selector failure on the unchanged Production baseline; recorded in release notes.
- Actual UI/UX and Function QC await user review at the fixed Staging entry. Production PR, merge and deployment are not executed for this fix.
- Release notes: `docs/releases/package-same-price-summary-20261105.md`.

## Package pricing cards — 31 December 2026

- Feature: `codex/package-price-card-periods` at `6285c2f29fe6ceb725ee4ab8984f101664a319f7`.
- Matching selling prices across every market use one Same Price Every Day line. Split prices are displayed independently. Early Bird shows the saved Campaign windows by event and month.
- The existing fixed-Staging Super Admin review route includes a read-only package card comparison via its pricingCards option. It uses a server-only Preview variable scoped to the staging branch. No package records or schema are changed.
- Production is gated on UI/UX acceptance, Function QC and explicit user authorization.

## Restore expired packages as drafts — 2 January 2027

- Campaign extension candidate `706b824e6b43bf5220bad5bb7f28a8422056f501` adds a month selector with Double Day, Mid Month Madness and Payday. Upcoming store-local selections are validated against the Normal dates across all selling markets and reuse the saved Campaign prices. Saved and custom dates are still accessible.
- Current feature candidate: `codex/restore-expired-packages` at `999d4eb9f643d561f6ac76750f94d32b3f4a7a9f`. Edit Dates retains the original Normal start. Set as Long-term Package opens the final Normal period in each selling market and retains the stored Campaign schedule and prices. Finite Monthly extensions keep calendar-month rows. Later edits use the ongoing Normal price and preserve earlier saved periods.
- Candidate: `codex/restore-expired-packages` at `26c481dfbd4819a1daa219308575e3a1c12c8807`.
- Super Admin and scoped Manager access. Restore the same package as a Draft, preserve all existing versions, and allow date-only editing before explicit publication.
- Reuses existing tables and immutable version history. No migration, catalog write, or external Sheet delivery during restoration or date editing. Staging publication uses its existing isolated receipt.
- Auth diagnostics already in the Staging base are retained. Production release and hosted UI acceptance are pending.

## Package selection actions — 2 January 2027

- `codex/package-bulk-actions` at `b4dfb7e46d9c59dd48623f4e478cc37fa5104445` follows the Restore candidate in the Packages integration queue. The selected-package action bar is above Grid and List. Managers and Super Admins can restore selected Expired packages or move saved Drafts to Expired in their permitted stores. Fulfillment keeps its 100-package limit and same-store, latest-synced requirements.
- A move appends a version and audit entry. An unpublished draft can return to its original editing mode with its saved photos and details. No database migration or external Sheet write is needed to move or restore a draft. Production requires separate approval after fixed Staging validation.

## Client draft confirmation and sticky package actions — 2 January 2027

- `codex/client-package-draft-expiry` at `d509cae17c1f9dc6a13d08af6c2631ddb656e3e3` follows the package selection candidate. Clients with Packages access may confirm moving eligible saved drafts in their assigned stores. The notice directs them to a Shopee Hub Specialist to restore the package. The Specialist uses the existing Manager or Super Admin role.
- Select All, the selected count and the available actions remain in the same sticky toolbar while scrolling the Grid or List. On mobile it sits below the dashboard navigation.

## Edit Original Price — 2 January 2027

- `codex/package-original-price-edit` at `2890bfc722ffc820000a2c46cecce319cd661b7b` joins the existing Packages queue candidate.
- Super Admins and Managers can edit an active or scheduled package's Original Price, one authorized selling market at a time. View History records the old and new amounts, account and time. The form requires no reason.
- Prices below the highest saved selling price for that market are rejected. Package dates, selling prices and SKUs carry over to the new version. Staging uses its isolated Supabase and History receipt.

## Original Price in Edit / Modify Package — 2 January 2027

- `codex/package-original-price-inline` at `de375c51e2b6a5d349b4d55ce582dcb8d51b2218` updates the queued Packages candidate.
- Super Admins and Managers can edit each permitted market's Original Price directly in the existing Edit / Modify Package form and save with Save Changes. View History records the before and after amounts automatically.
- Client permissions, started date rules and listing SKU validation continue to use the existing package policy. Staging uses the isolated History receipt. No migration is required.
