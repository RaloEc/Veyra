-- ============================================================================
-- Veyra Admin & Analytics Control Panel (Phases 0-3)
-- RBAC by permissions, privacy-first telemetry, audit logs, and admin RPCs
-- Date: 2026-12-14
-- ============================================================================

-- 1. Extend public.profiles with operational metadata (zero private content)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS created_at       timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_seen_at     timestamptz,
  ADD COLUMN IF NOT EXISTS country          text,
  ADD COLUMN IF NOT EXISTS region           text,
  ADD COLUMN IF NOT EXISTS status           text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS suspended_at     timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_reason text,
  ADD COLUMN IF NOT EXISTS app_platform     text,
  ADD COLUMN IF NOT EXISTS app_version      text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_country_check' AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_country_check
      CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_region_check' AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_region_check
      CHECK (region IS NULL OR char_length(region) <= 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_status_check' AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_status_check
      CHECK (status IN ('active', 'suspended'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_app_platform_check' AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_app_platform_check
      CHECK (app_platform IS NULL OR app_platform IN ('web', 'android', 'ios'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_app_version_check' AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_app_version_check
      CHECK (app_version IS NULL OR char_length(app_version) <= 32);
  END IF;
END $$;

-- Backfill profiles.created_at and last_seen_at from auth.users
UPDATE public.profiles p
SET
  created_at   = COALESCE(u.created_at, p.created_at),
  last_seen_at = COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at)
FROM auth.users u
WHERE u.id = p.id;

-- Protect privileged columns on public.profiles from direct client modification
CREATE OR REPLACE FUNCTION public.fn_protect_profile_is_premium()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_premium       := false;
      NEW.status           := 'active';
      NEW.suspended_at     := NULL;
      NEW.suspended_reason := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.is_premium IS DISTINCT FROM OLD.is_premium THEN
        RAISE EXCEPTION 'Forbidden: cannot modify is_premium directly'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
         OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason THEN
        RAISE EXCEPTION 'Forbidden: cannot modify account suspension status directly'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Forbidden: cannot modify created_at'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. RBAC Tables
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role       text NOT NULL CHECK (role ~ '^[a-z][a-z0-9_]{1,31}$'),
  permission text NOT NULL CHECK (permission IN (
    'dashboard.read',
    'users.read',
    'users.suspend',
    'users.delete',
    'users.plan',
    'analytics.read',
    'billing.read',
    'infra.read',
    'audit.read',
    'staff.manage'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, permission)
);

CREATE TABLE IF NOT EXISTS public.staff_members (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role ~ '^[a-z][a-z0-9_]{1,31}$'),
  active     boolean NOT NULL DEFAULT true,
  notes      text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email    text,
  actor_role     text NOT NULL,
  action         text NOT NULL,
  target_user_id uuid,
  target_email   text,
  details        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
  ON public.admin_audit_logs (target_user_id, created_at DESC)
  WHERE target_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.admin_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_members    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_settings   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.role_permissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.staff_members    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_settings   FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.role_permissions TO service_role;
GRANT ALL ON TABLE public.staff_members    TO service_role;
GRANT ALL ON TABLE public.admin_audit_logs TO service_role;
GRANT ALL ON TABLE public.admin_settings   TO service_role;

-- Seed default settings
INSERT INTO public.admin_settings (key, value)
VALUES
  ('ai_cost_config', '{"usd_per_credit": 0.0005, "usd_per_1k_tokens": 0.0003, "pro_monthly_price_usd": 4.00, "storage_gb_month_usd": 0.021}'::jsonb),
  ('alert_thresholds', '{"daily_ai_credits_user": 350, "daily_ai_credits_global": 5000, "storage_pct_warn": 85, "monthly_cost_usd_warn": 50}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Seed initial roles & permissions
INSERT INTO public.role_permissions (role, permission)
VALUES
  ('owner', 'dashboard.read'),
  ('owner', 'users.read'),
  ('owner', 'users.suspend'),
  ('owner', 'users.delete'),
  ('owner', 'users.plan'),
  ('owner', 'analytics.read'),
  ('owner', 'billing.read'),
  ('owner', 'infra.read'),
  ('owner', 'audit.read'),
  ('owner', 'staff.manage'),

  ('admin', 'dashboard.read'),
  ('admin', 'users.read'),
  ('admin', 'users.suspend'),
  ('admin', 'users.delete'),
  ('admin', 'users.plan'),
  ('admin', 'analytics.read'),
  ('admin', 'billing.read'),
  ('admin', 'infra.read'),
  ('admin', 'audit.read'),

  ('supervisor', 'dashboard.read'),
  ('supervisor', 'users.read'),
  ('supervisor', 'analytics.read'),
  ('supervisor', 'infra.read'),
  ('supervisor', 'audit.read'),

  ('moderator', 'dashboard.read'),
  ('moderator', 'users.read'),
  ('moderator', 'users.suspend')
ON CONFLICT (role, permission) DO NOTHING;

-- Seed owner account idempotently by email
INSERT INTO public.staff_members (user_id, role, active, notes)
SELECT u.id, 'owner', true, 'Initial owner seed'
FROM auth.users u
WHERE LOWER(TRIM(COALESCE(u.email, ''))) = 'ricardo.lopez.18.ralo@gmail.com'
LIMIT 1
ON CONFLICT (user_id) DO UPDATE
  SET role = 'owner', active = true, updated_at = now();

-- 3. Privacy-first Telemetry Tables
CREATE TABLE IF NOT EXISTS public.usage_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature     text NOT NULL CHECK (feature IN (
    'app', 'notes', 'reminders', 'events', 'folders',
    'ai_notes', 'ai_quick_add', 'ai_multimodal',
    'storage', 'google_drive', 'collaboration',
    'pomodoro', 'templates', 'campus_sync', 'export_pdf'
  )),
  action      text NOT NULL CHECK (action IN (
    'session_start', 'heartbeat', 'create', 'update',
    'complete', 'delete', 'share', 'ai_request',
    'upload', 'sync', 'export'
  )),
  platform    text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'ios')),
  app_version text,
  tokens      integer CHECK (tokens IS NULL OR (tokens >= 0 AND tokens <= 2000000)),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usage_events_created
  ON public.usage_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_user_created
  ON public.usage_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_feature_created
  ON public.usage_events (feature, created_at DESC);

CREATE TABLE IF NOT EXISTS public.usage_daily (
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day          date NOT NULL,
  feature      text NOT NULL,
  platform     text NOT NULL DEFAULT 'web',
  events_count integer NOT NULL DEFAULT 0 CHECK (events_count >= 0),
  tokens_used  bigint NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day, feature, platform)
);

CREATE INDEX IF NOT EXISTS idx_usage_daily_day
  ON public.usage_daily (day DESC);
CREATE INDEX IF NOT EXISTS idx_usage_daily_feature_day
  ON public.usage_daily (feature, day DESC);

ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_daily  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.usage_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.usage_daily  FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.usage_events TO service_role;
GRANT ALL ON TABLE public.usage_daily  TO service_role;

-- 4. Client Telemetry RPC (Metadata-only, rate-limited, checks suspension)
CREATE OR REPLACE FUNCTION public.log_usage_event(
  p_feature     text,
  p_action      text,
  p_platform    text DEFAULT 'web',
  p_app_version text DEFAULT NULL,
  p_tokens      integer DEFAULT NULL,
  p_country     text DEFAULT NULL,
  p_region      text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid           uuid := auth.uid();
  v_status        text;
  v_last_seen     timestamptz;
  v_cur_country   text;
  v_headers       jsonb;
  v_hdr_country   text;
  v_country       text;
  v_region        text;
  v_version       text;
  v_recent_count  integer;
  v_tokens        integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED');
  END IF;

  -- Check account status
  SELECT p.status, p.last_seen_at, p.country
  INTO v_status, v_last_seen, v_cur_country
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_status = 'suspended' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED');
  END IF;

  -- Validate allowlists
  IF p_feature NOT IN (
    'app', 'notes', 'reminders', 'events', 'folders',
    'ai_notes', 'ai_quick_add', 'ai_multimodal',
    'storage', 'google_drive', 'collaboration',
    'pomodoro', 'templates', 'campus_sync', 'export_pdf'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_FEATURE');
  END IF;

  IF p_action NOT IN (
    'session_start', 'heartbeat', 'create', 'update',
    'complete', 'delete', 'share', 'ai_request',
    'upload', 'sync', 'export'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ACTION');
  END IF;

  IF p_platform NOT IN ('web', 'android', 'ios') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLATFORM');
  END IF;

  -- Lightweight rate limit: max 120 events per minute per user
  SELECT COUNT(*) INTO v_recent_count
  FROM public.usage_events ue
  WHERE ue.user_id = v_uid
    AND ue.created_at > now() - interval '60 seconds';

  IF v_recent_count >= 120 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  END IF;

  -- Resolve approximate country code (never store IP)
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;

  v_hdr_country := UPPER(TRIM(COALESCE(
    v_headers->>'cf-ipcountry',
    v_headers->>'x-vercel-ip-country',
    ''
  )));

  IF v_hdr_country ~ '^[A-Z]{2}$' AND v_hdr_country NOT IN ('XX', 'T1') THEN
    v_country := v_hdr_country;
  ELSIF UPPER(TRIM(COALESCE(p_country, ''))) ~ '^[A-Z]{2}$' THEN
    v_country := UPPER(TRIM(p_country));
  ELSE
    v_country := NULL;
  END IF;

  v_region  := NULLIF(LEFT(TRIM(COALESCE(p_region, '')), 80), '');
  v_version := NULLIF(LEFT(TRIM(COALESCE(p_app_version, '')), 32), '');
  v_tokens  := CASE WHEN p_tokens IS NOT NULL AND p_tokens >= 0 AND p_tokens <= 2000000 THEN p_tokens ELSE NULL END;

  INSERT INTO public.usage_events (user_id, feature, action, platform, app_version, tokens)
  VALUES (v_uid, p_feature, p_action, p_platform, v_version, v_tokens);

  INSERT INTO public.usage_daily (user_id, day, feature, platform, events_count, tokens_used, updated_at)
  VALUES (v_uid, (now() AT TIME ZONE 'UTC')::date, p_feature, p_platform, 1, COALESCE(v_tokens, 0), now())
  ON CONFLICT (user_id, day, feature, platform) DO UPDATE
    SET events_count = public.usage_daily.events_count + 1,
        tokens_used  = public.usage_daily.tokens_used + COALESCE(v_tokens, 0),
        updated_at   = now();

  -- Throttled profile metadata update (every 5 min or if country not yet set)
  IF v_last_seen IS NULL
     OR v_last_seen < now() - interval '5 minutes'
     OR (v_country IS NOT NULL AND v_cur_country IS NULL) THEN
    UPDATE public.profiles
    SET
      last_seen_at = now(),
      country      = COALESCE(v_country, country),
      region       = COALESCE(v_region, region),
      app_platform = p_platform,
      app_version  = COALESCE(v_version, app_version)
    WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object('ok', true, 'status', COALESCE(v_status, 'active'));
END;
$$;

REVOKE ALL ON FUNCTION public.log_usage_event(text, text, text, text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_usage_event(text, text, text, text, integer, text, text) TO authenticated;

-- Daily retention job (prune raw usage_events > 90 days; usage_daily kept)
CREATE OR REPLACE FUNCTION public.rpc_admin_maintenance_daily()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.usage_events
  WHERE created_at < now() - interval '90 days';
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_maintenance_daily() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'veyra_admin_telemetry_retention_daily';
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
  PERFORM cron.schedule(
    'veyra_admin_telemetry_retention_daily',
    '15 4 * * *',
    'SELECT public.rpc_admin_maintenance_daily();'
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron schedule skipped: %', SQLERRM;
END $$;

-- 5. RBAC Helpers & Security Functions
CREATE OR REPLACE FUNCTION public.my_staff_identity()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid          uuid := auth.uid();
  v_role         text;
  v_aal          text;
  v_mfa_enrolled boolean := false;
  v_perms        jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('is_staff', false);
  END IF;

  SELECT sm.role INTO v_role
  FROM public.staff_members sm
  WHERE sm.user_id = v_uid AND sm.active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_staff', false);
  END IF;

  v_aal := COALESCE(NULLIF(auth.jwt()->>'aal', ''), 'aal1');

  SELECT EXISTS (
    SELECT 1 FROM auth.mfa_factors f
    WHERE f.user_id = v_uid AND f.status = 'verified'
  ) INTO v_mfa_enrolled;

  SELECT COALESCE(jsonb_agg(rp.permission ORDER BY rp.permission), '[]'::jsonb)
  INTO v_perms
  FROM public.role_permissions rp
  WHERE rp.role = v_role;

  RETURN jsonb_build_object(
    'is_staff', true,
    'user_id', v_uid,
    'role', v_role,
    'aal', v_aal,
    'mfa_enrolled', v_mfa_enrolled,
    'mfa_verified', (v_aal = 'aal2'),
    'permissions', CASE WHEN v_aal = 'aal2' THEN v_perms ELSE '[]'::jsonb END,
    'role_permissions', v_perms
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_staff_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_staff_identity() TO authenticated;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND COALESCE(auth.jwt()->>'aal', 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.staff_members sm
      JOIN public.role_permissions rp ON rp.role = sm.role
      WHERE sm.user_id = auth.uid()
        AND sm.active = true
        AND rp.permission = p_permission
    );
$$;

REVOKE ALL ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.assert_permission(p_permission text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_aal  text := COALESCE(auth.jwt()->>'aal', 'aal1');
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF v_aal <> 'aal2' THEN
    RAISE EXCEPTION 'Forbidden: MFA verification (aal2) required' USING ERRCODE = '42501';
  END IF;

  SELECT sm.role INTO v_role
  FROM public.staff_members sm
  JOIN public.role_permissions rp ON rp.role = sm.role
  WHERE sm.user_id = v_uid
    AND sm.active = true
    AND rp.permission = p_permission
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: missing permission %', p_permission USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_permission(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_write_audit(
  p_action         text,
  p_target_user_id uuid DEFAULT NULL,
  p_target_email   text DEFAULT NULL,
  p_details        jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_email text;
  v_role  text;
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_uid;
  SELECT sm.role INTO v_role FROM public.staff_members sm WHERE sm.user_id = v_uid;

  INSERT INTO public.admin_audit_logs (
    actor_id, actor_email, actor_role, action, target_user_id, target_email, details
  ) VALUES (
    v_uid, v_email, COALESCE(v_role, 'system'), p_action, p_target_user_id, p_target_email, COALESCE(p_details, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_write_audit(text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

-- Storage cleanup helper for Edge Function admin-user-action (service_role only)
CREATE OR REPLACE FUNCTION public.admin_enqueue_storage_for_deletion(p_target_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  INSERT INTO public.storage_deletion_queue (
    attachment_id, bucket_id, path, size_bytes, owner_id, reason, status, idempotency_key
  )
  SELECT
    a.id,
    a.storage_bucket,
    a.storage_path,
    COALESCE(a.size_bytes, 0),
    p_target_user_id,
    'admin_account_deleted',
    'pending',
    'adm-del:' || p_target_user_id::text || ':' || a.storage_bucket || ':' || a.storage_path
  FROM public.attachments a
  WHERE a.storage_owner_id = p_target_user_id
    AND a.storage_bucket IS NOT NULL
    AND a.storage_path IS NOT NULL
  ON CONFLICT (idempotency_key) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  INSERT INTO public.storage_deletion_queue (
    attachment_id, bucket_id, path, size_bytes, owner_id, reason, status, idempotency_key
  )
  SELECT
    NULL,
    o.bucket_id,
    o.name,
    COALESCE((o.metadata->>'size')::bigint, 0),
    p_target_user_id,
    'admin_account_deleted',
    'pending',
    'adm-del:' || p_target_user_id::text || ':' || o.bucket_id || ':' || o.name
  FROM storage.objects o
  WHERE o.owner = p_target_user_id
    AND o.bucket_id IS NOT NULL
    AND o.name IS NOT NULL
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_enqueue_storage_for_deletion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_enqueue_storage_for_deletion(uuid) TO service_role;

-- 6. Admin Read RPCs (STRICTLY METADATA & COUNTS — ZERO PRIVATE CONTENT)

-- 6.1 Overview Dashboard
CREATE OR REPLACE FUNCTION public.admin_get_overview(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_days             integer := LEAST(GREATEST(COALESCE(p_days, 30), 7), 180);
  v_can_billing      boolean;
  v_total_users      bigint;
  v_dau              bigint;
  v_wau              bigint;
  v_mau              bigint;
  v_new_today        bigint;
  v_new_7d           bigint;
  v_new_30d          bigint;
  v_suspended        bigint;
  v_pro_users        bigint;
  v_free_users       bigint;
  v_pro_polar        bigint;
  v_pro_manual       bigint;
  v_trialing         bigint;
  v_past_due         bigint;
  v_canceled         bigint;
  v_notes_total      bigint;
  v_reminders_total  bigint;
  v_events_total     bigint;
  v_attachments_cnt  bigint;
  v_collabs_cnt      bigint;
  v_ai_reqs_total    bigint;
  v_ai_credits_total bigint;
  v_ai_reqs_window   bigint;
  v_ai_credits_win   bigint;
  v_storage_bytes    bigint;
  v_storage_reserved bigint;
  v_cost_cfg         jsonb;
  v_pro_price        numeric;
  v_mrr_usd          numeric := NULL;
  v_growth_series    jsonb;
  v_ai_series        jsonb;
  v_activity_series  jsonb;
BEGIN
  PERFORM public.assert_permission('dashboard.read');
  v_can_billing := public.has_permission('billing.read');

  SELECT value INTO v_cost_cfg FROM public.admin_settings WHERE key = 'ai_cost_config';
  v_pro_price := COALESCE((v_cost_cfg->>'pro_monthly_price_usd')::numeric, 4.00);

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - interval '24 hours'),
    COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - interval '7 days'),
    COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - interval '30 days'),
    COUNT(*) FILTER (WHERE u.created_at >= date_trunc('day', now())),
    COUNT(*) FILTER (WHERE u.created_at >= now() - interval '7 days'),
    COUNT(*) FILTER (WHERE u.created_at >= now() - interval '30 days'),
    COUNT(*) FILTER (WHERE p.status = 'suspended'),
    COUNT(*) FILTER (WHERE public.get_effective_user_tier(u.id) = 'pro')
  INTO
    v_total_users, v_dau, v_wau, v_mau, v_new_today, v_new_7d, v_new_30d, v_suspended, v_pro_users
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id;

  v_free_users := GREATEST(v_total_users - v_pro_users, 0);

  SELECT
    COUNT(*) FILTER (WHERE tier = 'pro' AND status = 'active' AND provider = 'polar'),
    COUNT(*) FILTER (WHERE tier = 'pro' AND status = 'active' AND (provider IS NULL OR provider <> 'polar')),
    COUNT(*) FILTER (WHERE status = 'trialing'),
    COUNT(*) FILTER (WHERE status = 'past_due'),
    COUNT(*) FILTER (WHERE status = 'canceled')
  INTO v_pro_polar, v_pro_manual, v_trialing, v_past_due, v_canceled
  FROM public.subscriptions;

  IF v_can_billing THEN
    v_mrr_usd := ROUND((v_pro_polar * v_pro_price)::numeric, 2);
  END IF;

  SELECT COUNT(*) INTO v_notes_total FROM public.notes WHERE COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_reminders_total FROM public.reminders WHERE COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_events_total FROM public.events WHERE COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_attachments_cnt FROM public.attachments WHERE deleted_at IS NULL;
  SELECT COUNT(*) INTO v_collabs_cnt FROM public.collaborations;

  SELECT
    COALESCE(SUM(requests_count), 0),
    COALESCE(SUM(credits_used), 0),
    COALESCE(SUM(requests_count) FILTER (WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)), 0),
    COALESCE(SUM(credits_used)   FILTER (WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)), 0)
  INTO v_ai_reqs_total, v_ai_credits_total, v_ai_reqs_window, v_ai_credits_win
  FROM public.ai_usage;

  SELECT
    COALESCE(SUM(used_bytes), 0),
    COALESCE(SUM(reserved_bytes), 0)
  INTO v_storage_bytes, v_storage_reserved
  FROM public.storage_usage;

  -- Daily series (last v_days)
  WITH days AS (
    SELECT generate_series(
      (now() AT TIME ZONE 'UTC')::date - (v_days - 1),
      (now() AT TIME ZONE 'UTC')::date,
      interval '1 day'
    )::date AS day
  ),
  signups AS (
    SELECT (created_at AT TIME ZONE 'UTC')::date AS day, COUNT(*) AS cnt
    FROM auth.users
    WHERE created_at >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)
    GROUP BY 1
  ),
  ai_d AS (
    SELECT usage_date AS day, SUM(requests_count) AS reqs, SUM(credits_used) AS credits
    FROM public.ai_usage
    WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)
    GROUP BY 1
  ),
  act_d AS (
    SELECT day, COUNT(DISTINCT user_id) AS active_users, SUM(events_count) AS events
    FROM public.usage_daily
    WHERE day >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)
    GROUP BY 1
  )
  SELECT
    jsonb_agg(jsonb_build_object('day', d.day, 'value', COALESCE(s.cnt, 0)) ORDER BY d.day),
    jsonb_agg(jsonb_build_object('day', d.day, 'requests', COALESCE(a.reqs, 0), 'credits', COALESCE(a.credits, 0)) ORDER BY d.day),
    jsonb_agg(jsonb_build_object('day', d.day, 'active_users', COALESCE(ac.active_users, 0), 'events', COALESCE(ac.events, 0)) ORDER BY d.day)
  INTO v_growth_series, v_ai_series, v_activity_series
  FROM days d
  LEFT JOIN signups s ON s.day = d.day
  LEFT JOIN ai_d a ON a.day = d.day
  LEFT JOIN act_d ac ON ac.day = d.day;

  RETURN jsonb_build_object(
    'users', jsonb_build_object(
      'total', v_total_users,
      'dau', v_dau,
      'wau', v_wau,
      'mau', v_mau,
      'new_today', v_new_today,
      'new_7d', v_new_7d,
      'new_30d', v_new_30d,
      'suspended', v_suspended,
      'pro', v_pro_users,
      'free', v_free_users
    ),
    'plans', jsonb_build_object(
      'free', v_free_users,
      'pro_polar', v_pro_polar,
      'pro_manual', v_pro_manual,
      'trialing', v_trialing,
      'past_due', v_past_due,
      'canceled', v_canceled
    ),
    'content_counts', jsonb_build_object(
      'notes', v_notes_total,
      'reminders', v_reminders_total,
      'events', v_events_total,
      'attachments', v_attachments_cnt,
      'collaborations', v_collabs_cnt
    ),
    'ai', jsonb_build_object(
      'requests_total', v_ai_reqs_total,
      'credits_total', v_ai_credits_total,
      'requests_window', v_ai_reqs_window,
      'credits_window', v_ai_credits_win
    ),
    'storage', jsonb_build_object(
      'used_bytes', v_storage_bytes,
      'reserved_bytes', v_storage_reserved,
      'avg_bytes_per_user', CASE WHEN v_total_users > 0 THEN ROUND(v_storage_bytes::numeric / v_total_users) ELSE 0 END
    ),
    'billing', CASE WHEN v_can_billing THEN jsonb_build_object(
      'mrr_usd', v_mrr_usd,
      'pro_price_usd', v_pro_price,
      'paid_polar_count', v_pro_polar
    ) ELSE NULL END,
    'series', jsonb_build_object(
      'signups', COALESCE(v_growth_series, '[]'::jsonb),
      'ai', COALESCE(v_ai_series, '[]'::jsonb),
      'activity', COALESCE(v_activity_series, '[]'::jsonb)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_overview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_overview(integer) TO authenticated;

-- 6.2 Users List (filtered, sorted, paginated)
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search             text DEFAULT NULL,
  p_tier               text DEFAULT NULL,
  p_status             text DEFAULT NULL,
  p_sub_status         text DEFAULT NULL,
  p_country            text DEFAULT NULL,
  p_active_within_days integer DEFAULT NULL,
  p_sort_by            text DEFAULT 'created_at',
  p_sort_dir           text DEFAULT 'desc',
  p_limit              integer DEFAULT 25,
  p_offset             integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_limit  integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_search text    := NULLIF(LOWER(TRIM(COALESCE(p_search, ''))), '');
  v_total  bigint;
  v_items  jsonb;
BEGIN
  PERFORM public.assert_permission('users.read');

  WITH base AS (
    SELECT
      u.id,
      u.email,
      COALESCE(
        NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
        NULLIF(TRIM(u.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(u.email, ''), '@', 1)
      ) AS display_name,
      u.created_at,
      COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) AS last_active_at,
      COALESCE(p.status, 'active') AS account_status,
      p.country,
      p.app_platform,
      public.get_effective_user_tier(u.id) AS effective_tier,
      COALESCE(s.status, 'none') AS sub_status,
      s.provider AS sub_provider,
      sm.role AS staff_role,
      COALESCE(nc.cnt, 0) AS notes_count,
      COALESCE(rc.cnt, 0) AS reminders_count,
      COALESCE(ec.cnt, 0) AS events_count,
      COALESCE(ai.reqs, 0) AS ai_requests,
      COALESCE(ai.credits, 0) AS ai_credits,
      COALESCE(su.used_bytes, 0) AS storage_bytes
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.subscriptions s ON s.user_id = u.id
    LEFT JOIN public.staff_members sm ON sm.user_id = u.id AND sm.active = true
    LEFT JOIN public.storage_usage su ON su.storage_owner_id = u.id
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt FROM public.notes n WHERE n.user_id = u.id AND COALESCE(n.deleted, 0) = 0
    ) nc ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt FROM public.reminders r WHERE r.user_id = u.id AND COALESCE(r.deleted, 0) = 0
    ) rc ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt FROM public.events e WHERE e.user_id = u.id AND COALESCE(e.deleted, 0) = 0
    ) ec ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(a.requests_count), 0) AS reqs, COALESCE(SUM(a.credits_used), 0) AS credits
      FROM public.ai_usage a WHERE a.user_id = u.id
    ) ai ON true
    WHERE (v_search IS NULL OR LOWER(COALESCE(u.email, '')) LIKE '%' || v_search || '%' OR u.id::text LIKE '%' || v_search || '%' OR LOWER(COALESCE(u.raw_user_meta_data->>'full_name', '')) LIKE '%' || v_search || '%')
      AND (p_status IS NULL OR p_status = 'all' OR COALESCE(p.status, 'active') = p_status)
      AND (p_sub_status IS NULL OR p_sub_status = 'all' OR COALESCE(s.status, 'none') = p_sub_status)
      AND (p_country IS NULL OR p_country = 'all' OR (p_country = 'UN' AND p.country IS NULL) OR p.country = UPPER(p_country))
      AND (p_active_within_days IS NULL OR COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - (p_active_within_days || ' days')::interval)
  ),
  filtered AS (
    SELECT * FROM base
    WHERE (p_tier IS NULL OR p_tier = 'all' OR effective_tier = p_tier)
  ),
  counted AS (
    SELECT COUNT(*) AS total FROM filtered
  ),
  ordered AS (
    SELECT * FROM filtered
    ORDER BY
      CASE WHEN p_sort_by = 'created_at'     AND p_sort_dir = 'asc'  THEN created_at END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'created_at'     AND p_sort_dir <> 'asc' THEN created_at END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'last_seen_at'   AND p_sort_dir = 'asc'  THEN last_active_at END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'last_seen_at'   AND p_sort_dir <> 'asc' THEN last_active_at END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'storage_bytes'  AND p_sort_dir = 'asc'  THEN storage_bytes END ASC,
      CASE WHEN p_sort_by = 'storage_bytes'  AND p_sort_dir <> 'asc' THEN storage_bytes END DESC,
      CASE WHEN p_sort_by = 'ai_credits'     AND p_sort_dir = 'asc'  THEN ai_credits END ASC,
      CASE WHEN p_sort_by = 'ai_credits'     AND p_sort_dir <> 'asc' THEN ai_credits END DESC,
      CASE WHEN p_sort_by = 'notes_count'    AND p_sort_dir = 'asc'  THEN notes_count END ASC,
      CASE WHEN p_sort_by = 'notes_count'    AND p_sort_dir <> 'asc' THEN notes_count END DESC,
      created_at DESC
    LIMIT v_limit OFFSET v_offset
  )
  SELECT
    (SELECT total FROM counted),
    COALESCE((SELECT jsonb_agg(row_to_json(ordered)) FROM ordered), '[]'::jsonb)
  INTO v_total, v_items;

  RETURN jsonb_build_object(
    'total', COALESCE(v_total, 0),
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(text, text, text, text, text, integer, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, text, text, text, text, integer, text, text, integer, integer) TO authenticated;

-- 6.3 User Administrative Profile Detail
CREATE OR REPLACE FUNCTION public.admin_get_user_detail(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user            record;
  v_profile         record;
  v_sub             record;
  v_tier            text;
  v_quota_bytes     bigint;
  v_staff_role      text;
  v_mfa_enabled     boolean;
  v_notes_cnt       bigint;
  v_events_cnt      bigint;
  v_reminders_cnt   bigint;
  v_reminders_done  bigint;
  v_folders_cnt     bigint;
  v_attach_cnt      bigint;
  v_collabs_cnt     bigint;
  v_storage_used    bigint := 0;
  v_ai_reqs         bigint := 0;
  v_ai_credits      bigint := 0;
  v_ai_credits_30d  bigint := 0;
  v_ai_multimodal   bigint := 0;
  v_tokens_total    bigint := 0;
  v_cost_cfg        jsonb;
  v_usd_per_credit  numeric;
  v_webhooks        jsonb;
  v_audit           jsonb;
  v_activity_30d    jsonb;
BEGIN
  PERFORM public.assert_permission('users.read');

  SELECT id, email, created_at, last_sign_in_at, email_confirmed_at, raw_user_meta_data
  INTO v_user
  FROM auth.users WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
  SELECT * INTO v_sub     FROM public.subscriptions WHERE user_id = p_user_id;

  v_tier := public.get_effective_user_tier(p_user_id);
  SELECT storage_quota_bytes INTO v_quota_bytes FROM public.plan_limits WHERE tier = v_tier;
  SELECT role INTO v_staff_role FROM public.staff_members WHERE user_id = p_user_id AND active = true;
  SELECT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user_id AND f.status = 'verified') INTO v_mfa_enabled;

  SELECT COUNT(*) INTO v_notes_cnt      FROM public.notes     WHERE user_id = p_user_id AND COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_events_cnt     FROM public.events    WHERE user_id = p_user_id AND COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_reminders_cnt  FROM public.reminders WHERE user_id = p_user_id AND COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_reminders_done FROM public.reminders WHERE user_id = p_user_id AND COALESCE(deleted, 0) = 0 AND status = 'completed';
  SELECT COUNT(*) INTO v_folders_cnt    FROM public.folders   WHERE user_id = p_user_id AND COALESCE(deleted, 0) = 0;
  SELECT COUNT(*) INTO v_attach_cnt     FROM public.attachments WHERE storage_owner_id = p_user_id AND deleted_at IS NULL;
  SELECT COUNT(*) INTO v_collabs_cnt    FROM public.collaborations WHERE owner_id = p_user_id;

  SELECT COALESCE(used_bytes, 0) INTO v_storage_used FROM public.storage_usage WHERE storage_owner_id = p_user_id;

  SELECT
    COALESCE(SUM(requests_count), 0),
    COALESCE(SUM(credits_used), 0),
    COALESCE(SUM(credits_used) FILTER (WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 29), 0),
    COALESCE(SUM(multimodal_count), 0)
  INTO v_ai_reqs, v_ai_credits, v_ai_credits_30d, v_ai_multimodal
  FROM public.ai_usage WHERE user_id = p_user_id;

  SELECT COALESCE(SUM(tokens_used), 0) INTO v_tokens_total
  FROM public.usage_daily WHERE user_id = p_user_id;

  SELECT value INTO v_cost_cfg FROM public.admin_settings WHERE key = 'ai_cost_config';
  v_usd_per_credit := COALESCE((v_cost_cfg->>'usd_per_credit')::numeric, 0.0005);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'event_type', event_type,
    'processing_status', processing_status,
    'received_at', received_at
  ) ORDER BY received_at DESC), '[]'::jsonb)
  INTO v_webhooks
  FROM (
    SELECT event_type, processing_status, received_at
    FROM public.polar_webhook_events
    WHERE user_id = p_user_id
    ORDER BY received_at DESC
    LIMIT 10
  ) w;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'feature', feature,
    'events', SUM(events_count)
  ) ORDER BY SUM(events_count) DESC), '[]'::jsonb)
  INTO v_activity_30d
  FROM public.usage_daily
  WHERE user_id = p_user_id AND day >= (now() AT TIME ZONE 'UTC')::date - 29
  GROUP BY feature;

  IF public.has_permission('audit.read') OR public.has_permission('users.suspend') THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', id,
      'actor_email', actor_email,
      'actor_role', actor_role,
      'action', action,
      'details', details,
      'created_at', created_at
    ) ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_audit
    FROM (
      SELECT id, actor_email, actor_role, action, details, created_at
      FROM public.admin_audit_logs
      WHERE target_user_id = p_user_id
      ORDER BY created_at DESC
      LIMIT 20
    ) al;
  ELSE
    v_audit := '[]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_user.id,
      'email', v_user.email,
      'display_name', COALESCE(
        NULLIF(TRIM(v_user.raw_user_meta_data->>'full_name'), ''),
        NULLIF(TRIM(v_user.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(v_user.email, ''), '@', 1)
      ),
      'created_at', v_user.created_at,
      'last_sign_in_at', v_user.last_sign_in_at,
      'last_seen_at', COALESCE(v_profile.last_seen_at, v_user.last_sign_in_at, v_user.created_at),
      'email_confirmed_at', v_user.email_confirmed_at,
      'status', COALESCE(v_profile.status, 'active'),
      'suspended_at', v_profile.suspended_at,
      'suspended_reason', v_profile.suspended_reason,
      'country', v_profile.country,
      'region', v_profile.region,
      'app_platform', v_profile.app_platform,
      'app_version', v_profile.app_version,
      'staff_role', v_staff_role,
      'mfa_enabled', v_mfa_enabled
    ),
    'subscription', jsonb_build_object(
      'effective_tier', v_tier,
      'tier', COALESCE(v_sub.tier, 'free'),
      'status', COALESCE(v_sub.status, 'none'),
      'provider', v_sub.provider,
      'current_period_start', v_sub.current_period_start,
      'current_period_end', v_sub.current_period_end,
      'trial_ends_at', v_sub.trial_ends_at,
      'cancel_at_period_end', COALESCE(v_sub.cancel_at_period_end, false),
      'polar_customer_id', v_sub.polar_customer_id,
      'recent_webhooks', v_webhooks
    ),
    'usage', jsonb_build_object(
      'notes_count', v_notes_cnt,
      'events_count', v_events_cnt,
      'reminders_count', v_reminders_cnt,
      'reminders_completed_count', v_reminders_done,
      'folders_count', v_folders_cnt,
      'attachments_count', v_attach_cnt,
      'collaborations_count', v_collabs_cnt,
      'storage_used_bytes', COALESCE(v_storage_used, 0),
      'storage_quota_bytes', COALESCE(v_quota_bytes, 52428800),
      'ai_requests_total', v_ai_reqs,
      'ai_credits_total', v_ai_credits,
      'ai_credits_30d', v_ai_credits_30d,
      'ai_multimodal_total', v_ai_multimodal,
      'tokens_total', v_tokens_total,
      'estimated_ai_cost_usd', ROUND((v_ai_credits * v_usd_per_credit)::numeric, 4),
      'activity_30d_by_feature', v_activity_30d
    ),
    'audit_logs', v_audit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_user_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_user_detail(uuid) TO authenticated;

