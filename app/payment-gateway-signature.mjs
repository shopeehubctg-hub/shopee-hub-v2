import { createHmac, timingSafeEqual } from "node:crypto";

export function signPaymentJob(secret, target, timestamp, body) {
  return createHmac("sha256", secret).update(`payment-gateway\n${target}\n${timestamp}\n${body}`).digest("hex");
}

export function validPaymentJob(secret, target, timestamp, body, signature, now = Date.now()) {
  if (!secret || !/^\d{13}$/.test(timestamp ?? "") || !/^[a-f0-9]{64}$/.test(signature ?? "")
      || Math.abs(now - Number(timestamp)) > 300_000) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(signPaymentJob(secret, target, timestamp, body), "hex"));
}
