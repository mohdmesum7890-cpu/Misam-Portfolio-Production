/**
 * Vercel Serverless Function: GET /api/v1/admin/briefs
 * Audited admin brief query and hash-chained audit log verification endpoint.
 */
import { applySecurityHeaders, enforceCorsAndFetchSite } from '../../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp, globalLimiter, setRateLimitHeaders } from '../../../backend/src/security/requestHelper.mjs';
import { saltedHash, timingSafeEqualStr } from '../../../backend/src/security/crypto.mjs';

export default async function handler(req, res) {
  const appConfig = getConfig();
  applySecurityHeaders(res, { isApi: true });

  const pathname = '/api/v1/admin/briefs';
  const ipHash = saltedHash(getClientIp(req), appConfig.hashPepper);

  const corsCheck = enforceCorsAndFetchSite(req, res, appConfig);
  if (!corsCheck.ok) {
    return sendJson(res, corsCheck.status, { error: corsCheck.error });
  }

  const db = await getDb(appConfig);

  // Admin endpoint rate limiter (20 requests / 60 seconds per IP)
  const rl = (await db.checkRateLimit(`admin:${ipHash}`, 20, 60)) || globalLimiter.check(`admin:${ipHash}`, 20, 60);
  setRateLimitHeaders(res, rl);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  try {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';

    if (!token || !timingSafeEqualStr(token, appConfig.adminApiToken)) {
      await db.appendAudit({ eventType: 'admin_auth_failed', severity: 'critical', ipHash, route: pathname, httpStatus: 401 });
      return sendJson(res, 401, { error: 'unauthorized' });
    }

    const items = await db.listBriefs(50);
    const chain = await db.verifyAuditChain();
    await db.appendAudit({ eventType: 'admin_briefs_viewed', severity: 'info', actorRole: 'app_admin', ipHash, route: pathname, httpStatus: 200 });

    return sendJson(res, 200, { count: items.length, audit_chain: chain, briefs: items });
  } catch (err) {
    if (err && err.message === 'database_unavailable') {
      return sendJson(res, 503, { error: 'database_unavailable' });
    }
    return sendJson(res, 500, { error: 'internal_server_error' });
  }
}
