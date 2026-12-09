/**
 * Vercel Serverless Function: POST /api/v1/briefs
 * Lead intake with immediate HTTP 202 ACK, atomic idempotency deduplication,
 * Turnstile/PoW anti-bot verification, and async signed n8n dispatch.
 */
import crypto from 'node:crypto';
import { applySecurityHeaders, enforceCorsAndFetchSite } from '../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp, globalLimiter } from '../../backend/src/security/requestHelper.mjs';
import { saltedHash } from '../../backend/src/security/crypto.mjs';
import { setRateLimitHeaders } from '../../backend/src/security/rateLimit.mjs';
import {
  readRawBody,
  validateBriefPayload,
  verifyHumanChallenge
} from '../../backend/src/security/validator.mjs';
import { dispatchToN8n } from '../../backend/src/services/n8nDispatcher.mjs';

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {
  const appConfig = getConfig();
  applySecurityHeaders(res, { isApi: true });

  const ipHash = saltedHash(getClientIp(req), appConfig.hashPepper);
  const pathname = '/api/v1/briefs';

  const corsCheck = enforceCorsAndFetchSite(req, res, appConfig);
  if (!corsCheck.ok) {
    const db = await getDb(appConfig);
    await db.appendAudit({
      eventType: corsCheck.error,
      severity: 'warn',
      ipHash,
      route: pathname,
      httpStatus: corsCheck.status
    });
    return sendJson(res, corsCheck.status, { error: corsCheck.error });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const db = await getDb(appConfig);

  try {
    const ipRl = (await db.checkRateLimit(`brief_ip:${ipHash}`, 5, 60)) || globalLimiter.check(`brief_ip:${ipHash}`, 5, 60);
    setRateLimitHeaders(res, ipRl);
    if (!ipRl.allowed) {
      await db.appendAudit({ eventType: 'rate_limit_brief_ip', severity: 'warn', ipHash, route: pathname, httpStatus: 429 });
      return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: ipRl.retryAfterSec });
    }

    let raw;
    try {
      raw = await readRawBody(req, appConfig.maxBodyBytes);
    } catch (err) {
      if (err.status === 413) {
        await db.appendAudit({ eventType: 'payload_too_large', severity: 'warn', ipHash, route: pathname, httpStatus: 413 });
        return sendJson(res, 413, { error: 'payload_too_large' });
      }
      throw err;
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return sendJson(res, 400, { error: 'invalid_json' });
    }

    const validation = validateBriefPayload(body);
    if (!validation.ok) {
      if (validation.securityEvent) {
        await db.appendAudit({ eventType: validation.securityEvent, severity: 'high', ipHash, route: pathname, httpStatus: 400 });
      }
      return sendJson(res, 400, { error: validation.error });
    }

    const human = await verifyHumanChallenge(req, body, appConfig);
    if (!human.ok) {
      await db.appendAudit({ eventType: 'bot_challenge_failed', severity: 'warn', ipHash, route: pathname, httpStatus: 403, details: { reason: human.reason } });
      return sendJson(res, 403, { error: 'human_verification_failed', reason: human.reason });
    }

    const { data } = validation;
    const emailHash = saltedHash(data.email, appConfig.hashPepper);
    const emailRl = (await db.checkRateLimit(`brief_email:${emailHash}`, 3, 300)) || globalLimiter.check(`brief_email:${emailHash}`, 3, 300);
    if (!emailRl.allowed) {
      setRateLimitHeaders(res, emailRl);
      return sendJson(res, 429, { error: 'email_rate_limit_exceeded', retry_after: emailRl.retryAfterSec });
    }

    const idemKey = String(req.headers['idempotency-key'] || '').trim().slice(0, 128) || crypto.randomUUID();
    const acquired = await db.acquireIdempotencyLease(idemKey);
    if (!acquired) {
      await db.appendAudit({ eventType: 'idempotency_duplicate_dropped', severity: 'info', ipHash, route: pathname, httpStatus: 202 });
      return sendJson(res, 202, { status: 'accepted', deduplicated: true, idempotency_key: idemKey });
    }

    const uaHash = saltedHash(req.headers['user-agent'] || '', appConfig.hashPepper);
    const saved = await db.insertBrief({
      idempotencyKey: idemKey,
      name: data.name,
      email: data.email,
      emailHash,
      scope: data.scope,
      brief: data.brief,
      riskScore: data.riskScore,
      ipHash,
      uaHash,
      utmSource: data.utmSource,
      utmMedium: data.utmMedium,
      utmCampaign: data.utmCampaign,
      referrerHost: data.referrerHost
    });

    await db.completeIdempotencyLease(idemKey, saved.id, 202);
    await db.appendAudit({
      eventType: 'brief_accepted',
      severity: data.riskScore >= 40 ? 'warn' : 'info',
      ipHash,
      route: pathname,
      httpStatus: 202,
      details: { brief_id: saved.id, risk_score: data.riskScore, challenge: human.method }
    });

    // Deterministic bounded dispatch to n8n before response freeze so DLQ fallback always completes
    await dispatchToN8n({
      brief_id: saved.id,
      idempotency_key: idemKey,
      name: data.name,
      email: data.email,
      scope: data.scope,
      brief: data.brief,
      risk_score: data.riskScore
    }, appConfig, db, { timeoutMs: 1800 });

    return sendJson(res, 202, {
      status: 'accepted',
      brief_id: saved.id,
      idempotency_key: idemKey,
      queued: true
    });
  } catch (err) {
    if (err && err.message === 'database_unavailable') {
      return sendJson(res, 503, { error: 'database_unavailable' });
    }
    try {
      await db.appendAudit({
        eventType: 'unhandled_server_error',
        severity: 'high',
        ipHash,
        route: pathname,
        httpStatus: 500
      });
    } catch {}
    return sendJson(res, 500, { error: 'internal_server_error' });
  }
}
