/**
 * Vercel Serverless Function: GET /api/v1/challenge
 * Issues cryptographic SHA-256 Proof-of-Work challenge with sliding-window rate limiting.
 */
import { applySecurityHeaders, enforceCorsAndFetchSite } from '../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp, globalLimiter } from '../../backend/src/security/requestHelper.mjs';
import { saltedHash, issuePowChallenge } from '../../backend/src/security/crypto.mjs';
import { setRateLimitHeaders } from '../../backend/src/security/rateLimit.mjs';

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
    const ipHash = saltedHash(getClientIp(req), config.hashPepper);
    const rl = (await db.checkRateLimit(`chal:${ipHash}`, 30, 60)) || globalLimiter.check(`chal:${ipHash}`, 30, 60);
    setRateLimitHeaders(res, rl);

    if (!rl.allowed) {
      return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });
    }

    const chal = issuePowChallenge(config.powSecret, config.powDifficultyHexZeros, 300);
    return sendJson(res, 200, chal);
  } catch (err) {
    return sendJson(res, 500, { error: 'internal_server_error' });
  }
}
