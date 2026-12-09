#!/usr/bin/env node
/**
 * MESUM Portfolio — Automated IndexNow Instant Indexing Script
 * Pings Bing, Yandex, and participating search engines on every deploy.
 * Ref: https://www.bing.com/webmasters/indexnow
 */
const DOMAIN = process.env.PUBLIC_DOMAIN || 'mesumdev.in';
const KEY = process.env.INDEXNOW_KEY || '';

if (!KEY) {
  console.error('[IndexNow] Set INDEXNOW_KEY in environment before running.');
  process.exit(1);
}

const payload = {
  host: DOMAIN,
  key: KEY,
  keyLocation: `https://${DOMAIN}/${KEY}.txt`,
  urlList: [
    `https://${DOMAIN}/`,
    `https://${DOMAIN}/llms.txt`,
    `https://${DOMAIN}/llms-full.txt`,
    `https://${DOMAIN}/sitemap.xml`
  ]
};

async function ping() {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload)
  });
  console.log(`[IndexNow] HTTP ${res.status} (${res.statusText}) for ${payload.urlList.length} URLs`);
  if (!res.ok) process.exit(1);
}

ping().catch((err) => {
  console.error('[IndexNow] Error:', err.message);
  process.exit(1);
});
