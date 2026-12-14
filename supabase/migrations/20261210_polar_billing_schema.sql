-- ============================================================================
-- Fase 3: Esquema de facturación Polar.sh, idempotencia de webhooks y seguridad
-- Fecha: 2026-12-10
-- ============================================================================

-- 1. Extender public.subscriptions sin duplicar la tabla existente
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS polar_customer_id    text,
  ADD COLUMN IF NOT EXISTS polar_product_id     text,
  ADD COLUMN IF NOT EXISTS current_period_start timestamptz,
  ADD COLUMN IF NOT EXISTS last_event_at        timestamptz;

CREATE INDEX IF NOT EXISTS idx_subscriptions_polar_customer_id
  ON public.subscriptions (polar_customer_id)
  WHERE polar_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_polar_product_id
  ON public.subscriptions (polar_product_id)
  WHERE polar_product_id IS NOT NULL;

-- Ampliar CHECK de status para incluir todos los estados oficiales de Polar
ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_status_check;

ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN (
    'active',
    'trialing',
    'past_due',
    'canceled',
    'expired',
    'revoked',
    'incomplete',
    'incomplete_expired',
    'unpaid'
  ));

-- 2. Tabla de trazabilidad e idempotencia para webhooks de Polar
CREATE TABLE IF NOT EXISTS public.polar_webhook_events (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id            text NOT NULL UNIQUE,
  event_type            text NOT NULL,
  event_timestamp       timestamptz,
  polar_subscription_id text,
  polar_customer_id     text,
  user_id               uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  processing_status     text NOT NULL DEFAULT 'processing'
                        CHECK (processing_status IN ('processing', 'processed', 'ignored', 'failed')),
  error_message         text,
  payload               jsonb NOT NULL,
  received_at           timestamptz NOT NULL DEFAULT now(),
  processed_at          timestamptz
);

CREATE INDEX IF NOT EXISTS idx_polar_webhook_events_sub_id
  ON public.polar_webhook_events (polar_subscription_id)
  WHERE polar_subscription_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_polar_webhook_events_user_id
  ON public.polar_webhook_events (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_polar_webhook_events_status_received
  ON public.polar_webhook_events (processing_status, received_at DESC);

ALTER TABLE public.polar_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.polar_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.polar_webhook_events TO service_role;

-- 3. Seguridad: impedir que el cliente modifique profiles.is_premium directamente
CREATE OR REPLACE FUNCTION public.fn_protect_profile_is_premium()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_premium := false;
    ELSIF TG_OP = 'UPDATE' AND NEW.is_premium IS DISTINCT FROM OLD.is_premium THEN
      RAISE EXCEPTION 'Forbidden: cannot modify is_premium directly'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_is_premium ON public.profiles;
CREATE TRIGGER trg_protect_profile_is_premium
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_protect_profile_is_premium();

-- 4. Endurecer get_effective_user_tier para past_due y estados terminales de Polar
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
         AND (v_sub.grace_period_ends_at IS NOT NULL AND v_sub.grace_period_ends_at > now()) THEN
        RETURN 'pro';
      ELSIF v_sub.status = 'canceled'
         AND (v_sub.current_period_end IS NOT NULL AND v_sub.current_period_end > now()) THEN
        RETURN 'pro';
      END IF;
    END IF;
    -- revoked, expired, incomplete, incomplete_expired, unpaid => 'free'
    RETURN 'free';
  END IF;

  -- Fallback para cuentas sin fila en subscriptions (p.ej. owner)
  SELECT COALESCE(p.is_premium, false) INTO v_is_premium
  FROM public.profiles p
  WHERE p.id = p_user_id;

  RETURN CASE WHEN v_is_premium THEN 'pro' ELSE 'free' END;
END;
$$;

-- 5. Actualizar get_entitlements para exponer polar_product_id y current_period_start
--    sin alterar los campos existentes consumidos por Web y Android.
CREATE OR REPLACE FUNCTION public.get_entitlements(p_timezone text DEFAULT 'UTC'::text)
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
      'product_id', CASE WHEN v_has_sub THEN v_sub.polar_product_id ELSE NULL END,
      'current_period_start', CASE WHEN v_has_sub THEN v_sub.current_period_start ELSE NULL END,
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
