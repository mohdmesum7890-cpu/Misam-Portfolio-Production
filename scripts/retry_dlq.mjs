#!/usr/bin/env node
/**
 * MESUM Portfolio — Webhook DLQ Retry Background Worker
 * Processes pending dead-letter queue records with exponential backoff and HMAC re-signing.
 */
import { loadConfig } from '../backend/src/config.mjs';
import { createDbAdapter } from '../backend/src/db/adapter.mjs';
import { signHmacPayload } from '../backend/src/security/crypto.mjs';

async function main() {
  const config = loadConfig();
  const db = await createDbAdapter(config);

  if (db.mode !== 'postgresql') {
    console.log('[DLQ_RUNNER] In-memory degraded mode active. Zero persistent DLQ records.');
    await db.close();
    return;
  }

  try {
    const { rows } = await db.pool.query(
      `SELECT id, brief_id, target_url, payload_json, retry_count, max_retries
       FROM public.webhook_dlq
       WHERE resolved_at IS NULL AND next_retry_at <= now() AND retry_count < max_retries
       ORDER BY created_at ASC
       LIMIT 25`
    );

    console.log(`[DLQ_RUNNER] Found ${rows.length} pending webhook retry records.`);

    for (const record of rows) {
      const raw = JSON.stringify(record.payload_json);
      const { timestamp, signature } = signHmacPayload(raw, config.n8nWebhookHmacSecret);
      const nextCount = record.retry_count + 1;
      const backoffMin = Math.pow(2, nextCount);

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(record.target_url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Mesum-Timestamp': timestamp,
            'X-Mesum-Signature': signature,
            'Idempotency-Key': record.payload_json.idempotency_key || `retry-${record.id}`
          },
          body: raw,
          signal: controller.signal
        });
        clearTimeout(timeout);

        if (res.ok) {
          await db.pool.query(
            `UPDATE public.webhook_dlq
             SET resolved_at = now(), http_status = $1, error_message = 'Resolved via DLQ runner'
             WHERE id = $2`,
            [res.status, record.id]
          );
          console.log(`  ✓ Record ${record.id} successfully dispatched to n8n (HTTP ${res.status}).`);
        } else {
          await db.pool.query(
            `UPDATE public.webhook_dlq
             SET retry_count = $1,
                 http_status = $2,
                 next_retry_at = now() + ($3 || ' minutes')::interval,
                 error_message = $4
             WHERE id = $5`,
            [nextCount, res.status, backoffMin, `HTTP_${res.status} on retry`, record.id]
          );
          console.warn(`  ✗ Record ${record.id} rejected with HTTP ${res.status}. Next retry in ${backoffMin}m.`);
        }
      } catch (err) {
        await db.pool.query(
          `UPDATE public.webhook_dlq
           SET retry_count = $1,
               next_retry_at = now() + ($2 || ' minutes')::interval,
               error_message = $3
           WHERE id = $4`,
          [nextCount, backoffMin, err.message, record.id]
        );
        console.error(`  ✗ Record ${record.id} network error: ${err.message}. Next retry in ${backoffMin}m.`);
      }
    }
  } catch (err) {
    console.error('[DLQ_RUNNER_ERROR]', err);
  } finally {
    await db.close();
  }
}

main();
