export type PolarEnvironment = "sandbox" | "production";
export type VeyraPlanInterval = "monthly" | "yearly";

export type VeyraSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "expired"
  | "revoked"
  | "incomplete"
  | "incomplete_expired"
  | "unpaid";

export interface PolarEnvConfig {
  environment: PolarEnvironment;
  accessToken: string;
  webhookSecret: string;
  monthlyProductId: string;
  yearlyProductId: string;
  allowedReturnUrls: string[];
  defaultWebReturnUrl: string;
}

export const DEFAULT_ALLOWED_RETURN_PREFIXES = [
  "veyra://billing/return",
  "kuraly://billing/return",
  "https://veyra-lake.vercel.app/",
  "https://veyra.app/",
  "http://localhost:",
  "http://127.0.0.1:",
];

export const PAST_DUE_GRACE_DAYS = 3;

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export function getPolarEnvConfig(envGet: (key: string) => string | undefined): PolarEnvConfig {
  const rawEnv = (envGet("POLAR_ENVIRONMENT") ?? "sandbox").trim().toLowerCase();
  const environment: PolarEnvironment = rawEnv === "production" ? "production" : "sandbox";
  const allowedRaw = (envGet("POLAR_ALLOWED_RETURN_URLS") ?? "").trim();
  const allowedReturnUrls = allowedRaw
    ? allowedRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ALLOWED_RETURN_PREFIXES;

  return {
    environment,
    accessToken: (envGet("POLAR_ACCESS_TOKEN") ?? "").trim(),
    webhookSecret: (envGet("POLAR_WEBHOOK_SECRET") ?? "").trim(),
    monthlyProductId: (envGet("POLAR_PRODUCT_ID_PRO_MONTHLY") ?? "").trim(),
    yearlyProductId: (envGet("POLAR_PRODUCT_ID_PRO_YEARLY") ?? "").trim(),
    allowedReturnUrls,
    defaultWebReturnUrl: (
      envGet("POLAR_DEFAULT_RETURN_URL") ?? "https://veyra-lake.vercel.app/billing/return"
    ).trim(),
  };
}

export function resolveProductIdForPlan(
  plan: unknown,
  config: PolarEnvConfig,
): string | null {
  if (plan === "monthly") return config.monthlyProductId || null;
  if (plan === "yearly") return config.yearlyProductId || null;
  return null;
}

export function isAllowedReturnUrl(
  candidateUrl: string | undefined | null,
  allowedPrefixes: string[],
): boolean {
  if (!candidateUrl || typeof candidateUrl !== "string") return false;
  const trimmed = candidateUrl.trim();
  if (!trimmed) return false;
  return allowedPrefixes.some((prefix) => trimmed.startsWith(prefix));
}

export function isValidUuid(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value.trim(),
  );
}

export interface PolarSubscriptionLike {
  id: string;
  status: string;
  productId?: string | null;
  product_id?: string | null;
  customerId?: string | null;
  customer_id?: string | null;
  currentPeriodStart?: string | Date | null;
  current_period_start?: string | Date | null;
  currentPeriodEnd?: string | Date | null;
  current_period_end?: string | Date | null;
  endedAt?: string | Date | null;
  ended_at?: string | Date | null;
  trialEnd?: string | Date | null;
  trial_end?: string | Date | null;
  cancelAtPeriodEnd?: boolean | null;
  cancel_at_period_end?: boolean | null;
  customer?: {
    id?: string | null;
    externalId?: string | null;
    external_id?: string | null;
  } | null;
  metadata?: Record<string, unknown> | null;
}

export interface MappedSubscriptionUpsert {
  tier: "free" | "pro";
  status: VeyraSubscriptionStatus;
  provider: "polar";
  provider_subscription_id: string;
  polar_customer_id: string | null;
  polar_product_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_ends_at: string | null;
  grace_period_ends_at: string | null;
  cancel_at_period_end: boolean;
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalizePolarStatus(rawStatus: string): VeyraSubscriptionStatus {
  const s = (rawStatus ?? "").trim().toLowerCase();
  switch (s) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "canceled":
      return "canceled";
    case "revoked":
      return "revoked";
    case "incomplete":
      return "incomplete";
    case "incomplete_expired":
      return "incomplete_expired";
    case "unpaid":
      return "unpaid";
    default:
      return "expired";
  }
}

