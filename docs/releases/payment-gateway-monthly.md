# Shopee MY Payment Gateway

Analytics → Payment Gateway is available to active Dashboard users. Every report and Excel request checks the active tenant, verified Shopee MY market and the viewer’s current store assignment. Ordinary users with Dashboard-wide store scope need an explicit assignment for a Payment Gateway report. The view has its own access rule. Existing Orders and other feature permissions are evaluated as before. Production Super Admins can open the master Google Sheet. The fixed Staging hostname shows labeled November samples for active, verified Shopee MY stores in each viewer’s existing scope. October remains available as an awaiting-report example for the original Super Admin preview stores.

## Fixed Staging evidence — 8 December 2026

Fixed Staging runs combined candidate `e821554`, with Payment Gateway runtime `bfe1219` based on `origin/main` at `c4e489b`. The candidate retains the existing fulfillment completion flow. Vercel reported a successful build, and the fixed-host readiness endpoint returned `staging`, `ubjfuveoqbvouryldqfu` and a reachable database.

Thirty-three combined local tests and the Next.js build passed. The reviewed SQL migration was applied to the isolated Staging project under receipt `20261208083737`. Both tables have RLS, no direct client-read grants and service-role reads. Isolated SQL verified lease ownership, duplicate replay, stale-version rejection and scoped read-back. The rollback test left zero rows before separate labeled fixtures were added.

The actual fixed-host Super Admin session showed AgePros with 48 orders and 16 SPayLater, Humeal with 24 orders and zero SPayLater, and an October awaiting-report state. The actual Excel downloads contained the matching store totals, the test label and two or one native doughnut charts. At 390 px, each chart rendered below its table and the page fit the viewport. The combined fulfillment test downloaded the synthetic Mizino package workbook and cleared only that package's Overview item; the neighboring synthetic item remained visible.

**Fixed Staging UI/UX PASS. Dashboard Function QC PASS.** The isolated QA Manager signed into fixed Staging with six assigned test stores. With Orders disabled, the API denied its own store and the menu omitted Payment Gateway. With Orders temporarily enabled, its TEST Control MY report and native Excel reconciled to six orders and two SPayLater, including after refresh. Direct requests for the AgePros report and Excel were denied, and All Stores returned the single-store prompt. The temporary Orders grant was restored to disabled, all six store assignments were preserved, and the restored denial was verified in the browser.

The page and the initial November publication are ready for the user’s Production decision. The recurring signed Google-to-Dashboard job still needs its scoped credentials and end-to-end verification before activation.

### Report text and chart layout correction

Fixed Staging candidate `6f1223d` runs layout fix `02dac08`. The shared dashboard table rule had forced both report tables to 900 px, extending them behind their charts. The report now keeps tables within their assigned column and stacks the chart below the table when the available content width is 600 px or less.

**Fixed Staging layout UI/UX PASS.** The actual AgePros payment and instalment panels were measured at viewport widths of 1280, 1024, 768, 390 and 320 px. Both tables fit their column, and every chart stayed outside the table bounds. The 1280 px and 1024 px layouts were side by side. At the three narrower widths each chart rendered below its table. The fixed-host AgePros Excel still contained 48 orders, 16 SPayLater and two native charts. Humeal still showed one chart, and October still suppressed download in the awaiting-report state. The combined build and 33 regression tests passed. The deployed change is confined to the Payment Gateway view and stylesheet.

### November Staging sample coverage

The isolated database `ubjfuveoqbvouryldqfu` now holds labeled, synthetic November samples for 41 active Shopee MY stores in the main Staging tenant. Twelve samples have zero SPayLater orders. Store access and prior versions were preserved. Existing records were skipped by the versioned publication RPC, and all preview rows have null Google workbook IDs. Actual fixed-host browser checks covered Berlanco, MCS and Humeal, and the Berlanco Excel opened with the sample label and two native charts. This data-only change uses the existing schema and fixed Staging code `6f1223d`.

### Store-scoped release access

Fixed Staging `e2da662` runs the final access policy from `f153584`. An actual signed-in ordinary QA account with Orders disabled could open Payment Gateway, see its own six sample orders (two SPayLater), and download the matching workbook. The approach preserved the hidden Orders entry, and direct report and XLSX requests for an unassigned store returned access denied. Payment Gateway remained available after refresh. The dashboard displayed the same report tables, labels and charts with the tested layout.

The 35 combined tests and the lint and TypeScript checks passed. Focused tests also passed for inactive membership, inactive tenants, store reassignment, missing or disabled explicit assignments, stale service versions, and Super Admin-only master workbook links. A Production preflight found one ordinary Dashboard-wide account without explicit store assignments. Its Payment Gateway entry is present, and per-store reports require a current explicit assignment. The 32-store November import and dashboard release were explicitly approved.

