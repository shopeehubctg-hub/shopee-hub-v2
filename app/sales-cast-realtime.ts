import "server-only";

import { createPrivateKey, sign } from "node:crypto";
import { supabaseConfig } from "./supabase-rest";

const salesCastAccessEvent = "cast_access_changed";
const tokenLifetimeSeconds = 15 * 60;

function salesCastAccessTopic(tenant: string, member: string) {
  return "sales-cast-access:" + Buffer.from(tenant, "utf8").toString("base64url") + ":" + member;
}

export function salesCastSubscription(tenant: string, member: string) {
  const apiKey = process.env.SALES_CAST_REALTIME_PUBLISHABLE_KEY;
  const privateKey = process.env.SALES_CAST_REALTIME_SIGNING_KEY;
  const kid = process.env.SALES_CAST_REALTIME_KEY_ID;
  if (!apiKey || !privateKey || !kid || !apiKey.startsWith("sb_publishable_")) return null;

  const { url } = supabaseConfig();
  const project = new URL(url).hostname.split(".")[0];
  const key = createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("The sales cast signer must use P-256.");
  }
  const topic = salesCastAccessTopic(tenant, member);
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + tokenLifetimeSeconds;
  const header = { alg: "ES256", typ: "JWT", kid };
  const claims = {
    aud: "authenticated",
    iss: url + "/auth/v1",
    role: "sales_cast_listener",
    iat,
    exp,
    sales_cast_purpose: "live_sales_access",
    sales_cast_project: project,
    sales_cast_topic: topic,
  };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = encode(header) + "." + encode(claims);
  const signature = sign("sha256", Buffer.from(payload), { key, dsaEncoding: "ieee-p1363" });
  return {
    endpoint: url.replace("https:", "wss:") + "/realtime/v1",
    apiKey,
    topic,
    token: payload + "." + signature.toString("base64url"),
    expiresAt: exp * 1000,
  };
}

export async function notifySalesCastViewers(tenant: string, members: string[]) {
  if (!members.length) return true;
  try {
    const { url, secret } = supabaseConfig();
    const signal = AbortSignal.timeout(2500);
    const batchSize = 50;
    for (let offset = 0; offset < members.length; offset += batchSize) {
      const response = await fetch(url + "/realtime/v1/api/broadcast", {
        method: "POST",
        headers: { apikey: secret, Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: members.slice(offset, offset + batchSize).map(member => ({
            topic: salesCastAccessTopic(tenant, member),
            event: salesCastAccessEvent,
            payload: {},
            private: true,
          })),
        }),
        signal,
      });
      if (!response.ok) {
        console.warn("Live sales access notification rejected", { status: response.status });
        return false;
      }
    }
    return true;
  } catch {
    // Access is already committed. Reconnect and visibility checks use the authoritative state.
  }
  console.warn("Live sales access notification could not be delivered");
  return false;
}
