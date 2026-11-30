# Live Sales Monitor Realtime setup

Each browser has a private, receive-only channel for its current Dashboard membership. A notification contains no room ID, viewer data or media signaling. Viewer grants and host stop publish a permission-change hint after the canonical room transaction commits. A failed notification does not undo a grant or stop. If a hint is lost while a user is on another page, the next reconnect, return to the Dashboard tab or direct navigation to Live Sales Monitor rechecks access. The same-origin permission endpoint verifies the current Dashboard session and membership on every read.

## Staging setup

1. Use Supabase project `ubjfuveoqbvouryldqfu` and the fixed staging branch. Apply the sales cast policy migration only after review. Confirm the Realtime pool can assume `sales_cast_listener`, the role has no application table or Broadcast write privileges, and another member's topic denies access.
2. Provide a separately trusted P-256 signing key in Staging. Verify that project Realtime accepts tokens issued by the key. Do not rotate or revoke an existing Auth key as part of this rollout. If the project cannot trust an additional key without rotation, stop and review before touching Auth.
3. Set `SALES_CAST_REALTIME_SIGNING_KEY` to the private PEM, `SALES_CAST_REALTIME_KEY_ID` to its trusted key ID and `SALES_CAST_REALTIME_PUBLISHABLE_KEY` to the same project's publishable key. The private PEM stays server-side. Role, issuer, project and topic claims are derived server-side. When the signer is absent, only the session/focus and direct-page access checks are available.
4. Verify an idle Dashboard with the Network panel. After subscription setup, it must produce zero repeated cast-status requests while no cast is available. The private connection keeps itself alive and renews its limited token before expiry.
5. Verify an authorized viewer already on Overview gains access after the host grants it. An uninvited viewer stays excluded. Exercise late join, reconnect, permission revocation, explicit stop and unexpected host loss. The existing active-playback checks still enforce permission and host expiry. A slower fallback runs only while a viewer is allowed, to cover an unannounced expiry or missed stop notification.

Production uses its own trusted signer and publishable key in `zwnmonnbmqncwoytdigd`, with separate acceptance and release approval.
