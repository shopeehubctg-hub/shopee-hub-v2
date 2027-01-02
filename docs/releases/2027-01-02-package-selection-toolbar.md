# Sticky package selection and actions

The action bar stays at the top as users scroll through package cards or the List view. It shows Select All, the selected count and the action for the current view.

| Package view | Action |
| --- | --- |
| Published, eligible packages | Generate Fulfillment Sheet |
| Saved Drafts | Move to Expired |
| Eligible Expired packages | Restore to Draft |

Clients with Packages access can confirm moving eligible saved drafts in their assigned stores and see a notice directing them to a Shopee Hub Specialist for restoration. Managers and Super Admins can restore eligible packages in their accessible stores. Restored packages return to Draft with their saved prices and listing SKUs. Staff can review the dates, retain the original start, and choose a Long-term schedule before publishing.

This release carries the Packages candidate approved on fixed Staging `afc510029b91f0aca7bb1ec67ec3c7219528f345` forward onto `main` after the Original Price release. The package actions use existing tables, store permissions, version history and isolated Staging receipts. No database migration or data transfer is required.
