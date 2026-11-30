import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { supabaseConfig } from "./supabase-rest";

const castEvent = "cast_access_changed";

export async function salesCastSubscription(tenant: string, member: string) {
  try {
    const db = await getDb();
    const [config] = await db.execute<{ api_key: string; topic: string; renew_in_ms: string }>(sql`
      with clock as (select extract(epoch from now()) as seconds)
      select k.decrypted_secret as api_key,
        sales_cast_private.topic(${tenant}, ${member}::bigint, floor(clock.seconds / 1800)::bigint) as topic,
        ceil(((floor(clock.seconds / 1800) + 1) * 1800 - clock.seconds) * 1000)::text as renew_in_ms
      from clock cross join vault.decrypted_secrets k
      where k.name = 'sales_cast_realtime_publishable_key'
    `);
    if (!config?.topic || !config.api_key.startsWith("sb_publishable_")) return null;

    const { url } = supabaseConfig();
    return {
      endpoint: url.replace(/^https:/, "wss:") + "/realtime/v1",
      apiKey: config.api_key,
      topic: config.topic,
      renewInMs: Number(config.renew_in_ms),
    };
  } catch {
    console.warn("Live sales access notification subscription unavailable");
    return null;
  }
}

export async function notifySalesCastViewers(tenant: string, members: string[]) {
  if (!members.length) return true;
  try {
    const db = await getDb();
    await db.execute(sql`
      with clock as (select extract(epoch from now()) as seconds),
        current_slot as (select seconds, floor(seconds / 1800)::bigint as slot from clock),
        slots as (
          select slot from current_slot
          union all
          select slot - 1 from current_slot where seconds < slot * 1800 + 180
        ),
        topics as (
          select sales_cast_private.topic(${tenant}, member.value::bigint, slots.slot) as topic
          from jsonb_array_elements_text(${JSON.stringify(members)}::jsonb) member cross join slots
        )
      select realtime.send('{}'::jsonb, ${castEvent}, topic, true)
      from topics where topic is not null
    `);
    return true;
  } catch {
    // Access is committed. Browser reconnect and active playback check it independently.
    console.warn("Live sales access notification could not be delivered");
    return false;
  }
}
