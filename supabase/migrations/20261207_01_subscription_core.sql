-- ============================================================================
-- Fase 1: Estructura Central de Suscripciones, Límites, Créditos IA y Analítica
-- Fecha: 2026-12-07
-- ============================================================================

-- 1. Fuente única de verdad de límites por plan
CREATE TABLE IF NOT EXISTS public.plan_limits (
  tier                        text PRIMARY KEY CHECK (tier IN ('free', 'pro')),
  ai_daily_credits            integer NOT NULL CHECK (ai_daily_credits > 0),
  ai_monthly_credits          integer NOT NULL CHECK (ai_monthly_credits > 0),
  ai_multimodal_monthly_limit integer CHECK (ai_multimodal_monthly_limit IS NULL OR ai_multimodal_monthly_limit >= 0),
  ai_full_doc_edit_enabled    boolean NOT NULL DEFAULT false,
  storage_quota_bytes         bigint NOT NULL CHECK (storage_quota_bytes > 0),
  storage_max_file_bytes      bigint NOT NULL CHECK (storage_max_file_bytes > 0),
  drive_max_files             integer CHECK (drive_max_files IS NULL OR drive_max_files >= 0),
  max_shared_resources        integer CHECK (max_shared_resources IS NULL OR max_shared_resources >= 0),
  collab_limits               jsonb NOT NULL,
  max_saved_templates         integer CHECK (max_saved_templates IS NULL OR max_saved_templates >= 0),
  allowed_accent_themes       text[] NOT NULL,
  pdf_clean_export            boolean NOT NULL DEFAULT false,
  table_formulas_enabled      boolean NOT NULL DEFAULT false,
  pomodoro_sync_enabled       boolean NOT NULL DEFAULT false,
  escalation_custom_enabled   boolean NOT NULL DEFAULT false,
  updated_at                  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.plan_limits (
  tier,
  ai_daily_credits,
  ai_monthly_credits,
  ai_multimodal_monthly_limit,
  ai_full_doc_edit_enabled,
  storage_quota_bytes,
  storage_max_file_bytes,
  drive_max_files,
  max_shared_resources,
  collab_limits,
  max_saved_templates,
  allowed_accent_themes,
  pdf_clean_export,
  table_formulas_enabled,
  pomodoro_sync_enabled,
  escalation_custom_enabled
) VALUES
(
  'free',
  30,
  300,
  3,
  false,
  52428800,  -- 50 MiB
  10485760,  -- 10 MiB por archivo
  10,        -- máx. 10 archivos de Google Drive
  5,         -- máx. 5 recursos compartidos activos (todos los tipos)
  '{"reminder": 5, "event": 10, "note": 5, "folder": 5}'::jsonb,
  3,
  ARRAY['teal'],
  false,
  false,
  false,
  false
),
(
  'pro',
  400,
  6000,
  NULL,      -- ilimitado (sujeto a créditos diarios/mensuales)
  true,
  314572800, -- 300 MiB
  52428800,  -- 50 MiB por archivo
  NULL,      -- ilimitado
  NULL,      -- ilimitado
  '{"reminder": 30, "event": 50, "note": 50, "folder": 50}'::jsonb,
  NULL,      -- ilimitado
  ARRAY['teal', 'blue', 'purple', 'red', 'green', 'amber', 'pink'],
  true,
  true,
  true,
  true
)
ON CONFLICT (tier) DO UPDATE SET
  ai_daily_credits            = EXCLUDED.ai_daily_credits,
  ai_monthly_credits          = EXCLUDED.ai_monthly_credits,
  ai_multimodal_monthly_limit = EXCLUDED.ai_multimodal_monthly_limit,
  ai_full_doc_edit_enabled    = EXCLUDED.ai_full_doc_edit_enabled,
  storage_quota_bytes         = EXCLUDED.storage_quota_bytes,
  storage_max_file_bytes      = EXCLUDED.storage_max_file_bytes,
  drive_max_files             = EXCLUDED.drive_max_files,
  max_shared_resources        = EXCLUDED.max_shared_resources,
  collab_limits               = EXCLUDED.collab_limits,
  max_saved_templates         = EXCLUDED.max_saved_templates,
  allowed_accent_themes       = EXCLUDED.allowed_accent_themes,
  pdf_clean_export            = EXCLUDED.pdf_clean_export,
  table_formulas_enabled      = EXCLUDED.table_formulas_enabled,
  pomodoro_sync_enabled       = EXCLUDED.pomodoro_sync_enabled,
  escalation_custom_enabled   = EXCLUDED.escalation_custom_enabled,
  updated_at                  = now();

ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plan_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.plan_limits TO authenticated;

DROP POLICY IF EXISTS "plan_limits_select_authenticated" ON public.plan_limits;
CREATE POLICY "plan_limits_select_authenticated"
  ON public.plan_limits FOR SELECT TO authenticated
  USING (true);

-- 2. Tabla de suscripciones de usuario
CREATE TABLE IF NOT EXISTS public.subscriptions (
  user_id                  uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tier                     text NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'pro')),
  status                   text NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'expired')),
  provider                 text CHECK (provider IS NULL OR provider IN ('polar', 'paddle', 'manual', 'trial')),
  provider_subscription_id text UNIQUE,
  current_period_end       timestamptz,
  trial_ends_at            timestamptz,
  grace_period_ends_at     timestamptz,
  cancel_at_period_end     boolean NOT NULL DEFAULT false,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscriptions TO authenticated;

