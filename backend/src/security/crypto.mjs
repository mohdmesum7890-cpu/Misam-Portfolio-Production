import crypto from 'node:crypto';

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function saltedHash(value, pepper) {
  return crypto.createHmac('sha256', pepper).update(String(value).trim().toLowerCase()).digest('hex');
}

export function timingSafeEqualStr(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a || '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Signs payload using HMAC-SHA256 over `${timestamp}.${rawBody}`
 */
export function signHmacPayload(rawBody, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return { timestamp: String(timestampSec), signature: `sha256=${sig}` };
}

/**
 * Verifies raw-body HMAC-SHA256 + replay window (default 300s)
 */
export function verifyHmacRequest(rawBody, signatureHeader, timestampHeader, secret, replayWindowSec = 300) {
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > replayWindowSec) {
    return { ok: false, reason: 'replay_window_exceeded' };
  }
  if (typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) {
    return { ok: false, reason: 'missing_signature' };
  }
  const expected = signHmacPayload(rawBody, secret, ts).signature;
  if (!timingSafeEqualStr(signatureHeader, expected)) {
    return { ok: false, reason: 'signature_mismatch' };
  }
  return { ok: true, timestamp: ts };
}

/**
 * Stateless Signed SHA-256 Proof-of-Work Challenge (Zero-dependency anti-bot fallback)
 */
export function issuePowChallenge(powSecret, difficulty = 3, ttlSec = 300) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const salt = crypto.randomBytes(12).toString('hex');
  const payload = `${salt}.${exp}.${difficulty}`;
  const mac = crypto.createHmac('sha256', powSecret).update(payload).digest('hex');
  return {
    token: `${payload}.${mac}`,
    salt,
    exp,
    difficulty
  };
}

export function verifyPowSolution(token, nonce, powSecret) {
  if (typeof token !== 'string' || (typeof nonce !== 'string' && typeof nonce !== 'number')) {
    return { ok: false, reason: 'missing_pow' };
  }
  const parts = token.split('.');
  if (parts.length !== 4) return { ok: false, reason: 'malformed_pow_token' };
  const [salt, expStr, diffStr, mac] = parts;
  const exp = Number(expStr);
  const diff = Number(diffStr);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) {
    return { ok: false, reason: 'pow_expired' };
  }
  const expectedMac = crypto.createHmac('sha256', powSecret).update(`${salt}.${expStr}.${diffStr}`).digest('hex');
  if (!timingSafeEqualStr(mac, expectedMac)) {
    return { ok: false, reason: 'pow_token_tampered' };
  }
  const digest = sha256Hex(`${token}:${nonce}`);
  if (!digest.startsWith('0'.repeat(Math.max(1, Math.min(6, diff))))) {
    return { ok: false, reason: 'pow_insufficient_work' };
  }
  return { ok: true, digest };
}
