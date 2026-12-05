export function signPaymentJob(secret: string, target: string, timestamp: string, body: string): string;
export function validPaymentJob(secret: string | undefined, target: string, timestamp: string | null,
  body: string, signature: string | null, now?: number): boolean;