DROP POLICY IF EXISTS "subscriptions_select_own" ON public.subscriptions;
CREATE POLICY "subscriptions_select_own"
  ON public.subscriptions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Helper: resuelve tier efectivo ('free' | 'pro') combinando subscriptions + fallback profiles.is_premium
CREATE OR REPLACE FUNCTION public.get_effective_user_tier(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub        public.subscriptions%ROWTYPE;
  v_is_premium boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'free';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions s
  WHERE s.user_id = p_user_id;

  IF FOUND THEN
    IF v_sub.tier = 'pro' THEN
      IF v_sub.status = 'active'
         AND (v_sub.current_period_end IS NULL OR v_sub.current_period_end > now()) THEN
        RETURN 'pro';
      ELSIF v_sub.status = 'trialing'
         AND (v_sub.trial_ends_at IS NULL OR v_sub.trial_ends_at > now()) THEN
        RETURN 'pro';
      ELSIF v_sub.status = 'past_due'
         AND (v_sub.grace_period_ends_at IS NULL OR v_sub.grace_period_ends_at > now()) THEN
        RETURN 'pro';
      ELSIF v_sub.status = 'canceled'
         AND (v_sub.current_period_end IS NOT NULL AND v_sub.current_period_end > now()) THEN
        RETURN 'pro';
      END IF;
    END IF;
    RETURN 'free';
  END IF;

  -- Fallback para pruebas manuales en profiles.is_premium o usuarios sin fila en subscriptions
  SELECT COALESCE(p.is_premium, false) INTO v_is_premium
  FROM public.profiles p
  WHERE p.id = p_user_id;

  RETURN CASE WHEN v_is_premium THEN 'pro' ELSE 'free' END;
END;
$$;

REVOKE ALL ON FUNCTION public.get_effective_user_tier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_effective_user_tier(uuid) TO authenticated, service_role;

-- Trigger para mantener profiles.is_premium sincronizado con subscriptions
CREATE OR REPLACE FUNCTION public.fn_sync_profile_is_premium()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_is_pro  boolean;
BEGIN
  v_user_id := COALESCE(NEW.user_id, OLD.user_id);
  IF v_user_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_is_pro := false;
  ELSE
    v_is_pro := (public.get_effective_user_tier(v_user_id) = 'pro');
  END IF;

  UPDATE public.profiles
  SET is_premium = v_is_pro,
      updated_at = now()
  WHERE id = v_user_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sync_profile_is_premium() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_profile_is_premium ON public.subscriptions;
CREATE TRIGGER trg_sync_profile_is_premium
  AFTER INSERT OR UPDATE OR DELETE ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_profile_is_premium();

-- RPC de expiración automática de suscripciones vencidas (para cron o mantenimiento)
CREATE OR REPLACE FUNCTION public.rpc_expire_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  UPDATE public.subscriptions
  SET status = 'expired',
      tier = 'free',
      updated_at = now()
  WHERE tier = 'pro'
    AND (
      (status = 'trialing' AND trial_ends_at IS NOT NULL AND trial_ends_at <= now())
      OR (status = 'canceled' AND current_period_end IS NOT NULL AND current_period_end <= now())
      OR (status = 'past_due' AND grace_period_ends_at IS NOT NULL AND grace_period_ends_at <= now())
      OR (status = 'active' AND current_period_end IS NOT NULL AND current_period_end <= now())
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_expire_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_expire_subscriptions() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'veyra_expire_subscriptions_hourly',
      '0 * * * *',
      $cron$SELECT public.rpc_expire_subscriptions();$cron$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 3. Tabla de uso diario de IA y RPC atómica de consumo por créditos
CREATE TABLE IF NOT EXISTS public.ai_usage (
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date       date NOT NULL,
  credits_used     integer NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  multimodal_count integer NOT NULL DEFAULT 0 CHECK (multimodal_count >= 0),
  requests_count   integer NOT NULL DEFAULT 0 CHECK (requests_count >= 0),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_date
  ON public.ai_usage (user_id, usage_date DESC);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_usage TO authenticated;

DROP POLICY IF EXISTS "ai_usage_select_own" ON public.ai_usage;
CREATE POLICY "ai_usage_select_own"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.resolve_safe_timezone(p_timezone text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz text;
BEGIN
  v_tz := NULLIF(btrim(COALESCE(p_timezone, '')), '');
  IF v_tz IS NULL THEN
    RETURN 'UTC';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
    RETURN v_tz;
  END IF;

  RETURN 'UTC';
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_safe_timezone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_safe_timezone(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_consume_ai_credits(
  p_user_id          uuid,
  p_cost             integer DEFAULT 1,
  p_is_multimodal    boolean DEFAULT false,
  p_is_full_doc_edit boolean DEFAULT false,
  p_timezone         text DEFAULT 'UTC'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tier               text;
  v_limits             public.plan_limits%ROWTYPE;
  v_tz                 text;
  v_today              date;
  v_month_start        date;
  v_cost               integer;
  v_daily_used         integer := 0;
  v_monthly_used       integer := 0;
  v_monthly_multimodal integer := 0;
  v_new_daily          integer;
  v_new_monthly        integer;
  v_new_multimodal     integer;
  v_warning_80pct      boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'UNAUTHORIZED');
  END IF;

  v_cost := GREATEST(1, COALESCE(p_cost, 1));

  -- Bloqueo transaccional por usuario para evitar race conditions en peticiones simultáneas
  PERFORM pg_advisory_xact_lock(hashtext('ai_credits:' || p_user_id::text));

  v_tier := public.get_effective_user_tier(p_user_id);
  SELECT * INTO v_limits FROM public.plan_limits WHERE tier = v_tier;
  IF NOT FOUND THEN
    SELECT * INTO v_limits FROM public.plan_limits WHERE tier = 'free';
  END IF;

  v_tz := public.resolve_safe_timezone(p_timezone);
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_month_start := date_trunc('month', v_today)::date;

  SELECT COALESCE(credits_used, 0)
    INTO v_daily_used
  FROM public.ai_usage
  WHERE user_id = p_user_id
    AND usage_date = v_today;
  v_daily_used := COALESCE(v_daily_used, 0);

  SELECT
    COALESCE(SUM(credits_used), 0)::integer,
    COALESCE(SUM(multimodal_count), 0)::integer
    INTO v_monthly_used, v_monthly_multimodal
  FROM public.ai_usage
  WHERE user_id = p_user_id
    AND usage_date >= v_month_start
    AND usage_date <= v_today;

  -- 1. Edición completa de documento (solo Pro)
  IF COALESCE(p_is_full_doc_edit, false) AND NOT v_limits.ai_full_doc_edit_enabled THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'PRO_REQUIRED',
      'reason', 'full_doc_edit',
      'tier', v_tier,
      'daily_used', v_daily_used,
      'daily_limit', v_limits.ai_daily_credits,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_limits.ai_monthly_credits,
      'multimodal_used', v_monthly_multimodal,
      'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
      'reset_date', (v_today + 1)::text
    );
  END IF;

  -- 2. Límite mensual de pruebas multimodales (Free = 3/mes; Pro = NULL ilimitado)
  IF COALESCE(p_is_multimodal, false)
     AND v_limits.ai_multimodal_monthly_limit IS NOT NULL
     AND v_monthly_multimodal >= v_limits.ai_multimodal_monthly_limit THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'AI_MULTIMODAL_LIMIT',
      'period', 'monthly',
      'tier', v_tier,
      'daily_used', v_daily_used,
      'daily_limit', v_limits.ai_daily_credits,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_limits.ai_monthly_credits,
      'multimodal_used', v_monthly_multimodal,
      'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
      'reset_date', (v_month_start + interval '1 month')::date::text
    );
  END IF;

  -- 3. Cuota diaria de créditos
  IF v_daily_used + v_cost > v_limits.ai_daily_credits THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'AI_QUOTA_EXCEEDED',
      'period', 'daily',
      'tier', v_tier,
      'cost', v_cost,
      'daily_used', v_daily_used,
      'daily_limit', v_limits.ai_daily_credits,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_limits.ai_monthly_credits,
      'multimodal_used', v_monthly_multimodal,
      'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
      'reset_date', (v_today + 1)::text
    );
  END IF;

  -- 4. Tope mensual de créditos
  IF v_monthly_used + v_cost > v_limits.ai_monthly_credits THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'AI_QUOTA_EXCEEDED',
      'period', 'monthly',
      'tier', v_tier,
      'cost', v_cost,
      'daily_used', v_daily_used,
      'daily_limit', v_limits.ai_daily_credits,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_limits.ai_monthly_credits,
      'multimodal_used', v_monthly_multimodal,
      'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
      'reset_date', (v_month_start + interval '1 month')::date::text
    );
  END IF;

  -- 5. Registrar consumo atómico
  INSERT INTO public.ai_usage (user_id, usage_date, credits_used, multimodal_count, requests_count, updated_at)
  VALUES (
    p_user_id,
    v_today,
    v_cost,
    CASE WHEN COALESCE(p_is_multimodal, false) THEN 1 ELSE 0 END,
    1,
    now()
  )
  ON CONFLICT (user_id, usage_date) DO UPDATE SET
    credits_used     = public.ai_usage.credits_used + EXCLUDED.credits_used,
    multimodal_count = public.ai_usage.multimodal_count + EXCLUDED.multimodal_count,
    requests_count   = public.ai_usage.requests_count + 1,
    updated_at       = now();

  v_new_daily := v_daily_used + v_cost;
  v_new_monthly := v_monthly_used + v_cost;
  v_new_multimodal := v_monthly_multimodal + CASE WHEN COALESCE(p_is_multimodal, false) THEN 1 ELSE 0 END;

  v_warning_80pct :=
    (v_new_daily::numeric / GREATEST(1, v_limits.ai_daily_credits)) >= 0.80
    OR (v_new_monthly::numeric / GREATEST(1, v_limits.ai_monthly_credits)) >= 0.80;

  RETURN jsonb_build_object(
    'allowed', true,
    'code', 'OK',
    'tier', v_tier,
    'cost', v_cost,
    'daily_used', v_new_daily,
    'daily_limit', v_limits.ai_daily_credits,
    'monthly_used', v_new_monthly,
    'monthly_limit', v_limits.ai_monthly_credits,
    'multimodal_used', v_new_multimodal,
    'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
    'warning_80pct', v_warning_80pct,
    'reset_date', (v_today + 1)::text
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_consume_ai_credits(uuid, integer, boolean, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_consume_ai_credits(uuid, integer, boolean, boolean, text) TO service_role;

-- 4. Analítica mínima de conversión
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_name text NOT NULL CHECK (event_name IN ('limit_hit', 'upgrade_prompt_shown', 'trial_started')),
  feature    text,
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_user_created
  ON public.analytics_events (user_id, created_at DESC);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
GRANT INSERT, SELECT ON TABLE public.analytics_events TO authenticated;

DROP POLICY IF EXISTS "analytics_events_insert_own" ON public.analytics_events;
CREATE POLICY "analytics_events_insert_own"
  ON public.analytics_events FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "analytics_events_select_own" ON public.analytics_events;
CREATE POLICY "analytics_events_select_own"
  ON public.analytics_events FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 5. Extender storage_plans con límite de archivos de Google Drive (10 en Free, ilimitado en Pro)
ALTER TABLE public.storage_plans
  ADD COLUMN IF NOT EXISTS drive_max_files integer CHECK (drive_max_files IS NULL OR drive_max_files >= 0);

UPDATE public.storage_plans
SET drive_attach_enabled = true,
    drive_max_files = 10,
    updated_at = now()
WHERE plan_code = 'free';

UPDATE public.storage_plans
SET drive_attach_enabled = true,
    drive_max_files = NULL,
    updated_at = now()
WHERE plan_code = 'premium';

-- 6. Límites de colaboración y soporte de share_mode ('collab' vs 'copy')
ALTER TABLE public.share_invitations
  ADD COLUMN IF NOT EXISTS share_mode text NOT NULL DEFAULT 'collab'
  CHECK (share_mode IN ('collab', 'copy'));

ALTER TABLE public.share_invitations
  ADD COLUMN IF NOT EXISTS max_uses integer;

ALTER TABLE public.share_invitations
  ADD COLUMN IF NOT EXISTS uses_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.count_active_shared_resources(p_owner_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::integer
  FROM (
    SELECT c.target_type, c.target_id
    FROM public.collaborations c
    WHERE c.owner_id = p_owner_id
    UNION
    SELECT si.target_type, si.target_id
    FROM public.share_invitations si
    WHERE si.owner_id = p_owner_id
      AND COALESCE(si.share_mode, 'collab') = 'collab'
      AND si.status = 'pending'
      AND (si.expires_at IS NULL OR si.expires_at > now())
      AND (si.max_uses IS NULL OR COALESCE(si.uses_count, 0) < si.max_uses)
  ) active_resources;
$$;

REVOKE ALL ON FUNCTION public.count_active_shared_resources(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_active_shared_resources(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_enforce_share_invitation_plan_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tier             text;
  v_limits           public.plan_limits%ROWTYPE;
  v_already_shared   boolean := false;
  v_active_resources integer := 0;
  v_collab_limit     integer := 5;
  v_current_collabs  integer := 0;
BEGIN
  -- Las invitaciones en modo copia/réplica no consumen cupo colaborativo
  IF COALESCE(NEW.share_mode, 'collab') = 'copy' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('collab_limits:' || NEW.owner_id::text));

  v_tier := public.get_effective_user_tier(NEW.owner_id);
  SELECT * INTO v_limits FROM public.plan_limits WHERE tier = v_tier;
  IF NOT FOUND THEN
    SELECT * INTO v_limits FROM public.plan_limits WHERE tier = 'free';
  END IF;

  v_collab_limit := COALESCE((v_limits.collab_limits ->> NEW.target_type)::integer, 5);

  SELECT count(*)::integer INTO v_current_collabs
  FROM public.collaborations c
  WHERE c.target_type = NEW.target_type
    AND c.target_id = NEW.target_id;

  IF v_current_collabs >= v_collab_limit THEN
    RAISE EXCEPTION 'COLLABORATOR_LIMIT_EXCEEDED' USING ERRCODE = 'P0001';
  END IF;

  IF v_limits.max_shared_resources IS NOT NULL THEN
    SELECT (
      EXISTS (
        SELECT 1 FROM public.collaborations c
        WHERE c.owner_id = NEW.owner_id
          AND c.target_type = NEW.target_type
          AND c.target_id = NEW.target_id
      )
      OR EXISTS (
        SELECT 1 FROM public.share_invitations si
        WHERE si.owner_id = NEW.owner_id
          AND si.target_type = NEW.target_type
          AND si.target_id = NEW.target_id
          AND COALESCE(si.share_mode, 'collab') = 'collab'
          AND si.status = 'pending'
          AND (si.expires_at IS NULL OR si.expires_at > now())
          AND (si.max_uses IS NULL OR COALESCE(si.uses_count, 0) < si.max_uses)
      )
    ) INTO v_already_shared;

    IF NOT v_already_shared THEN
      v_active_resources := public.count_active_shared_resources(NEW.owner_id);
      IF v_active_resources >= v_limits.max_shared_resources THEN
        RAISE EXCEPTION 'SHARED_RESOURCES_LIMIT_EXCEEDED' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_enforce_share_invitation_plan_limits() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_enforce_collaboration_plan_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tier             text;
  v_limits           public.plan_limits%ROWTYPE;
  v_already_shared   boolean := false;
  v_active_resources integer := 0;
  v_collab_limit     integer := 5;
  v_current_collabs  integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('collab_limits:' || NEW.owner_id::text));

  -- Evitar duplicado exacto si se re-inserta el mismo miembro
  IF EXISTS (
    SELECT 1 FROM public.collaborations c
    WHERE c.target_type = NEW.target_type
      AND c.target_id = NEW.target_id
      AND c.member_id = NEW.member_id
  ) THEN
    RETURN NEW;
  END IF;

  v_tier := public.get_effective_user_tier(NEW.owner_id);
  SELECT * INTO v_limits FROM public.plan_limits WHERE tier = v_tier;
  IF NOT FOUND THEN
    SELECT * INTO v_limits FROM public.plan_limits WHERE tier = 'free';
  END IF;

  v_collab_limit := COALESCE((v_limits.collab_limits ->> NEW.target_type)::integer, 5);

  SELECT count(*)::integer INTO v_current_collabs
  FROM public.collaborations c
  WHERE c.target_type = NEW.target_type
    AND c.target_id = NEW.target_id;

  IF v_current_collabs >= v_collab_limit THEN
    RAISE EXCEPTION 'COLLABORATOR_LIMIT_EXCEEDED' USING ERRCODE = 'P0001';
  END IF;

  IF v_limits.max_shared_resources IS NOT NULL THEN
    SELECT (
      EXISTS (
        SELECT 1 FROM public.collaborations c
        WHERE c.owner_id = NEW.owner_id
          AND c.target_type = NEW.target_type
          AND c.target_id = NEW.target_id
      )
      OR EXISTS (
        SELECT 1 FROM public.share_invitations si
        WHERE si.owner_id = NEW.owner_id
          AND si.target_type = NEW.target_type
          AND si.target_id = NEW.target_id
          AND COALESCE(si.share_mode, 'collab') = 'collab'
          AND si.status = 'pending'
          AND (si.expires_at IS NULL OR si.expires_at > now())
          AND (si.max_uses IS NULL OR COALESCE(si.uses_count, 0) < si.max_uses)
      )
    ) INTO v_already_shared;

    IF NOT v_already_shared THEN
      v_active_resources := public.count_active_shared_resources(NEW.owner_id);
      IF v_active_resources >= v_limits.max_shared_resources THEN
        RAISE EXCEPTION 'SHARED_RESOURCES_LIMIT_EXCEEDED' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_enforce_collaboration_plan_limits() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_share_invitation_limits ON public.share_invitations;
CREATE TRIGGER trg_enforce_share_invitation_limits
  BEFORE INSERT ON public.share_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_share_invitation_plan_limits();

DROP TRIGGER IF EXISTS trg_enforce_collaboration_limits ON public.collaborations;
CREATE TRIGGER trg_enforce_collaboration_limits
  BEFORE INSERT ON public.collaborations
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_collaboration_plan_limits();

-- 7. RPC unificada de entitlements y consumo para Frontend / Edge Functions
CREATE OR REPLACE FUNCTION public.get_entitlements(p_timezone text DEFAULT 'UTC')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id            uuid;
  v_tier               text;
  v_limits             public.plan_limits%ROWTYPE;
  v_sub                public.subscriptions%ROWTYPE;
  v_has_sub            boolean := false;
  v_tz                 text;
  v_today              date;
  v_month_start        date;
  v_daily_used         integer := 0;
  v_monthly_used       integer := 0;
  v_monthly_multimodal integer := 0;
  v_used_bytes         bigint := 0;
  v_reserved_bytes     bigint := 0;
  v_drive_files        integer := 0;
  v_shared_resources   integer := 0;
  v_saved_templates    integer := 0;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_tier := public.get_effective_user_tier(v_user_id);

  SELECT * INTO v_limits FROM public.plan_limits WHERE tier = v_tier;
  IF NOT FOUND THEN
    SELECT * INTO v_limits FROM public.plan_limits WHERE tier = 'free';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE user_id = v_user_id;
  v_has_sub := FOUND;

  v_tz := public.resolve_safe_timezone(p_timezone);
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_month_start := date_trunc('month', v_today)::date;

  SELECT COALESCE(credits_used, 0) INTO v_daily_used
  FROM public.ai_usage
  WHERE user_id = v_user_id AND usage_date = v_today;

  SELECT
    COALESCE(SUM(credits_used), 0)::integer,
    COALESCE(SUM(multimodal_count), 0)::integer
    INTO v_monthly_used, v_monthly_multimodal
  FROM public.ai_usage
  WHERE user_id = v_user_id
    AND usage_date >= v_month_start
    AND usage_date <= v_today;

  SELECT COALESCE(used_bytes, 0), COALESCE(reserved_bytes, 0)
    INTO v_used_bytes, v_reserved_bytes
  FROM public.storage_usage
  WHERE storage_owner_id = v_user_id;

  SELECT count(*)::integer INTO v_drive_files
  FROM public.attachments a
  WHERE a.storage_owner_id = v_user_id
    AND a.provider = 'google_drive'
    AND a.deleted_at IS NULL;

  v_shared_resources := public.count_active_shared_resources(v_user_id);

  SELECT count(*)::integer INTO v_saved_templates
  FROM public.note_templates nt
  WHERE nt.user_id = v_user_id
    AND COALESCE(nt.deleted, 0) = 0;

  RETURN jsonb_build_object(
    'tier', v_tier,
    'is_premium', (v_tier = 'pro'),
    'subscription', jsonb_build_object(
      'status', CASE WHEN v_has_sub THEN v_sub.status ELSE 'active' END,
      'provider', CASE WHEN v_has_sub THEN v_sub.provider ELSE NULL END,
      'current_period_end', CASE WHEN v_has_sub THEN v_sub.current_period_end ELSE NULL END,
      'trial_ends_at', CASE WHEN v_has_sub THEN v_sub.trial_ends_at ELSE NULL END,
      'grace_period_ends_at', CASE WHEN v_has_sub THEN v_sub.grace_period_ends_at ELSE NULL END,
      'cancel_at_period_end', CASE WHEN v_has_sub THEN v_sub.cancel_at_period_end ELSE false END
    ),
    'limits', jsonb_build_object(
      'tier', v_limits.tier,
      'ai_daily_credits', v_limits.ai_daily_credits,
      'ai_monthly_credits', v_limits.ai_monthly_credits,
      'ai_multimodal_monthly_limit', v_limits.ai_multimodal_monthly_limit,
      'ai_full_doc_edit_enabled', v_limits.ai_full_doc_edit_enabled,
      'storage_quota_bytes', v_limits.storage_quota_bytes,
      'storage_max_file_bytes', v_limits.storage_max_file_bytes,
      'drive_max_files', v_limits.drive_max_files,
      'max_shared_resources', v_limits.max_shared_resources,
      'collab_limits', v_limits.collab_limits,
      'max_saved_templates', v_limits.max_saved_templates,
      'allowed_accent_themes', v_limits.allowed_accent_themes,
      'pdf_clean_export', v_limits.pdf_clean_export,
      'table_formulas_enabled', v_limits.table_formulas_enabled,
      'pomodoro_sync_enabled', v_limits.pomodoro_sync_enabled,
      'escalation_custom_enabled', v_limits.escalation_custom_enabled
    ),
    'usage', jsonb_build_object(
      'ai', jsonb_build_object(
        'daily_used', COALESCE(v_daily_used, 0),
        'daily_limit', v_limits.ai_daily_credits,
        'monthly_used', COALESCE(v_monthly_used, 0),
        'monthly_limit', v_limits.ai_monthly_credits,
        'multimodal_used', COALESCE(v_monthly_multimodal, 0),
        'multimodal_limit', v_limits.ai_multimodal_monthly_limit,
        'reset_date', (v_today + 1)::text
      ),
      'storage', jsonb_build_object(
        'used_bytes', COALESCE(v_used_bytes, 0),
        'reserved_bytes', COALESCE(v_reserved_bytes, 0),
        'quota_bytes', v_limits.storage_quota_bytes,
        'max_file_bytes', v_limits.storage_max_file_bytes
      ),
      'drive', jsonb_build_object(
        'attached_files', COALESCE(v_drive_files, 0),
        'max_files', v_limits.drive_max_files
      ),
      'collaboration', jsonb_build_object(
        'active_shared_resources', COALESCE(v_shared_resources, 0),
        'max_shared_resources', v_limits.max_shared_resources,
        'collaborator_limits', v_limits.collab_limits
      ),
      'templates', jsonb_build_object(
        'saved_count', COALESCE(v_saved_templates, 0),
        'max_saved_templates', v_limits.max_saved_templates
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_entitlements(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_entitlements(text) TO authenticated;

-- 8. Realtime para subscriptions y profiles (cambio instantáneo en pestañas abiertas)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.subscriptions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
