import crypto from 'node:crypto';

const isProd = process.env.NODE_ENV === 'production';

function envOrDevSecret(name) {
  const val = process.env[name];
  if (val && val.length >= 16) return val;
  if (isProd) {
    throw new Error(`FATAL: Missing required production secret ${name}`);
  }
  return crypto.createHash('sha256').update(`dev-ephemeral-${name}`).digest('hex');
}

export function loadConfig() {
  const allowedRaw = process.env.ALLOWED_ORIGINS || 'https://mesumdev.in,https://www.mesumdev.in,https://mesum-portfolio-production.vercel.app,http://127.0.0.1:8080,http://localhost:8080';
  return Object.freeze({
    isProd,
    port: Number(process.env.PORT || 8080),
    host: process.env.HOST || '0.0.0.0',
    publicOrigin: process.env.PUBLIC_ORIGIN || 'https://mesumdev.in',
    allowedOrigins: new Set(allowedRaw.split(',').map((s) => s.trim()).filter(Boolean)),
    databaseUrl: process.env.DATABASE_URL || '',
    hashPepper: envOrDevSecret('HASH_PEPPER'),
    powSecret: envOrDevSecret('POW_SECRET'),
    n8nWebhookUrl: process.env.N8N_WEBHOOK_URL || '',
    n8nWebhookHmacSecret: envOrDevSecret('N8N_WEBHOOK_HMAC_SECRET'),
    n8nCallbackHmacSecret: envOrDevSecret('N8N_CALLBACK_HMAC_SECRET'),
    adminApiToken: envOrDevSecret('ADMIN_API_TOKEN'),
    turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY || '',
    outboundSinkMode: process.env.OUTBOUND_SINK_MODE || 'staging',
    maxBodyBytes: 16 * 1024,
    powDifficultyHexZeros: Number(process.env.POW_DIFFICULTY || 3),
    replayWindowSec: 300
  });
}
