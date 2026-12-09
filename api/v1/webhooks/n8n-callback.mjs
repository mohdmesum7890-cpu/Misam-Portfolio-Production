/**
 * Vercel Serverless Function: POST /api/v1/webhooks/n8n-callback
 * Inbound webhook receiver for n8n workflow completion with raw-body HMAC-SHA256 signature verification.
 */
import { applySecurityHeaders } from '../../../backend/src/security/headers.mjs';
import { getConfig, getDb, sendJson, getClientIp } from '../../../backend/src/security/requestHelper.mjs';
import { saltedHash, sha256Hex, verifyHmacRequest } from '../../../backend/src/security/crypto.mjs';
import { readRawBody, validateCallbackPayload } from '../../../backend/src/security/validator.mjs';

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {
  const appConfig = getConfig();
  applySecurityHeaders(res, { isApi: true });

  const pathname = '/api/v1/webhooks/n8n-callback';
  const ipHash = saltedHash(getClientIp(req), appConfig.hashPepper);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const db = await getDb(appConfig);

  try {
    const raw = await readRawBody(req, appConfig.maxBodyBytes);
    const check = verifyHmacRequest(
      raw,
      req.headers['x-mesum-signature'],
      req.headers['x-mesum-timestamp'],
      appConfig.n8nCallbackHmacSecret,
      appConfig.replayWindowSec
    );

    if (!check.ok) {
      await db.appendAudit({
        eventType: 'n8n_callback_rejected',
        severity: 'high',
        ipHash,
        route: pathname,
        httpStatus: 401,
        details: { reason: check.reason }
      });
      return sendJson(res, 401, { error: 'invalid_webhook_signature', reason: check.reason });
    }

    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return sendJson(res, 400, { error: 'invalid_json' });
    }

    const validated = validateCallbackPayload(payload);
    if (!validated.ok) {
      if (validated.securityEvent) {
        await db.appendAudit({ eventType: validated.securityEvent, severity: 'high', ipHash, route: pathname, httpStatus: 400 });
      }
      return sendJson(res, 400, { error: validated.error });
    }

    // Prevent intra-window replay of identical signed callback
    const replayKey = `cb:${sha256Hex(`${req.headers['x-mesum-timestamp']}:${req.headers['x-mesum-signature']}`)}`;
    const freshCallback = await db.acquireIdempotencyLease(replayKey);
    if (!freshCallback) {
      await db.appendAudit({
        eventType: 'n8n_callback_replay_blocked',
        severity: 'high',
        ipHash,
        route: pathname,
        httpStatus: 401
      });
      return sendJson(res, 401, { error: 'callback_replay_detected' });
    }

    const updated = await db.updateBriefFromCallback(validated.data);
    if (!updated) return sendJson(res, 404, { error: 'brief_not_found' });
    await db.completeIdempotencyLease(replayKey, updated.id, 200);

    await db.appendAudit({
      eventType: 'n8n_callback_synced',
      severity: 'info',
      actorRole: 'n8n_worker',
      ipHash,
      route: pathname,
      httpStatus: 200,
      details: { brief_id: updated.id, status: updated.status }
    });

    return sendJson(res, 200, { status: 'updated', brief: updated });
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
