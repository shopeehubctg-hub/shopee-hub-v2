# Live Sales Monitor Realtime setup

A viewer's Dashboard session obtains a short-lived, signed Realtime channel for its own active membership. This channel delivers empty permission-change notifications. The Dashboard API separately verifies the user's session and room access before permitting playback. After authorizing or revoking viewers, the host sends notifications after the room transaction commits.

Apply the migration separately to Staging and Production. It generates a distinct signing key in each project's Supabase Vault and limits private Broadcast reads to a valid channel for an active membership. Add that project's public client key in Vault as `sales_cast_realtime_publishable_key`. The signing key stays inside the database. Existing Supabase Auth keys are unaffected.

On the fixed Staging page, check that an idle Dashboard issues no recurring status requests after its connection joins. A browser renews the signed subscription each half hour. While access is active, a slower status check covers unexpected host expiry. Verify that grant, revoke and stop update a signed-in viewer's page without a reload, and that a separate uninvited account cannot join. Check private channel joins in the actual Realtime service.
