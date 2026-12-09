/**
 * Dual-Key Sliding-Window Rate Limiter (Per IP Hash + Per Email Hash)
 * Emits RFC-aligned RateLimit-* & Retry-After headers.
 */
export class SlidingWindowLimiter {
  constructor() {
    this.buckets = new Map();
  }

  check(key, maxHits, windowSec) {
    const now = Date.now();
    const windowMs = windowSec * 1000;
    let entry = this.buckets.get(key);

    if (!entry || now - entry.windowStart >= windowMs) {
      entry = { windowStart: now, hits: 1, resetMs: now + windowMs };
      this.buckets.set(key, entry);
    } else {
      entry.hits += 1;
    }

    const resetMs = entry.resetMs || (entry.windowStart + windowMs);
    const allowed = entry.hits <= maxHits;
    const remaining = Math.max(0, maxHits - entry.hits);
    const retryAfterSec = Math.max(1, Math.ceil((resetMs - now) / 1000));

    // Bound memory usage safely: evict only expired entries
    if (this.buckets.size > 10000) {
      for (const [k, v] of this.buckets) {
        if (now >= (v.resetMs || (v.windowStart + windowMs))) this.buckets.delete(k);
      }
    }

    return { allowed, remaining, limit: maxHits, retryAfterSec, resetEpoch: Math.floor(resetMs / 1000) };
  }
}

export function setRateLimitHeaders(res, rl) {
  res.setHeader('RateLimit-Limit', String(rl.limit));
  res.setHeader('RateLimit-Remaining', String(rl.remaining));
  res.setHeader('RateLimit-Reset', String(rl.resetEpoch));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
  }
}
