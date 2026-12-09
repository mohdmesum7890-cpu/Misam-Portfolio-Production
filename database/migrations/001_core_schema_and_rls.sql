-- ============================================================================
-- MESUM PORTFOLIO — POSTGRESQL 16+ HARDENED SCHEMA & ROW-LEVEL SECURITY (RLS)
-- Compatible with: Supabase PostgreSQL 16+ AND Self-Hosted Docker PostgreSQL 16+
-- Ref: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- 1. Least-Privilege Database Roles (idempotent creation)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_anon') THEN
    CREATE ROLE app_anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    CREATE ROLE app_admin NOLOGIN NOINHERIT;
  END IF;
END
$$;

-- Revoke unsafe default PUBLIC privileges
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_anon, app_api, app_admin;

-- 2. Custom Domain Types
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'brief_status') THEN
    CREATE TYPE brief_status AS ENUM (
      'received',
      'dispatched',
      'qualified',
      'crm_synced',
      'booked',
      'dlq_failed',
      'spam_blocked'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'lease_status') THEN
    CREATE TYPE lease_status AS ENUM ('processing', 'completed', 'failed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'audit_severity') THEN
    CREATE TYPE audit_severity AS ENUM ('info', 'warn', 'high', 'critical');
  END IF;
END
$$;

-- 3. Contact Briefs (Primary Lead Intake Table — Strict Zero-Anon-Read)
CREATE TABLE IF NOT EXISTS public.contact_briefs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key   VARCHAR(128) NOT NULL UNIQUE,
  sender_name       VARCHAR(120) NOT NULL CHECK (char_length(trim(sender_name)) >= 2),
  sender_email      CITEXT NOT NULL CHECK (sender_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  email_hash        CHAR(64) NOT NULL,
  scope             VARCHAR(100) NOT NULL CHECK (scope IN (
                      '3D Interactive / Luxury Website',
                      'Custom n8n Automation System',
                      'Dual — Luxury Website + n8n Pipeline'
                    )),
  brief_body        TEXT NOT NULL CHECK (char_length(trim(brief_body)) BETWEEN 10 AND 4000),
  status            brief_status NOT NULL DEFAULT 'received',
  risk_score        SMALLINT NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
  ip_hash           CHAR(64) NOT NULL,
  user_agent_hash   CHAR(64),
  utm_source        VARCHAR(64),
  utm_medium        VARCHAR(64),
  utm_campaign      VARCHAR(64),
  referrer_host     VARCHAR(255),
  ai_classification JSONB,
  crm_record_id     VARCHAR(128),
  n8n_execution_id  VARCHAR(128),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_briefs_status_created ON public.contact_briefs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_briefs_email_hash ON public.contact_briefs (email_hash);

-- 4. Three-State Atomic Idempotency Leases (RG3 Anti-Duplicate Guard)
CREATE TABLE IF NOT EXISTS public.idempotency_leases (
  idempotency_key   VARCHAR(128) PRIMARY KEY,
  status            lease_status NOT NULL DEFAULT 'processing',
  resource_id       UUID,
  response_code     SMALLINT,
  acquired_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at      TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_leases_expires_at ON public.idempotency_leases (expires_at);

-- 5. Webhook Dead-Letter Queue (DLQ) for Zero Dropped Leads
CREATE TABLE IF NOT EXISTS public.webhook_dlq (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id          UUID REFERENCES public.contact_briefs(id) ON DELETE CASCADE,
  target_url        TEXT NOT NULL,
  payload_json      JSONB NOT NULL,
  payload_sha256    CHAR(64) NOT NULL,
  http_status       SMALLINT,
  error_code        VARCHAR(64) NOT NULL,
  error_message     TEXT,
  retry_count       SMALLINT NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries       SMALLINT NOT NULL DEFAULT 6,
  next_retry_at     TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '1 minute'),
  resolved_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dlq_pending ON public.webhook_dlq (next_retry_at) WHERE resolved_at IS NULL;

-- 6. Tamper-Evident Append-Only Hash-Chained Security Audit Log
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  seq_id            BIGSERIAL PRIMARY KEY,
  event_id          UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  event_type        VARCHAR(64) NOT NULL,
  severity          audit_severity NOT NULL DEFAULT 'info',
  actor_role        VARCHAR(32) NOT NULL,
  ip_hash           CHAR(64),
  route             VARCHAR(128),
  http_status       SMALLINT,
  details_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash         CHAR(64) NOT NULL,
  row_hash          CHAR(64) NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_type_created ON public.security_audit_logs (event_type, created_at DESC);

-- 7. Atomic Sliding-Window Rate-Limit Buckets
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key        VARCHAR(128) PRIMARY KEY,
  window_start      TIMESTAMPTZ NOT NULL DEFAULT now(),
  hit_count         INTEGER NOT NULL DEFAULT 1,
  blocked_until     TIMESTAMPTZ
);

-- 8. Privacy-Preserving Cookieless Portfolio Telemetry
CREATE TABLE IF NOT EXISTS public.portfolio_telemetry (
  id                BIGSERIAL PRIMARY KEY,
  event_name        VARCHAR(48) NOT NULL CHECK (event_name IN (
                      'page_view', 'case_study_open', 'n8n_sim_run',
                      'cal_cta_click', 'email_copy', 'theme_toggle', 'brief_submitted'
                    )),
  event_label       VARCHAR(80),
  referrer_host     VARCHAR(255),
  viewport_class    VARCHAR(16) CHECK (viewport_class IN ('mobile', 'tablet', 'desktop')),
  session_day_hash  CHAR(64) NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_event_time ON public.portfolio_telemetry (event_name, created_at DESC);

-- 9. Triggers: updated_at + Immutable Hash-Chained Audit Log
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_briefs_updated_at ON public.contact_briefs;
CREATE TRIGGER trg_briefs_updated_at
  BEFORE UPDATE ON public.contact_briefs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.compute_audit_hash_chain()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE
  v_prev_hash CHAR(64);
BEGIN
  PERFORM pg_advisory_xact_lock(7272026);
  SELECT row_hash INTO v_prev_hash
  FROM public.security_audit_logs
  ORDER BY seq_id DESC
  LIMIT 1;

  NEW.prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
  NEW.row_hash := encode(
    digest(
      NEW.prev_hash || '|' || NEW.event_id::text || '|' || NEW.event_type || '|' ||
      NEW.severity::text || '|' || COALESCE(NEW.ip_hash, '') || '|' ||
      NEW.details_json::text || '|' || extract(epoch FROM NEW.created_at)::text,
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_hash_chain ON public.security_audit_logs;
CREATE TRIGGER trg_audit_hash_chain
  BEFORE INSERT ON public.security_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.compute_audit_hash_chain();

CREATE OR REPLACE FUNCTION public.prevent_audit_tampering()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SECURITY_VIOLATION: security_audit_logs is strictly append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_no_mutate ON public.security_audit_logs;
CREATE TRIGGER trg_audit_no_mutate
  BEFORE UPDATE OR DELETE ON public.security_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_tampering();

-- 10. Atomic Rate Limit RPC (callable by app_api)
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_bucket_key VARCHAR(128),
  p_max_hits   INTEGER,
  p_window_sec INTEGER
) RETURNS TABLE(allowed BOOLEAN, remaining INTEGER, reset_epoch BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE
  v_now   TIMESTAMPTZ := now();
  v_start TIMESTAMPTZ;
  v_hits  INTEGER;
BEGIN
  INSERT INTO public.rate_limit_buckets (bucket_key, window_start, hit_count)
  VALUES (p_bucket_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
    SET hit_count = CASE
          WHEN public.rate_limit_buckets.window_start + make_interval(secs => p_window_sec) <= v_now
            THEN 1
          ELSE public.rate_limit_buckets.hit_count + 1
        END,
        window_start = CASE
          WHEN public.rate_limit_buckets.window_start + make_interval(secs => p_window_sec) <= v_now
            THEN v_now
          ELSE public.rate_limit_buckets.window_start
        END
  RETURNING window_start, hit_count INTO v_start, v_hits;

  allowed     := (v_hits <= p_max_hits);
  remaining   := GREATEST(0, p_max_hits - v_hits);
  reset_epoch := extract(epoch FROM (v_start + make_interval(secs => p_window_sec)))::BIGINT;
  RETURN NEXT;
END;
$$;

-- 11. ENABLE & FORCE ROW-LEVEL SECURITY (RLS) ON EVERY TABLE
ALTER TABLE public.contact_briefs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_briefs       FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_leases   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_leases   FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.webhook_dlq          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_dlq          FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs  FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets   FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_telemetry  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_telemetry  FORCE  ROW LEVEL SECURITY;

-- Strict Least-Privilege Table Grants
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_anon, app_api, app_admin;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_anon, app_api, app_admin;

-- app_anon: ZERO read/write on PII/audit/DLQ tables; insert-only on cookieless telemetry
GRANT INSERT ON public.portfolio_telemetry TO app_anon;
GRANT USAGE ON SEQUENCE public.portfolio_telemetry_id_seq TO app_anon;

-- app_api: Scoped backend service grants (cannot DELETE briefs or tamper with audit logs)
GRANT INSERT, SELECT, UPDATE ON public.contact_briefs TO app_api;
GRANT INSERT, SELECT, UPDATE, DELETE ON public.idempotency_leases TO app_api;
GRANT INSERT, SELECT, UPDATE ON public.webhook_dlq TO app_api;
GRANT INSERT, SELECT ON public.security_audit_logs TO app_api;
GRANT INSERT, SELECT ON public.portfolio_telemetry TO app_api;
GRANT USAGE ON SEQUENCE public.security_audit_logs_seq_id_seq, public.portfolio_telemetry_id_seq TO app_api;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(VARCHAR, INTEGER, INTEGER) TO app_api;

-- app_admin: Audited full read + status management (still blocked from mutating audit logs by trigger)
GRANT SELECT, UPDATE ON public.contact_briefs TO app_admin;
GRANT SELECT, UPDATE ON public.webhook_dlq TO app_admin;
GRANT SELECT ON public.security_audit_logs, public.portfolio_telemetry, public.idempotency_leases TO app_admin;

-- RLS Policies (Default-Deny for any unlisted role/command)
CREATE POLICY p_briefs_api_all   ON public.contact_briefs      FOR ALL    TO app_api   USING (true) WITH CHECK (true);
CREATE POLICY p_briefs_admin_rw  ON public.contact_briefs      FOR SELECT TO app_admin USING (true);
CREATE POLICY p_briefs_admin_upd ON public.contact_briefs      FOR UPDATE TO app_admin USING (true) WITH CHECK (true);

CREATE POLICY p_leases_api_all   ON public.idempotency_leases  FOR ALL    TO app_api   USING (true) WITH CHECK (true);
CREATE POLICY p_leases_admin_r   ON public.idempotency_leases  FOR SELECT TO app_admin USING (true);

CREATE POLICY p_dlq_api_all      ON public.webhook_dlq         FOR ALL    TO app_api   USING (true) WITH CHECK (true);
CREATE POLICY p_dlq_admin_rw     ON public.webhook_dlq         FOR ALL    TO app_admin USING (true) WITH CHECK (true);

CREATE POLICY p_audit_api_ins    ON public.security_audit_logs FOR INSERT TO app_api   WITH CHECK (true);
CREATE POLICY p_audit_api_sel    ON public.security_audit_logs FOR SELECT TO app_api   USING (true);
CREATE POLICY p_audit_admin_sel  ON public.security_audit_logs FOR SELECT TO app_admin USING (true);

CREATE POLICY p_rl_api_all       ON public.rate_limit_buckets  FOR ALL    TO app_api   USING (true) WITH CHECK (true);

CREATE POLICY p_tel_anon_ins     ON public.portfolio_telemetry FOR INSERT TO app_anon  WITH CHECK (true);
CREATE POLICY p_tel_api_all      ON public.portfolio_telemetry FOR ALL    TO app_api   USING (true) WITH CHECK (true);
CREATE POLICY p_tel_admin_sel    ON public.portfolio_telemetry FOR SELECT TO app_admin USING (true);

COMMIT;
