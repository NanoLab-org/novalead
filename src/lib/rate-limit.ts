/**
 * Minimal fixed-window rate limiter, per key, held in this process's memory.
 *
 * Deliberately dependency-free: it is per-process, so it resets on restart and
 * does not span instances. That is enough for a single long-lived Node server.
 * If novalead is ever scaled out or moved to serverless, swap this for a shared
 * store (@upstash/ratelimit) or a rule on the host's WAF — the call sites only
 * depend on the `{ ok, retryAfter }` shape below.
 */

const hits = new Map<string, number[]>();

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the caller may retry. 0 when `ok` is true. */
  retryAfter: number;
}

export function rateLimit(key: string, limit = 5, windowMs = 60_000): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  // Sweep expired entries so the map cannot grow without bound.
  for (const [k, stamps] of hits) {
    const fresh = stamps.filter((t) => t > cutoff);
    if (fresh.length) hits.set(k, fresh);
    else hits.delete(k);
  }

  const stamps = hits.get(key) ?? [];
  if (stamps.length >= limit) {
    const oldest = stamps[0];
    return { ok: false, retryAfter: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
  }

  stamps.push(now);
  hits.set(key, stamps);
  return { ok: true, retryAfter: 0 };
}

/**
 * Best-effort client IP. Next 16 has no `request.ip`, so read the proxy headers
 * the host sets. Falls back to a shared "unknown" bucket, which throttles
 * header-less traffic together — acceptable for a contact form.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
