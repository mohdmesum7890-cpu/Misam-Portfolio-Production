/**
 * Vercel Serverless Function: GET /api/v1/health
 * Health & Readiness endpoint with zero information leak.
 */
import { applySecurityHeaders, enforceCorsAndFetchSite } from '../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp } from '../../backend/src/security/requestHelper.mjs';
import { saltedHash } from '../../backend/src/security/crypto.mjs';

export default async function handler(req, res) {
  const config = getConfig();
  applySecurityHeaders(res, { isApi: true });

  const corsCheck = enforceCorsAndFetchSite(req, res, config);
  if (!corsCheck.ok) {
    return sendJson(res, corsCheck.status, { error: corsCheck.error });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  try {
    const db = await getDb(config);
    const ok = await db.healthCheck();
    return sendJson(res, ok ? 200 : 503, { status: ok ? 'ok' : 'degraded', db: db.mode });
  } catch (err) {
    return sendJson(res, 503, { status: 'degraded', error: 'database_unavailable' });
  }
}