## Read-only benchmark

```powershell
node tools/payment-gateway-monthly.mjs --month 2026-11 --raw-dir <november-xlsx-folder>
```

The November reference is 32 stores, 5,489 released orders and 2,221 SPayLater orders. A read-only comparison matched the source counts to each of the 32 current Google tabs, the Google Summary and 32 distinct active Malaysia store IDs. A local PostgreSQL rehearsal of the initial November publication verified the same totals, no extra versions on a replay and atomic rollback on a deliberately incorrect total. The job uses the Malaysia payout date, unique order IDs and the seller username from Summary. A verified header-only workbook can establish zero. A missing, ambiguous, malformed or out-of-period report stays pending.

## Fixed Staging acceptance

Apply the reviewed migration on the isolated Staging database after the repository's Database Structure authorization. Keep the currently reviewed Staging candidates in the integration branch. Test AgePros, Humeal and the October pending state in the browser at desktop and mobile widths. Open the downloaded workbooks. Using a store-limited account, verify the permitted store can load and download its own report and receives HTTP 403 on both endpoints for a sibling store. Confirm the Google master link is absent.

For the signed Staging importer, configure only the Staging tenant, active Super Admin actor and Staging secret in the isolated environment. Use a synthetic payload with `synthetic: true`, a completed month and a resolved test store. Call `acquire`, `resolve`, `publish`, `read` and `release` with the same month and lease UUID where applicable. Verify a second lease owner receives HTTP 409, duplicate publication returns `unchanged`, a stale version or wrong store is rejected, and the active version is returned after reload. Use no Google workbook IDs or raw reports for these Staging writes.

Record actual fixed-Staging UI/UX and final functional QC results before requesting Production approval.

## Monthly run after Production approval

### Signed import rehearsal — 8 December 2026

Fixed Staging candidate `79baa33` passed the signed November replay for two synthetic reports. AgePros read back 48 orders and 16 SPayLater. Humeal read back 24 orders and zero SPayLater. The report versions stayed at 1. The same Preview rejected an invalid signature, a second lease owner, a wrong store, a stale report version, and a workbook ID in a Staging request. The reviewed isolated database also passed a first-publication and rollback rehearsal without persisting the fixture. The ordinary Staging account downloaded and opened its shop's Excel with 6 orders, 2 SPayLater and 2 charts. The second assigned shop showed the November awaiting-report state. Twenty-two local tests passed.

The actual November Finance archive, published Google Sheet and Production read-back agree for the 32 published stores. BioTech by Swissmed and CTG4u Malaysia had no November Income Released file in the reviewed archive. The existing monthly workbook was checked without creating a duplicate.

The Shopee Hub account completed Google consent in Testing mode. The delegated runner downloaded and reconciled all 32 November source files from Drive. The workbook writer created and read back a labelled QA Google Sheet in the designated report folder with a Summary, two synthetic store tabs and three doughnut charts. The rerun used the same workbook and charts. The template chart metadata is loaded separately from the cell format ranges, and chart updates use the Sheets API anchor field mask. Twenty-five local tests passed. The test workbook was kept separate from the established November report and was not linked to either Dashboard environment. Qualified long-term Google authorization and an approved Production release are still required for the recurring schedule.

Set `PAYMENT_GOOGLE_CREDENTIALS` to the runner's protected Google credential file. For a My Drive destination, use offline OAuth for the approved dedicated Google account (`authorized_user` with a refresh token). For an organization-owned Shared Drive, a service account can also be used. Grant the account read access to the Shopee MY source folder, source roster and Sheet template, and write access to the designated output folder. The dashboard uses the Production tenant and active Super Admin actor configured in Vercel. Store the matching import secret separately in the runner and Vercel. Keep credential files outside the repository.

Schedule the previous complete month run on the 3rd at 09:00 Asia/Kuala_Lumpur, after the existing day-1 archive. Use `node tools/payment-gateway-monthly.mjs --publish`. The same report month has one publication lease. Each verified store's Google tab is read back, then the published Dashboard version is read back and compared. The job prints the workbook link and lists published, missing and review-required stores. Exit 2 means the run requires review even if individual stores succeeded.

After a missing source is archived, use `node tools/payment-gateway-monthly.mjs --publish --month YYYY-MM --store SELLER_USERNAME`. A monthly workbook with the same title and no automation marker requires an explicit review before adoption. An identical source is a Dashboard no-op and a newer accepted source gets a new historical version. A failed run can be retried after its lease expires or releases.