export function extractExternalUserId(sub: PolarSubscriptionLike): string | null {
  const fromCustomer = sub.customer?.externalId ?? sub.customer?.external_id;
  if (isValidUuid(fromCustomer)) return fromCustomer.trim();
  const fromMeta = sub.metadata?.supabase_user_id;
  if (isValidUuid(fromMeta)) return String(fromMeta).trim();
  return null;
}

export function shouldApplySubscriptionEvent(
  existingLastEventAt: string | null | undefined,
  incomingEventTimestamp: string | null | undefined,
): boolean {
  if (!existingLastEventAt || !incomingEventTimestamp) return true;
  const existingMs = Date.parse(existingLastEventAt);
  const incomingMs = Date.parse(incomingEventTimestamp);
  if (Number.isNaN(existingMs) || Number.isNaN(incomingMs)) return true;
  return incomingMs >= existingMs;
}

export function mapPolarSubscriptionToVeyra(
  sub: PolarSubscriptionLike,
  options: {
    now?: Date;
    existingGracePeriodEndsAt?: string | null;
    allowedProductIds?: string[];
    eventType?: string;
  } = {},
): MappedSubscriptionUpsert {
  const now = options.now ?? new Date();
  let status = normalizePolarStatus(sub.status);
  const productId = (sub.productId ?? sub.product_id ?? null) || null;
  const customerId = (sub.customerId ?? sub.customer_id ?? sub.customer?.id ?? null) || null;
  const currentPeriodStart = toIsoOrNull(sub.currentPeriodStart ?? sub.current_period_start);
  const currentPeriodEnd = toIsoOrNull(sub.currentPeriodEnd ?? sub.current_period_end);
  const endedAt = toIsoOrNull(sub.endedAt ?? sub.ended_at);
  const trialEndsAt = toIsoOrNull(sub.trialEnd ?? sub.trial_end);
  let cancelAtPeriodEnd = Boolean(sub.cancelAtPeriodEnd ?? sub.cancel_at_period_end ?? false);

  // En Polar, una suscripción revocada llega con data.status = "canceled" pero con ended_at <= now
  // y/o bajo el evento "subscription.revoked".
  const isEnded = endedAt !== null && Date.parse(endedAt) <= now.getTime();
  if (options.eventType === "subscription.revoked" || isEnded) {
    status = "revoked";
    cancelAtPeriodEnd = false;
  }

  const isAuthorizedProProduct =
    !options.allowedProductIds ||
    options.allowedProductIds.length === 0 ||
    (productId !== null && options.allowedProductIds.includes(productId));

  let tier: "free" | "pro" = "free";
  let gracePeriodEndsAt: string | null = null;

  if (isAuthorizedProProduct) {
    if (status === "active") {
      tier = !currentPeriodEnd || Date.parse(currentPeriodEnd) > now.getTime() ? "pro" : "free";
    } else if (status === "trialing") {
      tier = !trialEndsAt || Date.parse(trialEndsAt) > now.getTime() ? "pro" : "free";
    } else if (status === "past_due") {
      // Conservar gracia existente si ya estaba en past_due; si es nueva, otorgar 3 días
      const existingMs = options.existingGracePeriodEndsAt
        ? Date.parse(options.existingGracePeriodEndsAt)
        : NaN;
      if (!Number.isNaN(existingMs)) {
        gracePeriodEndsAt = new Date(existingMs).toISOString();
      } else {
        gracePeriodEndsAt = new Date(
          now.getTime() + PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000,
        ).toISOString();
      }
      tier = Date.parse(gracePeriodEndsAt) > now.getTime() ? "pro" : "free";
    } else if (status === "canceled") {
      // Cancelación al final del periodo: mantiene acceso hasta current_period_end
      tier = currentPeriodEnd && Date.parse(currentPeriodEnd) > now.getTime() ? "pro" : "free";
    } else {
      // revoked, incomplete, incomplete_expired, unpaid, expired => acceso retirado
      tier = "free";
    }
  }

  return {
    tier,
    status,
    provider: "polar",
    provider_subscription_id: sub.id,
    polar_customer_id: customerId,
    polar_product_id: productId,
    current_period_start: currentPeriodStart,
    current_period_end: currentPeriodEnd,
    trial_ends_at: trialEndsAt,
    grace_period_ends_at: gracePeriodEndsAt,
    cancel_at_period_end: cancelAtPeriodEnd,
  };
}
