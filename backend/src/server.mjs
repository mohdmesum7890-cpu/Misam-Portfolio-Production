/**
 * MESUM Portfolio — Hardened Full-Stack API & Static Server
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { loadConfig } from './config.mjs';
import { applySecurityHeaders, enforceCorsAndFetchSite } from './security/headers.mjs';
import {
  saltedHash,
  sha256Hex,
  timingSafeEqualStr,
  verifyHmacRequest,
  issuePowChallenge
} from './security/crypto.mjs';
import {
  readRawBody,
  validateBriefPayload,
  verifyHumanChallenge,
  validateTelemetryPayload,
  validateCallbackPayload
} from './security/validator.mjs';
import { SlidingWindowLimiter, setRateLimitHeaders } from './security/rateLimit.mjs';
import { createDbAdapter } from './db/adapter.mjs';
import { dispatchToN8nAsync } from './services/n8nDispatcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

import { getClientIp, sendJson } from './security/requestHelper.mjs';

export async function createAppServer(customConfig = null) {
  const config = customConfig || loadConfig();
  const db = await createDbAdapter(config);
  const limiter = new SlidingWindowLimiter();

  const server = http.createServer(async (req, res) => {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'invalid_request_host' }));
    }
    const pathname = reqUrl.pathname;
    const isApi = pathname.startsWith('/api/');
    const ipHash = saltedHash(getClientIp(req), config.hashPepper);

    applySecurityHeaders(res, { isApi });

    const corsCheck = enforceCorsAndFetchSite(req, res, config);
    if (!corsCheck.ok) {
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

    try {
      // 1. Health & Readiness (Zero information leak)
      if (req.method === 'GET' && pathname === '/api/v1/health') {
        const ok = await db.healthCheck();
        return sendJson(res, ok ? 200 : 503, { status: ok ? 'ok' : 'degraded', db: db.mode });
      }

      // 2. Issue SHA-256 Proof-of-Work Challenge
      if (req.method === 'GET' && pathname === '/api/v1/challenge') {
        const rl = (await db.checkRateLimit(`chal:${ipHash}`, 30, 60)) || limiter.check(`chal:${ipHash}`, 30, 60);
        setRateLimitHeaders(res, rl);
        if (!rl.allowed) return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });
        const chal = issuePowChallenge(config.powSecret, config.powDifficultyHexZeros, 300);
        return sendJson(res, 200, chal);
      }

      // 3. Lead Brief Intake (HTTP 202 Immediate ACK + Atomic Idempotency + Anti-Bot + Async n8n)
      if (req.method === 'POST' && pathname === '/api/v1/briefs') {
        const ipRl = (await db.checkRateLimit(`brief_ip:${ipHash}`, 5, 60)) || limiter.check(`brief_ip:${ipHash}`, 5, 60);
        setRateLimitHeaders(res, ipRl);
        if (!ipRl.allowed) {
          await db.appendAudit({ eventType: 'rate_limit_brief_ip', severity: 'warn', ipHash, route: pathname, httpStatus: 429 });
          return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: ipRl.retryAfterSec });
        }

        let raw;
        try {
          raw = await readRawBody(req, config.maxBodyBytes);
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

        const human = await verifyHumanChallenge(req, body, config);
        if (!human.ok) {
          await db.appendAudit({ eventType: 'bot_challenge_failed', severity: 'warn', ipHash, route: pathname, httpStatus: 403, details: { reason: human.reason } });
          return sendJson(res, 403, { error: 'human_verification_failed', reason: human.reason });
        }

        const { data } = validation;
        const emailHash = saltedHash(data.email, config.hashPepper);
        const emailRl = (await db.checkRateLimit(`brief_email:${emailHash}`, 3, 300)) || limiter.check(`brief_email:${emailHash}`, 3, 300);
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

        const uaHash = saltedHash(req.headers['user-agent'] || '', config.hashPepper);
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

        // Fire-and-forget signed webhook to n8n (keeps HTTP response <50ms)
        dispatchToN8nAsync({
          brief_id: saved.id,
          idempotency_key: idemKey,
          name: data.name,
          email: data.email,
          scope: data.scope,
          brief: data.brief,
          risk_score: data.riskScore
        }, config, db);

        return sendJson(res, 202, {
          status: 'accepted',
          brief_id: saved.id,
          idempotency_key: idemKey,
          queued: true
        });
      }

      // 4. n8n Signed Callback Webhook (Raw-Body HMAC-SHA256 + 300s Replay Protection)
      if (req.method === 'POST' && pathname === '/api/v1/webhooks/n8n-callback') {
        const raw = await readRawBody(req, config.maxBodyBytes);
        const check = verifyHmacRequest(
          raw,
          req.headers['x-mesum-signature'],
          req.headers['x-mesum-timestamp'],
          config.n8nCallbackHmacSecret,
          config.replayWindowSec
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
      }

      // 5. Privacy-Preserving Cookieless Telemetry
      if (req.method === 'POST' && pathname === '/api/v1/telemetry') {
        const rl = (await db.checkRateLimit(`tel:${ipHash}`, 60, 60)) || limiter.check(`tel:${ipHash}`, 60, 60);
        setRateLimitHeaders(res, rl);
        if (!rl.allowed) return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });
        let raw;
        try {
          raw = await readRawBody(req, 4096);
        } catch (err) {
          if (err && err.status === 413) return sendJson(res, 413, { error: 'payload_too_large' });
          throw err;
        }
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
          sessionDayHash: saltedHash(`${ipHash}:${dayKey}`, config.hashPepper)
        });
        return sendJson(res, 202, { recorded: true });
      }

      // 6. Admin Read Endpoint (Timing-Safe Bearer Token + Audited Access)
      if (req.method === 'GET' && pathname === '/api/v1/admin/briefs') {
        const rl = (await db.checkRateLimit(`admin:${ipHash}`, 20, 60)) || limiter.check(`admin:${ipHash}`, 20, 60);
        setRateLimitHeaders(res, rl);
        if (!rl.allowed) return sendJson(res, 429, { error: 'rate_limit_exceeded', retry_after: rl.retryAfterSec });

        const auth = String(req.headers.authorization || '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (!token || !timingSafeEqualStr(token, config.adminApiToken)) {
          await db.appendAudit({ eventType: 'admin_auth_failed', severity: 'critical', ipHash, route: pathname, httpStatus: 401 });
          return sendJson(res, 401, { error: 'unauthorized' });
        }
        const items = await db.listBriefs(50);
        const chain = await db.verifyAuditChain();
        await db.appendAudit({ eventType: 'admin_briefs_viewed', severity: 'info', actorRole: 'app_admin', ipHash, route: pathname, httpStatus: 200 });
        return sendJson(res, 200, { count: items.length, audit_chain: chain, briefs: items });
      }

      // 7. Static Portfolio & Discoverability Files (Path-Traversal Safe + Clean URLs + Custom 404)
      if (req.method === 'GET') {
        const safeRel = pathname === '/' ? '/index.html' : pathname;
        const candidates = [path.resolve(PUBLIC_DIR, '.' + safeRel)];
        if (!path.extname(safeRel)) {
          candidates.push(path.resolve(PUBLIC_DIR, '.' + safeRel + '.html'));
        }
        for (const resolved of candidates) {
          if (!resolved.startsWith(PUBLIC_DIR)) {
            return sendJson(res, 403, { error: 'forbidden_path' });
          }
          try {
            const st = await fs.stat(resolved);
            if (!st.isFile()) continue;
            const content = await fs.readFile(resolved);
            const ext = path.extname(resolved).toLowerCase();
            res.writeHead(200, {
              'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
              'Cache-Control': ext === '.html' ? 'public, max-age=300' : 'public, max-age=86400'
            });
            return res.end(content);
          } catch {}
        }
        try {
          const notFoundHtml = await fs.readFile(path.join(PUBLIC_DIR, '404.html'));
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(notFoundHtml);
        } catch {
          return sendJson(res, 404, { error: 'not_found' });
        }
      }

      return sendJson(res, 405, { error: 'method_not_allowed' });
    } catch (err) {
      // Fail-closed: never leak internal stack traces or versions
      await db.appendAudit({
        eventType: 'unhandled_server_error',
        severity: 'high',
        ipHash,
        route: pathname,
        httpStatus: 500
      });
      return sendJson(res, 500, { error: 'internal_server_error' });
    }
  });

  return { server, db, config };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, config } = await createAppServer();
  server.listen(config.port, config.host, () => {
    console.log(`[MESUM API] Listening on http://${config.host}:${config.port} (sink=${config.outboundSinkMode})`);
  });
}
