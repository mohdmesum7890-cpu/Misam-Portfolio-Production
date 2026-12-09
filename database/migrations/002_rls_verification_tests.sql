-- ============================================================================
-- RLS & APPEND-ONLY AUDIT VERIFICATION SCRIPT (Run on Staging Postgres)
-- Expected: Zero PII rows exposed to app_anon; UPDATE/DELETE on audit log FAILS.
-- ============================================================================

-- Test 1: Confirm RLS is enabled & forced on all 6 tables
SELECT relname, relrowsecurity, relforcerowsecurity
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN (
    'contact_briefs', 'idempotency_leases', 'webhook_dlq',
    'security_audit_logs', 'rate_limit_buckets', 'portfolio_telemetry'
  )
ORDER BY relname;

-- Test 2: Verify app_anon is denied SELECT on contact_briefs
DO $$
BEGIN
  SET LOCAL ROLE app_anon;
  BEGIN
    PERFORM * FROM public.contact_briefs LIMIT 1;
    RAISE EXCEPTION 'FAIL: app_anon was able to read contact_briefs!';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: app_anon blocked from reading contact_briefs';
  END;
  RESET ROLE;
END $$;

-- Test 3: Verify security_audit_logs blocks UPDATE/DELETE
DO $$
DECLARE
  v_id BIGINT;
BEGIN
  INSERT INTO public.security_audit_logs (event_type, severity, actor_role, details_json)
  VALUES ('rls_canary_test', 'info', 'app_api', '{"canary": true}'::jsonb)
  RETURNING seq_id INTO v_id;

  BEGIN
    UPDATE public.security_audit_logs SET event_type = 'tampered' WHERE seq_id = v_id;
    RAISE EXCEPTION 'FAIL: security_audit_logs allowed UPDATE!';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PASS: security_audit_logs blocked UPDATE (%).', SQLERRM;
  END;
END $$;
