# MESUM Portfolio — Full-Stack Production Architecture, Dual-End Security & SEO/AEO/GEO Stack

## 1. What Was Built

| Layer | Files | Key Capabilities |
| :--- | :--- | :--- |
| **Hardened Frontend + SEO/AEO/GEO** | `public/index.html`, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, `site.webmanifest`, `.well-known/security.txt` | Eliminated live DOM XSS sinks (`runSim`, `m-metrics`), added honeypot + SHA-256 PoW + `Idempotency-Key` + live `/api/v1/briefs` & cookieless `/api/v1/telemetry`, full Schema.org JSON-LD `@graph`, AI crawler governance, and heading hierarchy fix. |
| **PostgreSQL 16+ Database & RLS** | `database/migrations/001_core_schema_and_rls.sql`, `002_rls_verification_tests.sql` | 6 hardened tables (`contact_briefs`, `idempotency_leases`, `webhook_dlq`, `security_audit_logs`, `rate_limit_buckets`, `portfolio_telemetry`), `FORCE ROW LEVEL SECURITY`, least-privilege roles (`app_anon`, `app_api`, `app_admin`), and immutable SHA-256 hash-chained audit logs. |
| **Hardened Node.js API** | `backend/src/server.mjs`, `security/*`, `db/adapter.mjs`, `services/n8nDispatcher.mjs` | Zero-bloat Node 18+ API with OWASP headers, strict CORS + `Sec-Fetch-Site`, 16KB body cap, prototype-pollution defense, dual-key rate limiting (`429`), Turnstile + SHA-256 PoW, immediate HTTP `202` ACK, raw-body HMAC-SHA256 + 300s replay check, and async n8n dispatch with DLQ fallback. |
| **n8n Production Pipeline** | `n8n/mesum_lead_pipeline.json` | 10-node importable workflow: Raw-Body Webhook -> HMAC-SHA256 + 300s check -> Immediate HTTP 202 ACK -> Postgres atomic idempotency lease -> AI Qualifier -> CRM Upsert (429 backoff) -> `OUTBOUND_SINK_MODE` staging guard -> signed callback to `/api/v1/webhooks/n8n-callback`. |
| **Edge WAF, Docker & Indexing** | `infra/nginx.conf`, `infra/Dockerfile`, `infra/docker-compose.yml`, `infra/.env.example`, `scripts/indexnow_ping.mjs` | TLS 1.3 Nginx reverse proxy + edge rate limiting, non-root read-only container, full Docker Compose stack, and IndexNow instant-indexing ping script. |
| **Adversarial Security Suite** | `tests/adversarial_security_suite.mjs` | 14 live HTTP + static security & discoverability assertions. |

## 2. Pre-Launch Find-and-Replace Checklist

Before deploying to your VPS, replace these placeholders across `public/index.html`, `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`, `public/.well-known/security.txt`, and `infra/nginx.conf`:
1. `https://mesum.dev` -> your live production domain.
2. `https://cal.com` -> your live Cal.ai / Cal.com booking URL.
3. `https://instagram.com`, `https://x.com`, `https://linkedin.com` -> your exact profile URLs.
4. Copy `infra/.env.example` to `infra/.env` and generate 64-char hex secrets (`openssl rand -hex 32`).
5. Keep `OUTBOUND_SINK_MODE=staging` until your first staging test brief completes end-to-end, then switch to `production`.

## 3. Quick Launch Commands

```bash
# 1. Run the live 14-vector adversarial security & SEO/AEO/GEO suite locally
node tests/adversarial_security_suite.mjs

# 2. Boot the full production stack (PostgreSQL 16 + API + n8n + Nginx)
cd infra && cp .env.example .env && docker compose up -d --build

# 3. Verify PostgreSQL RLS & immutable audit triggers
psql "$DATABASE_URL" -f database/migrations/002_rls_verification_tests.sql

# 4. Ping IndexNow for instant crawl discovery after deploy
INDEXNOW_KEY=your_key PUBLIC_DOMAIN=your-domain.com node scripts/indexnow_ping.mjs
```

## 4. Authoritative Standards & References
- [PostgreSQL Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [OWASP Content Security Policy Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
- [OWASP HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)
- [Cloudflare Turnstile Server-Side Validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [Google Search Central Structured Data Guidelines](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)
- [Google Search Central Robots Meta Tags](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)
