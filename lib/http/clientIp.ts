/** Used when no client IP can be found; it gets the same limits as any other address. */
export const UNKNOWN_IP = "unknown";

/**
 * Client IP for rate limits (requirements FR-48): Netlify's `x-nf-client-connection-ip`
 * header, then the first address in `x-forwarded-for`, then "unknown".
 */
export function getClientIp(headers: Headers): string {
  const netlify = headers.get("x-nf-client-connection-ip")?.trim();
  if (netlify) return netlify;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return UNKNOWN_IP;
}

/** Turns an IP (v4 or v6) into a safe storage key part, e.g. "2001:db8::1" -> "2001_db8__1". */
export function ipToKey(ip: string): string {
  return ip.replace(/[^A-Za-z0-9.-]/g, "_").slice(0, 100) || UNKNOWN_IP;
}
