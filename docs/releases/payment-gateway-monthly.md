# Shopee MY Payment Gateway

The existing store selector sets the scope for Analytics → Payment Gateway. This view reuses the Orders module grant and checks current store membership again for every report and Excel request. Production Super Admins can open the master Google Sheet. The fixed Staging hostname shows labeled examples for AgePros and Humeal to Super Admins, including October awaiting a report.

## Staging queue status — 8 December 2026

The implementation is on `codex/payment-gateway-monthly` at code commit `ac7fe88`, based on `origin/main` at `c4e489b`. The earlier Packages header and Overview Package Updates list have release evidence in PRs [#80](https://github.com/shopeehubctg-hub/shopee-hub-v2/pull/80) and [#81](https://github.com/shopeehubctg-hub/shopee-hub-v2/pull/81).

Fixed Staging at `0f1f648` also contains the later fulfillment completion flow from `d5fb3e1` and its follow-up `bdc2c28`. It changes when a package update clears from the Overview list. The released checks above cover earlier revisions. The later fulfillment behavior is still absent from main, and no final acceptance for it was located. Payment Gateway waits for that shared-workflow review and requires a fresh main and Staging check before integration.

The 10 focused tests and the production-mode Next.js build passed locally. Local PostgreSQL verified tenant isolation, lease ownership, an identical replay, a newer report version and rejection of stale writes. The November source snapshot matched 32 distinct active MY stores in the Staging registry. A read-only check confirmed the two Payment Gateway tables are still absent from the isolated Staging database.

Fixed Staging UI/UX and functional QC remain pending. Production PR, deployment and schedule activation follow the repository approval sequence.

## Read-only benchmark

```powershell
node tools/payment-gateway-monthly.mjs --month 2026-11 --raw-dir <november-xlsx-folder>
```

The November reference is 32 stores, 5,489 released orders and 2,221 SPayLater orders. The job uses the Malaysia payout date, unique order IDs and the seller username from Summary. A verified header-only workbook can establish zero. A missing, ambiguous, malformed or out-of-period report stays pending.

## Fixed Staging acceptance

Apply the reviewed migration on the isolated Staging database after the repository's Database Structure authorization. Keep the currently reviewed Staging candidates in the integration branch. Test AgePros, Humeal and the October pending state in the browser at desktop and mobile widths. Open the downloaded workbooks. Using a store-limited account, verify the permitted store can load and download its own report and receives HTTP 403 on both endpoints for a sibling store. Confirm the Google master link is absent.

For the signed Staging importer, configure only the Staging tenant, active Super Admin actor and Staging secret in the isolated environment. Use a synthetic payload with `synthetic: true`, a completed month and a resolved test store. Call `acquire`, `resolve`, `publish`, `read` and `release` with the same month and lease UUID where applicable. Verify a second lease owner receives HTTP 409, duplicate publication returns `unchanged`, a stale version or wrong store is rejected, and the active version is returned after reload. Use no Google workbook IDs or raw reports for these Staging writes.

Record actual fixed-Staging UI/UX and final functional QC results before requesting Production approval.

## Monthly run after Production approval

Provision the runner with a Google service-account credential path in `PAYMENT_GOOGLE_CREDENTIALS`, read access to the Shopee MY source folder, source roster and Sheet template, and write access to the user's output folder. The dashboard uses the Production tenant and active Super Admin actor configured in Vercel. Store the matching import secret separately in the runner and Vercel. Keep credential files outside the repository.

Schedule the previous complete month run on the 3rd at 09:00 Asia/Kuala_Lumpur, after the existing day-1 archive. Use `node tools/payment-gateway-monthly.mjs --publish`. The same report month has one publication lease. Each verified store's Google tab is read back, then the published Dashboard version is read back and compared. The job prints the workbook link and lists published, missing and review-required stores. Exit 2 means the run requires review even if individual stores succeeded.

After a missing source is archived, use `node tools/payment-gateway-monthly.mjs --publish --month YYYY-MM --store SELLER_USERNAME`. A monthly workbook with the same title and no automation marker requires an explicit review before adoption. An identical source is a Dashboard no-op and a newer accepted source gets a new historical version. A failed run can be retried after its lease expires or releases.
