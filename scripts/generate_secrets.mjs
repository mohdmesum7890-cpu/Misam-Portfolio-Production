import crypto from 'node:crypto';

const secrets = {
  HASH_PEPPER: crypto.randomBytes(32).toString('hex'),
  POW_SECRET: crypto.randomBytes(32).toString('hex'),
  N8N_WEBHOOK_HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
  N8N_CALLBACK_HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
  ADMIN_API_TOKEN: crypto.randomBytes(32).toString('hex')
};

console.log(JSON.stringify(secrets, null, 2));
