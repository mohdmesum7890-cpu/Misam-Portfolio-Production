/**
 * Vercel Serverless Function: POST /api/v1/telemetry
 * Privacy-preserving cookieless telemetry receiver with daily rotated salt.
 */
import { applySecurityHeaders, enforceCorsAndFetchSite } from '../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp, globalLimiter, setRateLimitHeaders } from '../../backend/src/security/requestHelper.mjs';
import { saltedHash } from '../../backend/src/security/crypto.mjs';
import { readRawBody, validateTelemetryPayload } from '../../backend/src/security/validator.mjs';

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {
  const appConfig = getConfig();
  applySecurityHeaders(res, { isApi: true });

  const ipHash = saltedHash(getClientIp(req), appConfig.hashPepper);

  const corsCheck = enforceCorsAndFetchSite(req, res, appConfig);
  if (!corsCheck.ok) {
    return sendJson(res, corsCheck.status, { error: corsCheck.error });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  try {
    const db = await getDb(appConfig);
    const rl = (await db.checkRateLimit(`tel:${ipHash}`, 60, 60)) || globalLimiter.check(`tel:${ipHash}`, 60, 60);
    setRateLimitHeaders(res, rl);
    if (!rl.allowed) return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });

    const raw = await readRawBody(req, 4096);
    let parsedJson;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return sendJson(res, 400, { error: 'invalid_json' });
    }

    const parsed = validateTelemetryPayload(parsedJson);
    if (!parsed.ok) return sendJson(res, 400, { error: 'invalid_telemetry' });

    const dayKey = new Date().toISOString().slice(0, 10);
    await db.insertTelemetry({
      ...parsed.data,
      sessionDayHash: saltedHash(`${ipHash}:${dayKey}`, appConfig.hashPepper)
    });

    return sendJson(res, 202, { recorded: true });
  } catch (err) {
    if (err && err.status === 413) {
      return sendJson(res, 413, { error: 'payload_too_large' });
    }
    return sendJson(res, 500, { error: 'internal_server_error' });
  }
}