-- 6.4 Usage Analytics (Features, Platforms, Retention Cohorts, AI Consumers, Funnel)
CREATE OR REPLACE FUNCTION public.admin_get_analytics(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_days            integer := LEAST(GREATEST(COALESCE(p_days, 30), 7), 180);
  v_total_users     bigint;
  v_inactive_30d    bigint;
  v_feature_adopt   jsonb;
  v_baseline_adopt  jsonb;
  v_platforms       jsonb;
  v_cohorts         jsonb;
  v_top_ai          jsonb;
  v_funnel          jsonb;
  v_cost_cfg        jsonb;
  v_usd_per_credit  numeric;
BEGIN
  PERFORM public.assert_permission('analytics.read');

  SELECT COUNT(*) INTO v_total_users FROM auth.users;
  SELECT COUNT(*) INTO v_inactive_30d
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) < now() - interval '30 days';

  SELECT value INTO v_cost_cfg FROM public.admin_settings WHERE key = 'ai_cost_config';
  v_usd_per_credit := COALESCE((v_cost_cfg->>'usd_per_credit')::numeric, 0.0005);

  -- Telemetry feature adoption in window
  SELECT COALESCE(jsonb_agg(row_to_json(f) ORDER BY f.events DESC), '[]'::jsonb)
  INTO v_feature_adopt
  FROM (
    SELECT
      feature,
      COUNT(DISTINCT user_id) AS unique_users,
      SUM(events_count) AS events,
      SUM(tokens_used) AS tokens
    FROM public.usage_daily
    WHERE day >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)
    GROUP BY feature
  ) f;

  -- Baseline entity-based adoption (real historical usage across existing tables)
  SELECT jsonb_build_array(
    jsonb_build_object('feature', 'notes',         'users', (SELECT COUNT(DISTINCT user_id) FROM public.notes WHERE COALESCE(deleted, 0) = 0)),
    jsonb_build_object('feature', 'reminders',     'users', (SELECT COUNT(DISTINCT user_id) FROM public.reminders WHERE COALESCE(deleted, 0) = 0)),
    jsonb_build_object('feature', 'events',        'users', (SELECT COUNT(DISTINCT user_id) FROM public.events WHERE COALESCE(deleted, 0) = 0)),
    jsonb_build_object('feature', 'ai_assistant',  'users', (SELECT COUNT(DISTINCT user_id) FROM public.ai_usage)),
    jsonb_build_object('feature', 'attachments',   'users', (SELECT COUNT(DISTINCT storage_owner_id) FROM public.attachments WHERE deleted_at IS NULL)),
    jsonb_build_object('feature', 'collaboration', 'users', (SELECT COUNT(DISTINCT owner_id) FROM public.collaborations))
  ) INTO v_baseline_adopt;

  -- Platform breakdown
  SELECT COALESCE(jsonb_agg(row_to_json(pl)), '[]'::jsonb)
  INTO v_platforms
  FROM (
    SELECT
      COALESCE(app_platform, 'desconocido') AS platform,
      COUNT(*) AS users
    FROM public.profiles
    GROUP BY 1
    ORDER BY 2 DESC
  ) pl;

  -- Weekly cohorts (last 8 weeks)
  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.cohort_week DESC), '[]'::jsonb)
  INTO v_cohorts
  FROM (
    SELECT
      date_trunc('week', u.created_at)::date AS cohort_week,
      COUNT(*) AS size,
      COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= u.created_at + interval '7 days') AS retained_w1,
      COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= u.created_at + interval '14 days') AS retained_w2,
      COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - interval '7 days') AS active_last_7d
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE u.created_at >= date_trunc('week', now()) - interval '7 weeks'
    GROUP BY 1
  ) c;

  -- Top AI consumers (metadata only)
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_top_ai
  FROM (
    SELECT
      a.user_id,
      u.email,
      public.get_effective_user_tier(a.user_id) AS tier,
      SUM(a.requests_count) AS requests,
      SUM(a.credits_used) AS credits,
      SUM(a.multimodal_count) AS multimodal,
      ROUND((SUM(a.credits_used) * v_usd_per_credit)::numeric, 4) AS estimated_cost_usd
    FROM public.ai_usage a
    JOIN auth.users u ON u.id = a.user_id
    WHERE a.usage_date >= (now() AT TIME ZONE 'UTC')::date - (v_days - 1)
    GROUP BY a.user_id, u.email
    ORDER BY credits DESC
    LIMIT 10
  ) t;

  -- Upgrade funnel from analytics_events
  SELECT COALESCE(jsonb_agg(row_to_json(fn) ORDER BY fn.cnt DESC), '[]'::jsonb)
  INTO v_funnel
  FROM (
    SELECT
      event_name,
      COALESCE(feature, 'general') AS feature,
      COUNT(*) AS cnt,
      COUNT(DISTINCT user_id) AS users
    FROM public.analytics_events
    WHERE created_at >= now() - (v_days || ' days')::interval
    GROUP BY 1, 2
  ) fn;

  RETURN jsonb_build_object(
    'total_users', v_total_users,
    'inactive_30d', v_inactive_30d,
    'feature_adoption', v_feature_adopt,
    'baseline_adoption', v_baseline_adopt,
    'platforms', v_platforms,
    'cohorts', v_cohorts,
    'top_ai_consumers', v_top_ai,
    'upgrade_funnel', v_funnel
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_analytics(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_analytics(integer) TO authenticated;

-- 6.5 Geography Distribution
CREATE OR REPLACE FUNCTION public.admin_get_geography()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_countries jsonb;
  v_regions   jsonb;
BEGIN
  PERFORM public.assert_permission('analytics.read');

  SELECT COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.total_users DESC), '[]'::jsonb)
  INTO v_countries
  FROM (
    SELECT
      COALESCE(p.country, 'UN') AS country,
      COUNT(*) AS total_users,
      COUNT(*) FILTER (WHERE COALESCE(p.last_seen_at, u.last_sign_in_at, u.created_at) >= now() - interval '30 days') AS active_30d,
      COUNT(*) FILTER (WHERE public.get_effective_user_tier(u.id) = 'pro') AS pro_users
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    GROUP BY 1
  ) c;

  SELECT COALESCE(jsonb_agg(row_to_json(r) ORDER BY r.total_users DESC), '[]'::jsonb)
  INTO v_regions
  FROM (
    SELECT
      p.country,
      p.region,
      COUNT(*) AS total_users
    FROM public.profiles p
    WHERE p.country IS NOT NULL AND p.region IS NOT NULL
    GROUP BY 1, 2
    LIMIT 30
  ) r;

  RETURN jsonb_build_object(
    'countries', v_countries,
    'regions', v_regions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_geography() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_geography() TO authenticated;

-- 6.6 Infrastructure, Storage, Costs & Alerts
CREATE OR REPLACE FUNCTION public.admin_get_infrastructure()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_cost_cfg        jsonb;
  v_thresh_cfg      jsonb;
  v_storage_used    bigint;
  v_storage_res     bigint;
  v_queue_pending   bigint;
  v_queue_bytes     bigint;
  v_by_provider     jsonb;
  v_by_mime         jsonb;
  v_top_storage     jsonb;
  v_ai_credits_30d  bigint;
  v_tokens_30d      bigint;
  v_failed_webhooks bigint;
  v_alerts          jsonb := '[]'::jsonb;
  v_ai_cost_30d     numeric;
  v_storage_cost    numeric;
BEGIN
  PERFORM public.assert_permission('infra.read');

  SELECT value INTO v_cost_cfg   FROM public.admin_settings WHERE key = 'ai_cost_config';
  SELECT value INTO v_thresh_cfg FROM public.admin_settings WHERE key = 'alert_thresholds';

  SELECT COALESCE(SUM(used_bytes), 0), COALESCE(SUM(reserved_bytes), 0)
  INTO v_storage_used, v_storage_res
  FROM public.storage_usage;

  SELECT COUNT(*), COALESCE(SUM(size_bytes), 0)
  INTO v_queue_pending, v_queue_bytes
  FROM public.storage_deletion_queue
  WHERE status = 'pending';

  SELECT COALESCE(jsonb_agg(row_to_json(pr)), '[]'::jsonb)
  INTO v_by_provider
  FROM (
    SELECT provider, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes
    FROM public.attachments
    WHERE deleted_at IS NULL
    GROUP BY provider
  ) pr;

  SELECT COALESCE(jsonb_agg(row_to_json(mt)), '[]'::jsonb)
  INTO v_by_mime
  FROM (
    SELECT
      CASE
        WHEN mime_type LIKE 'image/%' THEN 'image'
        WHEN mime_type = 'application/pdf' THEN 'pdf'
        WHEN mime_type LIKE 'audio/%' THEN 'audio'
        WHEN mime_type LIKE 'video/%' THEN 'video'
        ELSE 'other'
      END AS category,
      COUNT(*) AS count,
      COALESCE(SUM(size_bytes), 0) AS bytes
    FROM public.attachments
    WHERE deleted_at IS NULL
    GROUP BY 1
    ORDER BY 3 DESC
  ) mt;

  SELECT COALESCE(jsonb_agg(row_to_json(ts)), '[]'::jsonb)
  INTO v_top_storage
  FROM (
    SELECT
      su.storage_owner_id AS user_id,
      u.email,
      public.get_effective_user_tier(su.storage_owner_id) AS tier,
      su.used_bytes,
      COALESCE(pl.storage_quota_bytes, 52428800) AS quota_bytes
    FROM public.storage_usage su
    JOIN auth.users u ON u.id = su.storage_owner_id
    LEFT JOIN public.plan_limits pl ON pl.tier = public.get_effective_user_tier(su.storage_owner_id)
    WHERE su.used_bytes > 0
    ORDER BY su.used_bytes DESC
    LIMIT 10
  ) ts;

  SELECT COALESCE(SUM(credits_used), 0) INTO v_ai_credits_30d
  FROM public.ai_usage WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 29;

  SELECT COALESCE(SUM(tokens_used), 0) INTO v_tokens_30d
  FROM public.usage_daily WHERE day >= (now() AT TIME ZONE 'UTC')::date - 29;

  SELECT COUNT(*) INTO v_failed_webhooks
  FROM public.polar_webhook_events
  WHERE processing_status = 'failed' AND received_at >= now() - interval '7 days';

  v_ai_cost_30d  := ROUND((v_ai_credits_30d * COALESCE((v_cost_cfg->>'usd_per_credit')::numeric, 0.0005))::numeric, 2);
  v_storage_cost := ROUND(((v_storage_used::numeric / 1073741824.0) * COALESCE((v_cost_cfg->>'storage_gb_month_usd')::numeric, 0.021))::numeric, 2);

  IF v_failed_webhooks > 0 THEN
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'severity', 'warning',
      'code', 'POLAR_WEBHOOK_FAILED',
      'message', v_failed_webhooks || ' webhook(s) de Polar fallidos en los últimos 7 días.'
    ));
  END IF;

  IF v_queue_pending > 50 THEN
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'severity', 'info',
      'code', 'STORAGE_QUEUE_BACKLOG',
      'message', v_queue_pending || ' archivos pendientes en cola de borrado.'
    ));
  END IF;

  IF (v_ai_cost_30d + v_storage_cost) >= COALESCE((v_thresh_cfg->>'monthly_cost_usd_warn')::numeric, 50) THEN
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'severity', 'warning',
      'code', 'MONTHLY_COST_THRESHOLD',
      'message', 'Coste estimado mensual supera el umbral configurado.'
    ));
  END IF;

  RETURN jsonb_build_object(
    'storage', jsonb_build_object(
      'used_bytes', v_storage_used,
      'reserved_bytes', v_storage_res,
      'deletion_queue_pending', v_queue_pending,
      'deletion_queue_bytes', v_queue_bytes,
      'by_provider', v_by_provider,
      'by_category', v_by_mime,
      'top_users', v_top_storage
    ),
    'costs', jsonb_build_object(
      'ai_credits_30d', v_ai_credits_30d,
      'tokens_30d', v_tokens_30d,
      'estimated_ai_cost_30d_usd', v_ai_cost_30d,
      'estimated_storage_cost_month_usd', v_storage_cost,
      'estimated_total_month_usd', v_ai_cost_30d + v_storage_cost,
      'config', v_cost_cfg,
      'thresholds', v_thresh_cfg
    ),
    'alerts', v_alerts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_infrastructure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_infrastructure() TO authenticated;

-- 6.7 Audit Logs & Staff Management RPCs
CREATE OR REPLACE FUNCTION public.admin_list_audit_logs(
  p_action text DEFAULT NULL,
  p_limit  integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_total  bigint;
  v_items  jsonb;
BEGIN
  PERFORM public.assert_permission('audit.read');

  SELECT COUNT(*) INTO v_total
  FROM public.admin_audit_logs
  WHERE p_action IS NULL OR p_action = 'all' OR action = p_action;

  SELECT COALESCE(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT id, actor_id, actor_email, actor_role, action, target_user_id, target_email, details, created_at
    FROM public.admin_audit_logs
    WHERE p_action IS NULL OR p_action = 'all' OR action = p_action
    ORDER BY created_at DESC
    LIMIT v_limit OFFSET v_offset
  ) a;

  RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_audit_logs(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_audit_logs(text, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_staff()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_staff jsonb;
  v_roles jsonb;
BEGIN
  IF NOT (public.has_permission('staff.manage') OR public.has_permission('audit.read')) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', sm.user_id,
    'email', u.email,
    'display_name', COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
    'role', sm.role,
    'active', sm.active,
    'notes', sm.notes,
    'mfa_enrolled', EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = sm.user_id AND f.status = 'verified'),
    'created_at', sm.created_at,
    'updated_at', sm.updated_at
  ) ORDER BY sm.created_at ASC), '[]'::jsonb)
  INTO v_staff
  FROM public.staff_members sm
  JOIN auth.users u ON u.id = sm.user_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'role', rp.role,
    'permissions', rp.perms
  ) ORDER BY rp.role), '[]'::jsonb)
  INTO v_roles
  FROM (
    SELECT role, jsonb_agg(permission ORDER BY permission) AS perms
    FROM public.role_permissions
    GROUP BY role
  ) rp;

  RETURN jsonb_build_object('staff', v_staff, 'roles', v_roles);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_staff() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_upsert_staff_member(
  p_email  text,
  p_role   text,
  p_active boolean DEFAULT true,
  p_notes  text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_target_id  uuid;
  v_target_em  text;
  v_owner_cnt  integer;
BEGIN
  PERFORM public.assert_permission('staff.manage');

  SELECT id, email INTO v_target_id, v_target_em
  FROM auth.users
  WHERE LOWER(TRIM(email)) = LOWER(TRIM(COALESCE(p_email, '')))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe ninguna cuenta registrada con ese correo' USING ERRCODE = 'P0002';
  END IF;

  IF v_target_id = v_uid THEN
    RAISE EXCEPTION 'No puedes modificar tu propio rol o estado de staff' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role = p_role) THEN
    RAISE EXCEPTION 'Rol inválido: %', p_role USING ERRCODE = '22023';
  END IF;

  -- Prevent removing/demoting the last active owner
  IF EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = v_target_id AND role = 'owner' AND active = true)
     AND (p_role <> 'owner' OR p_active = false) THEN
    SELECT COUNT(*) INTO v_owner_cnt FROM public.staff_members WHERE role = 'owner' AND active = true;
    IF v_owner_cnt <= 1 THEN
      RAISE EXCEPTION 'No se puede desactivar o degradar al último owner activo' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.staff_members (user_id, role, active, notes, created_by, updated_at)
  VALUES (v_target_id, p_role, p_active, NULLIF(TRIM(p_notes), ''), v_uid, now())
  ON CONFLICT (user_id) DO UPDATE
    SET role       = EXCLUDED.role,
        active     = EXCLUDED.active,
        notes      = COALESCE(EXCLUDED.notes, public.staff_members.notes),
        updated_at = now();

  PERFORM public.admin_write_audit(
    'staff.upsert',
    v_target_id,
    v_target_em,
    jsonb_build_object('role', p_role, 'active', p_active)
  );

  RETURN jsonb_build_object('ok', true, 'user_id', v_target_id, 'role', p_role, 'active', p_active);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_staff_member(text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_staff_member(text, text, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_role_permissions(
  p_role        text,
  p_permissions text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := LOWER(TRIM(COALESCE(p_role, '')));
  v_perm text;
BEGIN
  PERFORM public.assert_permission('staff.manage');

  IF v_role = '' OR v_role !~ '^[a-z][a-z0-9_]{1,31}$' THEN
    RAISE EXCEPTION 'Nombre de rol inválido (usa minúsculas, números o _)' USING ERRCODE = '22023';
  END IF;

  IF v_role = 'owner' THEN
    RAISE EXCEPTION 'Los permisos del rol owner no pueden restringirse' USING ERRCODE = '42501';
  END IF;

  IF p_permissions IS NULL OR array_length(p_permissions, 1) IS NULL THEN
    RAISE EXCEPTION 'Un rol debe tener al menos un permiso' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.role_permissions WHERE role = v_role;

  FOREACH v_perm IN ARRAY p_permissions LOOP
    INSERT INTO public.role_permissions (role, permission)
    VALUES (v_role, v_perm)
    ON CONFLICT DO NOTHING;
  END LOOP;

  PERFORM public.admin_write_audit(
    'role.update_permissions',
    NULL,
    NULL,
    jsonb_build_object('role', v_role, 'permissions', to_jsonb(p_permissions))
  );

  RETURN jsonb_build_object('ok', true, 'role', v_role);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_role_permissions(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_role_permissions(text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_settings(
  p_key   text,
  p_value jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_permission('staff.manage');

  IF p_key NOT IN ('ai_cost_config', 'alert_thresholds') THEN
    RAISE EXCEPTION 'Clave de configuración inválida' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.admin_settings (key, value, updated_at, updated_by)
  VALUES (p_key, p_value, now(), auth.uid())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, updated_at = now(), updated_by = auth.uid();

  PERFORM public.admin_write_audit(
    'settings.update',
    NULL,
    NULL,
    jsonb_build_object('key', p_key, 'value', p_value)
  );

  RETURN jsonb_build_object('ok', true, 'key', p_key);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_settings(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_settings(text, jsonb) TO authenticated;
