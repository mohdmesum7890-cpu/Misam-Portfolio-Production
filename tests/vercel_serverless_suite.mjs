#!/usr/bin/env node
/**
 * MESUM Portfolio — Vercel Serverless Function Verification Suite
 * Mounts api/v1/*.mjs handlers on an ephemeral HTTP server to verify Vercel serverless parity.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadConfig } from '../backend/src/config.mjs';
import { createDbAdapter } from '../backend/src/db/adapter.mjs';
import { sha256Hex, signHmacPayload } from '../backend/src/security/crypto.mjs';

import healthHandler from '../api/v1/health.mjs';
import challengeHandler from '../api/v1/challenge.mjs';
import briefsHandler from '../api/v1/briefs.mjs';
import telemetryHandler from '../api/v1/telemetry.mjs';
import n8nCallbackHandler from '../api/v1/webhooks/n8n-callback.mjs';
import adminBriefsHandler from '../api/v1/admin/briefs.mjs';

function solvePow(token, difficulty) {
  const prefix = '0'.repeat(difficulty);
  for (let n = 0; n < 500000; n++) {
    if (sha256Hex(`${token}:${n}`).startsWith(prefix)) return String(n);
  }
  throw new Error('Failed to solve PoW');
}

async function run() {
  const cfg = loadConfig();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    try {
      if (pathname === '/api/v1/health') {
        return await healthHandler(req, res);
      }
      if (pathname === '/api/v1/challenge') {
        return await challengeHandler(req, res);
      }
      if (pathname === '/api/v1/briefs') {
        return await briefsHandler(req, res);
      }
      if (pathname === '/api/v1/telemetry') {
        return await telemetryHandler(req, res);
      }
      if (pathname === '/api/v1/webhooks/n8n-callback') {
        return await n8nCallbackHandler(req, res);
      }
      if (pathname === '/api/v1/admin/briefs') {
        return await adminBriefsHandler(req, res);
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found' }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal_server_error' }));
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  console.log('\n=== VERCEL SERVERLESS HANDLER VERIFICATION SUITE ===');

  // Test 1: Health
  const rHealth = await fetch(`${base}/api/v1/health`);
  assert.equal(rHealth.status, 200);
  const jHealth = await rHealth.json();
  assert.equal(jHealth.status, 'ok');
  assert.ok(rHealth.headers.get('content-security-policy')?.includes("default-src 'none'"));
  console.log('  [PASS] 01. Vercel /api/v1/health returns HTTP 200 with API CSP');

  // Test 2: Challenge
  const rChal = await fetch(`${base}/api/v1/challenge`);
  assert.equal(rChal.status, 200);
  const jChal = await rChal.json();
  assert.ok(jChal.token && jChal.difficulty);
  console.log('  [PASS] 02. Vercel /api/v1/challenge returns valid PoW token');

  // Test 3: Briefs - Honeypot trap
  const rHoneypot = await fetch(`${base}/api/v1/briefs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Bot',
      email: 'bot@spam.io',
      scope: 'Custom n8n Automation System',
      brief: 'Spam text here',
      website_url: 'https://spam.example'
    })
  });
  assert.equal(rHoneypot.status, 400);
  const jHoneypot = await rHoneypot.json();
  assert.equal(jHoneypot.error, 'bot_honeypot_triggered');
  console.log('  [PASS] 03. Vercel /api/v1/briefs traps honeypot');

  // Test 4: Briefs - Missing PoW rejected
  const rNoPow = await fetch(`${base}/api/v1/briefs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Alex',
      email: 'alex@acme.io',
      scope: '3D Interactive / Luxury Website',
      brief: 'Legitimate brief message'
    })
  });
  assert.equal(rNoPow.status, 403);
  console.log('  [PASS] 04. Vercel /api/v1/briefs rejects missing PoW challenge (HTTP 403)');

  // Test 5: Briefs - Valid PoW accepted (HTTP 202) + Idempotency
  const nonce = solvePow(jChal.token, jChal.difficulty);
  const payload = {
    name: 'Mesum Lead',
    email: 'client@luxurybrands.co',
    scope: 'Dual — Luxury Website + n8n Pipeline',
    brief: 'Full-stack enterprise project inquiry with 3D showcase and automated CRM.',
    pow_token: jChal.token,
    pow_nonce: nonce
  };
  const idemKey = `idem-vercel-${Date.now()}`;
  const rAccepted = await fetch(`${base}/api/v1/briefs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idemKey
    },
    body: JSON.stringify(payload)
  });
  assert.equal(rAccepted.status, 202);
  const jAccepted = await rAccepted.json();
  assert.equal(jAccepted.status, 'accepted');
  assert.ok(jAccepted.brief_id);
  console.log('  [PASS] 05. Vercel /api/v1/briefs accepts valid brief with HTTP 202');

  // Test 6: 25x Parallel Concurrency Idempotency + Rate-Limit Burst
  const burstResults = await Promise.all(
    Array.from({ length: 25 }, () =>
      fetch(`${base}/api/v1/briefs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.88',
          'Idempotency-Key': idemKey
        },
        body: JSON.stringify(payload)
      }).then(async (r) => ({ status: r.status, json: await r.json() }))
    )
  );
  const dedupedCount = burstResults.filter((x) => x.status === 202 && x.json.deduplicated === true).length;
  const rateLimitedCount = burstResults.filter((x) => x.status === 429).length;
  assert.ok(dedupedCount >= 2, `Expected >=2 deduplicated 202 responses, got ${dedupedCount}`);
  assert.equal(dedupedCount + rateLimitedCount, 25, 'Unexpected status or duplicate insert during 25x burst');

  // Direct 50x concurrent idempotency lease race proof
  const db = await createDbAdapter({ ...cfg, databaseUrl: '' });
  const raceKey = `race-lease-${Date.now()}`;
  const raceWins = (await Promise.all(Array.from({ length: 50 }, () => db.acquireIdempotencyLease(raceKey)))).filter(Boolean).length;
  assert.equal(raceWins, 1, `Expected exactly 1 lease winner in 50x race, got ${raceWins}`);
  console.log('  [PASS] 06. Vercel /api/v1/briefs enforces atomic idempotency & rate-limits under 25x/50x burst');

  // Test 7: Telemetry
  const rTel = await fetch(`${base}/api/v1/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event_name: 'page_view',
      viewport_class: 'desktop'
    })
  });
  assert.equal(rTel.status, 202);
  console.log('  [PASS] 07. Vercel /api/v1/telemetry accepts valid cookieless event');

  // Test 8: n8n Callback HMAC
  const n8nBody = JSON.stringify({
    brief_id: jAccepted.brief_id,
    status: 'crm_synced',
    crm_record_id: 'crm_rec_999'
  });
  const signed = signHmacPayload(n8nBody, cfg.n8nCallbackHmacSecret);
  const rCallback = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mesum-Signature': signed.signature,
      'X-Mesum-Timestamp': signed.timestamp
    },
    body: n8nBody
  });
  assert.equal(rCallback.status, 200);
  const jCallback = await rCallback.json();
  assert.equal(jCallback.status, 'updated');
  console.log('  [PASS] 08. Vercel /api/v1/webhooks/n8n-callback validates HMAC & syncs status');

  // Test 9: Admin Endpoint
  const rAdmin = await fetch(`${base}/api/v1/admin/briefs`, {
    headers: { Authorization: `Bearer ${cfg.adminApiToken}` }
  });
  assert.equal(rAdmin.status, 200);
  const jAdmin = await rAdmin.json();
  assert.ok(jAdmin.count >= 1);
  assert.equal(jAdmin.audit_chain.valid, true);
  console.log('  [PASS] 09. Vercel /api/v1/admin/briefs validates Bearer token & audit hash chain');

  server.close();
  console.log('\n=== ALL 9 VERCEL SERVERLESS HANDLER GATES PASSED (EXIT CODE 0) ===\n');
}

run().catch((err) => {
  console.error('\n[FATAL ERROR IN VERCEL SERVERLESS SUITE]:', err);
  process.exit(1);
});
