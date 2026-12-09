/**
 * Async Signed n8n Webhook Dispatcher with Staging Outbound Sink & DLQ Fallback
 */
import { signHmacPayload } from '../security/crypto.mjs';

export async function dispatchToN8n(briefPayload, config, db, { timeoutMs = 5000 } = {}) {
  const raw = JSON.stringify(briefPayload);
  const { timestamp, signature } = signHmacPayload(raw, config.n8nWebhookHmacSecret);

  if (config.outboundSinkMode !== 'production' || !config.n8nWebhookUrl) {
    await db.appendAudit({
      eventType: 'n8n_dispatch_staging_sink',
      severity: 'info',
      route: '/api/v1/briefs',
      details: { brief_id: briefPayload.brief_id, mode: config.outboundSinkMode, signed: true }
    });
    return { ok: true, staging: true };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(config.n8nWebhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': timestamp,
        'X-Mesum-Signature': signature,
        'Idempotency-Key': briefPayload.idempotency_key
      },
      body: raw,
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (!res.ok) {
      await db.enqueueDlq({
        briefId: briefPayload.brief_id,
        targetUrl: config.n8nWebhookUrl,
        payload: briefPayload,
        httpStatus: res.status,
        errorCode: `HTTP_${res.status}`,
        errorMessage: 'Non-2xx response from n8n webhook'
      });
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    clearTimeout(timeout);
    await db.enqueueDlq({
      briefId: briefPayload.brief_id,
      targetUrl: config.n8nWebhookUrl,
      payload: briefPayload,
      httpStatus: 0,
      errorCode: 'NETWORK_OR_TIMEOUT',
      errorMessage: err.message
    });
    return { ok: false, error: err.message };
  }
}

export function dispatchToN8nAsync(briefPayload, config, db) {
  setImmediate(() => {
    dispatchToN8n(briefPayload, config, db).catch((err) => {
      console.error('[N8N_DISPATCH_BACKGROUND_ERR]', err.message);
    });
  });
}
