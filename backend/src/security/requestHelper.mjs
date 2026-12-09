import { applySecurityHeaders, enforceCorsAndFetchSite } from './headers.mjs';
import { saltedHash } from './crypto.mjs';
import { SlidingWindowLimiter, setRateLimitHeaders } from './rateLimit.mjs';
import { createDbAdapter } from '../db/adapter.mjs';
import { loadConfig } from '../config.mjs';

export { setRateLimitHeaders };
export const globalLimiter = new SlidingWindowLimiter();
let sharedDb = null;
let sharedDbAt = 0;
let sharedConfig = null;

export function getConfig() {
  if (!sharedConfig) {
    sharedConfig = loadConfig();
  }
  return sharedConfig;
}

export async function getDb(config = null) {
  const cfg = config || getConfig();
  const staleDegraded = sharedDb && sharedDb.mode === 'degraded' && (Date.now() - sharedDbAt > 10000);
  if (!sharedDb || staleDegraded) {
    sharedDb = await createDbAdapter(cfg);
    sharedDbAt = Date.now();
  }
  return sharedDb;
}

export function getClientIp(req) {
  // 1. Vercel trusted real IP
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim().length > 0) return realIp.trim();

  // 2. Cloudflare connecting IP
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim().length > 0) return cfIp.trim();

  // 3. Fallback for test suites / standard proxies
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim().length > 0) return fwd.split(',')[0].trim();

  return req.socket?.remoteAddress || '127.0.0.1';
}

export function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}
