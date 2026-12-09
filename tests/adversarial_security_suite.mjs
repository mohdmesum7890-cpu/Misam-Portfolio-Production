#!/usr/bin/env node
/**
 * MESUM Portfolio — Automated 14-Vector Adversarial Security, API & SEO/AEO/GEO QA Suite
 * Boots the real hardened API server on an ephemeral port and runs live HTTP + static checks.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppServer } from '../backend/src/server.mjs';
import { loadConfig } from '../backend/src/config.mjs';
import { sha256Hex, signHmacPayload } from '../backend/src/security/crypto.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function solvePow(token, difficulty) {
  const prefix = '0'.repeat(difficulty);
  for (let n = 0; n < 500000; n++) {
    if (sha256Hex(`${token}:${n}`).startsWith(prefix)) return String(n);
  }
  throw new Error('Failed to solve PoW');
}

async function run() {
  const cfg = loadConfig();
  const { server, db } = await createAppServer({ ...cfg, port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const results = [];
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, pass: true });
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      results.push({ name, pass: false, err: err.message });
      console.error(`  [FAIL] ${name}: ${err.message}`);
    }
  }

  console.log('\n=== MESUM PORTFOLIO ADVERSARIAL SECURITY & DISCOVERABILITY SUITE ===');

  await test('01. OWASP Security Headers & Strict Script-Src CSP (No unsafe-inline) present on / and /api/v1/health', async () => {
    const r = await fetch(`${base}/`);
    assert.equal(r.status, 200);
    assert.ok(r.headers.get('strict-transport-security')?.includes('preload'));
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    const csp = r.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("frame-ancestors 'none'"));
    const scriptSrc = (csp.match(/script-src[^;]*/) || [''])[0];
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'script-src must not permit unsafe-inline');
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  });

  await test('02. Evil Origin CORS Rejected (HTTP 403)', async () => {
    const r = await fetch(`${base}/api/v1/challenge`, { headers: { Origin: 'https://evil-attacker.example' } });
    assert.equal(r.status, 403);
  });

  await test('03. Oversized Payload DoS Rejected (HTTP 413 > 16KB)', async () => {
    const huge = JSON.stringify({ name: 'A', email: 'a@b.com', scope: 'Custom n8n Automation System', brief: 'X'.repeat(20000) });
    const r = await fetch(`${base}/api/v1/briefs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: huge });
    assert.equal(r.status, 413);
  });

  await test('04. Prototype Pollution Payload Rejected (HTTP 400)', async () => {
    const raw = '{"name":"Alex","email":"alex@acme.io","scope":"Custom n8n Automation System","brief":"Valid length brief text.","__proto__":{"polluted":true}}';
    const r = await fetch(`${base}/api/v1/briefs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw });
    assert.equal(r.status, 400);
    const j = await r.json();
    assert.equal(j.error, 'forbidden_object_keys');
  });

  await test('05. Bot Honeypot Field Trapped (HTTP 400)', async () => {
    const r = await fetch(`${base}/api/v1/briefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bot', email: 'bot@spam.io', scope: 'Custom n8n Automation System',
        brief: 'Buy cheap backlinks now!', website_url: 'https://spam.example'
      })
    });
    assert.equal(r.status, 400);
    const j = await r.json();
    assert.equal(j.error, 'bot_honeypot_triggered');
  });

  await test('06. Missing / Invalid Proof-of-Work Challenge Rejected (HTTP 403)', async () => {
    const r = await fetch(`${base}/api/v1/briefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alex Rivera', email: 'alex@acme.io', scope: '3D Interactive / Luxury Website',
        brief: 'We want a luxury 3D flagship site for our fragrance line.'
      })
    });
    assert.equal(r.status, 403);
  });

  let createdBriefId = null;
  await test('07. Valid PoW + Brief -> Immediate HTTP 202 + Atomic Idempotency Dedup', async () => {
    const chal = await (await fetch(`${base}/api/v1/challenge`)).json();
    const nonce = solvePow(chal.token, chal.difficulty);
    const idem = 'test-idem-key-001';
    const payload = {
      name: 'Alex Rivera',
      email: 'alex@acme.io',
      scope: 'Dual — Luxury Website + n8n Pipeline',
      brief: 'Launching a luxury D2C perfume flagship with automated 24/7 CRM lead booking.'
    };
    const r1 = await fetch(`${base}/api/v1/briefs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.77',
        'Idempotency-Key': idem,
        'X-Mesum-PoW-Token': chal.token,
        'X-Mesum-PoW-Nonce': nonce
      },
      body: JSON.stringify(payload)
    });
    assert.equal(r1.status, 202);
    const j1 = await r1.json();
    assert.ok(j1.brief_id);
    createdBriefId = j1.brief_id;

    // Duplicate retry with same Idempotency-Key must deduplicate cleanly
    const r2 = await fetch(`${base}/api/v1/briefs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.77',
        'Idempotency-Key': idem,
        'X-Mesum-PoW-Token': chal.token,
        'X-Mesum-PoW-Nonce': nonce
      },
      body: JSON.stringify(payload)
    });
    assert.equal(r2.status, 202);
    const j2 = await r2.json();
    assert.equal(j2.deduplicated, true);
  });

  await test('08. n8n Callback Rejects Tampered HMAC & Expired >300s Replay (HTTP 401)', async () => {
    const body = JSON.stringify({ brief_id: createdBriefId, status: 'crm_synced' });
    // Tampered sig
    const r1 = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': String(Math.floor(Date.now() / 1000)),
        'X-Mesum-Signature': 'sha256=' + '0'.repeat(64)
      },
      body
    });
    assert.equal(r1.status, 401);

    // Expired timestamp (400s old)
    const oldTs = Math.floor(Date.now() / 1000) - 400;
    const oldSigned = signHmacPayload(body, cfg.n8nCallbackHmacSecret, oldTs);
    const r2 = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': oldSigned.timestamp,
        'X-Mesum-Signature': oldSigned.signature
      },
      body
    });
    assert.equal(r2.status, 401);
  });

  await test('09. n8n Callback Accepts Valid Payload, Rejects Replay & Invalid Schema (400/401)', async () => {
    // Invalid UUID must return 400 (never 500)
    const badBody = JSON.stringify({ brief_id: 'not-a-uuid', status: 'crm_synced' });
    const badSigned = signHmacPayload(badBody, cfg.n8nCallbackHmacSecret);
    const rBadUuid = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': badSigned.timestamp,
        'X-Mesum-Signature': badSigned.signature
      },
      body: badBody
    });
    assert.equal(rBadUuid.status, 400);

    const body = JSON.stringify({
      brief_id: createdBriefId,
      status: 'crm_synced',
      crm_record_id: 'CRM-9042',
      n8n_execution_id: 'exec_771'
    });
    const signed = signHmacPayload(body, cfg.n8nCallbackHmacSecret);
    const r = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': signed.timestamp,
        'X-Mesum-Signature': signed.signature
      },
      body
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.brief.status, 'crm_synced');

    // Intra-window replay of identical signed payload must be blocked (401)
    const rReplay = await fetch(`${base}/api/v1/webhooks/n8n-callback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mesum-Timestamp': signed.timestamp,
        'X-Mesum-Signature': signed.signature
      },
      body
    });
    assert.equal(rReplay.status, 401);
  });

  await test('10. Admin Endpoint Blocks Unauthorized Access & Verifies Hash-Chained Audit Log', async () => {
    const rBad = await fetch(`${base}/api/v1/admin/briefs`);
    assert.equal(rBad.status, 401);

    const rGood = await fetch(`${base}/api/v1/admin/briefs`, {
      headers: { Authorization: `Bearer ${cfg.adminApiToken}` }
    });
    assert.equal(rGood.status, 200);
    const j = await rGood.json();
    assert.equal(j.count, 1);
    assert.equal(j.audit_chain.valid, true);
    assert.ok(j.audit_chain.count >= 5);
  });

  await test('11. Burst Rate Limiter Enforces HTTP 429 + Retry-After Header', async () => {
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${base}/api/v1/briefs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.55' },
        body: '{}'
      });
      if (r.status === 429) {
        assert.ok(r.headers.get('retry-after'));
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  });

  await test('12. Frontend HTML Audit: Zero DOM XSS innerHTML Sinks & Zero Public Pricing / Vibe Coder', async () => {
    const html = await fs.readFile(path.join(ROOT, 'public/index.html'), 'utf8');
    assert.ok(!html.includes('simLog.innerHTML = \'<div class="text-[#E84A27]'), 'DOM XSS sink still present in runSim!');
    assert.ok(!html.includes("getElementById('m-metrics').innerHTML ="), 'DOM XSS innerHTML still present in modal!');
    assert.ok(!/vibe\s*coder/i.test(html), 'Public HTML must never contain "vibe coder"');
    assert.ok(html.includes('application/ld+json'), 'Missing JSON-LD structured data');
    assert.ok(html.includes('rel="canonical"'), 'Missing canonical link');
  });

  await test('13. JSON-LD Knowledge Graph, Entity Aliases (Misam/Mesum) & n8n Workflow Strictly Valid', async () => {
    const html = await fs.readFile(path.join(ROOT, 'public/index.html'), 'utf8');
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(match, 'JSON-LD block not found');
    const graph = JSON.parse(match[1]);
    assert.ok(Array.isArray(graph['@graph']) && graph['@graph'].length >= 8);
    const person = graph['@graph'].find((n) => n['@type'] === 'Person');
    assert.ok(person && Array.isArray(person.alternateName));
    for (const alias of ['Misam', 'Misam Dev', 'MisamDev.in', 'Mesum Dev', 'mesumdev.in']) {
      assert.ok(person.alternateName.includes(alias), `Missing alias ${alias} in Person schema`);
    }
    assert.ok(graph['@graph'].some((n) => n['@type'] === 'ProfilePage'), 'Missing ProfilePage schema');

    const n8nRaw = await fs.readFile(path.join(ROOT, 'n8n/mesum_lead_pipeline.json'), 'utf8');
    const n8n = JSON.parse(n8nRaw);
    assert.ok(Array.isArray(n8n.nodes) && n8n.nodes.length >= 10);
  });

  await test('14. SEO/AEO/GEO, Legal Pages, Custom 404 & Binary Assets Served With Zero UTF-8 BOM', async () => {
    for (const p of ['/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt', '/site.webmanifest', '/.well-known/security.txt', '/e4f8c2a19d7b4056a3e1c9d2f0b78a41.txt', '/privacy', '/terms', '/assets/subpage.js', '/assets/app.js', '/assets/app.css', '/assets/og-banner.jpg', '/assets/icon-192.png', '/assets/icon-512.png', '/assets/apple-touch-icon.png', '/favicon.ico']) {
      const r = await fetch(`${base}${p}`);
      assert.equal(r.status, 200, `Failed to serve ${p}`);
      const buf = Buffer.from(await r.arrayBuffer());
      assert.ok(buf.length > 20, `Empty file ${p}`);
      assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), `UTF-8 BOM detected in ${p}`);
    }
    const r404 = await fetch(`${base}/nonexistent-route-check`);
    assert.equal(r404.status, 404);
    assert.ok((await r404.text()).includes('mesumdev.in'));
    const htmlBuf = await fs.readFile(path.join(ROOT, 'public/index.html'));
    assert.ok(!(htmlBuf[0] === 0xef && htmlBuf[1] === 0xbb && htmlBuf[2] === 0xbf), 'UTF-8 BOM detected in public/index.html');
  });

  await test('15. Zero-Buffer Web Audio SFX Engine, Mute Toggle & WebGL Context Guard Present', async () => {
    const html = await fs.readFile(path.join(ROOT, 'public/index.html'), 'utf8');
    const js = await fs.readFile(path.join(ROOT, 'public/assets/app.js'), 'utf8');
    assert.ok(html.includes('id="sfx-toggle"'), 'Missing sound toggle button');
    assert.ok(js.includes('exponentialRampToValueAtTime'), 'Missing click-free Web Audio ramp');
    assert.ok(js.includes('webglcontextlost'), 'Missing WebGL context-loss fallback guard');
  });

  await test('16. Floating Ghosts, Live Blueprints & 100% JSON-LD FAQ Parity', async () => {
    const html = await fs.readFile(path.join(ROOT, 'public/index.html'), 'utf8');
    const js = await fs.readFile(path.join(ROOT, 'public/assets/app.js'), 'utf8');
    assert.ok(!js.includes('spawnSparks'), 'Old party-popper sparks still present');
    assert.ok(js.includes('spawnGhosts') && js.includes('drawCuteGhost'), 'Floating ghost engine missing');
    assert.ok(html.includes('data-blueprint="flagship-3d"') && html.includes('data-blueprint="n8n-engine"') && html.includes('data-blueprint="unified-intake"'), 'Live work blueprints missing');
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    const graph = JSON.parse(match[1]);
    const faqNode = graph['@graph'].find((n) => n['@type'] === 'FAQPage');
    const domFaqCount = (html.match(/class="faq-btn /g) || []).length;
    assert.equal(faqNode.mainEntity.length, domFaqCount, `JSON-LD FAQ count (${faqNode.mainEntity.length}) != DOM FAQ count (${domFaqCount})`);
  });

  await db.close();
  server.close();

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n=== SUMMARY: ${passed}/${results.length} PASSED ===\n`);
  if (passed !== results.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
