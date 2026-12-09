/**
 * Strict Input Validation, Prototype-Pollution Defense, Anti-Bot & Turnstile Verification
 */
import { verifyPowSolution } from './crypto.mjs';

const ALLOWED_SCOPES = new Set([
  '3D Interactive / Luxury Website',
  'Custom n8n Automation System',
  'Dual — Luxury Website + n8n Pipeline'
]);

const ALLOWED_TELEMETRY = new Set([
  'page_view', 'case_study_open', 'n8n_sim_run',
  'cal_cta_click', 'email_copy', 'theme_toggle', 'brief_submitted'
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasPrototypePollutionKeys(obj, depth = 0) {
  if (depth > 8 || !obj || typeof obj !== 'object') return false;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasPrototypePollutionKeys(obj[key], depth + 1)) return true;
  }
  return false;
}

export function sanitizePlainText(str, maxLen) {
  if (typeof str !== 'string') return '';
  // Strip ASCII control chars (except newline/tab) and trim
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let oversized = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (oversized) return;
      total += chunk.length;
      if (total > maxBytes) {
        oversized = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (oversized) {
        return reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => reject(err));
  });
}

export function validateBriefPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_json_object' };
  }
  if (hasPrototypePollutionKeys(body)) {
    return { ok: false, error: 'forbidden_object_keys', securityEvent: 'prototype_pollution_attempt' };
  }

  // Honeypot trap: real humans never fill hidden `website_url`
  if (body.website_url !== undefined && body.website_url !== null && String(body.website_url).trim().length > 0) {
    return { ok: false, error: 'bot_honeypot_triggered', securityEvent: 'honeypot_trap' };
  }

  // Minimum human fill timing check (if client sent form_loaded_at)
  if (body.form_loaded_at !== undefined) {
    const elapsedMs = Date.now() - Number(body.form_loaded_at);
    if (Number.isFinite(elapsedMs) && elapsedMs < 800) {
      return { ok: false, error: 'submission_too_fast', securityEvent: 'bot_speed_trap' };
    }
  }

  const name = sanitizePlainText(body.name, 120);
  const email = sanitizePlainText(body.email, 254).toLowerCase();
  const scope = sanitizePlainText(body.scope, 100);
  const brief = sanitizePlainText(body.brief, 4000);

  if (name.length < 2) return { ok: false, error: 'invalid_name' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\r\n]/.test(email)) {
    return { ok: false, error: 'invalid_email' };
  }
  if (!ALLOWED_SCOPES.has(scope)) return { ok: false, error: 'invalid_scope' };
  if (brief.length < 10) return { ok: false, error: 'brief_too_short' };

  // Risk scoring heuristic (never mutates user message, flags suspicious patterns for audit)
  let riskScore = 0;
  if (/<script|javascript:|onerror=|onload=/i.test(name + ' ' + brief)) riskScore += 45;
  if (/(\bunion\b.*\bselect\b|\bdrop\s+table\b|--\s*$)/i.test(brief)) riskScore += 40;
  if ((brief.match(/https?:\/\//gi) || []).length > 3) riskScore += 20;

  return {
    ok: true,
    data: {
      name,
      email,
      scope,
      brief,
      riskScore: Math.min(100, riskScore),
      utmSource: sanitizePlainText(body.utm_source || '', 64) || null,
      utmMedium: sanitizePlainText(body.utm_medium || '', 64) || null,
      utmCampaign: sanitizePlainText(body.utm_campaign || '', 64) || null,
      referrerHost: sanitizePlainText(body.referrer_host || '', 255) || null
    }
  };
}

export async function verifyHumanChallenge(req, body, config) {
  // Path A: Cloudflare Turnstile server-side validation if configured
  if (config.turnstileSecretKey && typeof body.turnstile_token === 'string' && body.turnstile_token.length > 0) {
    try {
      const form = new URLSearchParams();
      form.append('secret', config.turnstileSecretKey);
      form.append('response', body.turnstile_token);
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form
      });
      const json = await res.json();
      if (json && json.success === true) return { ok: true, method: 'turnstile' };
      return { ok: false, reason: 'turnstile_failed' };
    } catch {
      return { ok: false, reason: 'turnstile_unreachable' };
    }
  }

  // Path B: Zero-dependency Cryptographic SHA-256 Proof-of-Work
  const powToken = req.headers['x-mesum-pow-token'] || body.pow_token;
  const powNonce = req.headers['x-mesum-pow-nonce'] || body.pow_nonce;
  const check = verifyPowSolution(powToken, powNonce, config.powSecret);
  if (!check.ok) return { ok: false, reason: check.reason };
  return { ok: true, method: 'sha256_pow' };
}

const ALLOWED_CALLBACK_STATUSES = new Set([
  'dispatched', 'qualified', 'crm_synced', 'booked', 'dlq_failed'
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateCallbackPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_json_object' };
  }
  if (hasPrototypePollutionKeys(body)) {
    return { ok: false, error: 'forbidden_object_keys', securityEvent: 'prototype_pollution_attempt' };
  }
  const briefId = sanitizePlainText(body.brief_id, 64);
  if (!UUID_RE.test(briefId)) {
    return { ok: false, error: 'invalid_brief_id' };
  }
  const status = body.status === undefined ? 'crm_synced' : sanitizePlainText(body.status, 32);
  if (!ALLOWED_CALLBACK_STATUSES.has(status)) {
    return { ok: false, error: 'invalid_callback_status' };
  }
  const crmRecordId = body.crm_record_id ? sanitizePlainText(body.crm_record_id, 128) : null;
  const n8nExecutionId = body.n8n_execution_id ? sanitizePlainText(body.n8n_execution_id, 128) : null;
  let aiClassification = null;
  if (body.ai_classification !== undefined && body.ai_classification !== null) {
    if (typeof body.ai_classification !== 'object' || Array.isArray(body.ai_classification)) {
      return { ok: false, error: 'invalid_ai_classification' };
    }
    aiClassification = body.ai_classification;
  }
  return {
    ok: true,
    data: {
      briefId,
      status,
      crmRecordId,
      n8nExecutionId,
      aiClassification
    }
  };
}

export function validateTelemetryPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false };
  if (hasPrototypePollutionKeys(body)) return { ok: false };
  const eventName = sanitizePlainText(body.event_name, 48);
  if (!ALLOWED_TELEMETRY.has(eventName)) return { ok: false };
  const vp = ['mobile', 'tablet', 'desktop'].includes(body.viewport_class) ? body.viewport_class : 'desktop';
  return {
    ok: true,
    data: {
      eventName,
      eventLabel: sanitizePlainText(body.event_label || '', 80) || null,
      referrerHost: sanitizePlainText(body.referrer_host || '', 255) || null,
      viewportClass: vp
    }
  };
}
