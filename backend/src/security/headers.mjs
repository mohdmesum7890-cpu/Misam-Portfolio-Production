/**
 * OWASP HTTP Security Response Headers & Strict CORS / Sec-Fetch-Site Enforcement
 * Ref: https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
 */

export const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-kPnNiza+sxKu0B4zPGwnGs4Jmegs3TcY4gCaFLX+w9g=' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests"
].join('; ');

export const API_CSP = "default-src 'none'; frame-ancestors 'none'";

export function applySecurityHeaders(res, { isApi = false } = {}) {
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', isApi ? API_CSP : HTML_CSP);
  res.removeHeader('X-Powered-By');
}

export function enforceCorsAndFetchSite(req, res, config) {
  const origin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];

  if (origin) {
    if (!config.allowedOrigins.has(origin)) {
      return { ok: false, status: 403, error: 'origin_not_allowed' };
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Idempotency-Key, X-Mesum-PoW-Token, X-Mesum-PoW-Nonce, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  // Cross-site state-changing browser request guard (CSRF defense without cookies)
  if (req.method === 'POST' && fetchSite === 'cross-site' && !(req.url || '').startsWith('/api/v1/webhooks/')) {
    return { ok: false, status: 403, error: 'cross_site_blocked' };
  }

  return { ok: true };
}
