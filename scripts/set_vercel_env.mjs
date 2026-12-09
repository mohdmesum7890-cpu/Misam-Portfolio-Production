import { execSync } from 'node:child_process';
import crypto from 'node:crypto';

// Dynamic credential resolution: never commit plaintext secrets to source control!
function resolveSecret(name) {
  if (process.env[name] && process.env[name].trim().length > 0) {
    return process.env[name].trim();
  }
  return crypto.randomBytes(32).toString('hex');
}

const vars = [
  ['HASH_PEPPER', resolveSecret('HASH_PEPPER')],
  ['POW_SECRET', resolveSecret('POW_SECRET')],
  ['N8N_WEBHOOK_HMAC_SECRET', resolveSecret('N8N_WEBHOOK_HMAC_SECRET')],
  ['N8N_CALLBACK_HMAC_SECRET', resolveSecret('N8N_CALLBACK_HMAC_SECRET')],
  ['ADMIN_API_TOKEN', resolveSecret('ADMIN_API_TOKEN')],
  ['OUTBOUND_SINK_MODE', process.env.OUTBOUND_SINK_MODE || 'staging'],
  ['POW_DIFFICULTY', process.env.POW_DIFFICULTY || '3'],
  ['ALLOWED_ORIGINS', process.env.ALLOWED_ORIGINS || 'https://mesumdev.in,https://www.mesumdev.in,https://mesum-portfolio-production.vercel.app']
];

for (const [name, val] of vars) {
  for (const env of ['production', 'preview']) {
    try {
      console.log(`Setting ${name} for ${env}...`);
      const cmd = `vercel env add ${name} ${env} --value "${val}" --force --yes`;
      const out = execSync(cmd, { encoding: 'utf8' });
      console.log(`  ✓ ${name} [${env}] set`);
    } catch (e) {
      console.error(`  ✗ Error setting ${name} [${env}]:`, e.message);
    }
  }
}

console.log('Finished setting Vercel Environment Variables.');
