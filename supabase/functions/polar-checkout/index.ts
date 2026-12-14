import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createPolar } from "npm:@polar-sh/sdk@1.6.0/2026-10";
import {
  CORS_HEADERS,
  getPolarEnvConfig,
  isAllowedReturnUrl,
  jsonResponse,
  resolveProductIdForPlan,
} from "../_shared/polar.ts";

interface CheckoutRequestBody {
  plan?: "monthly" | "yearly";
  success_url?: string;
  return_url?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    // 1. Verificar autenticación real desde el JWT
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    const userId = userData.user.id;
    const userEmail = userData.user.email ?? undefined;

    // 2. Validar plan solicitado contra la lista permitida del servidor
    const body = (await req.json().catch(() => null)) as CheckoutRequestBody | null;
    const config = getPolarEnvConfig((k) => Deno.env.get(k));

    if (!config.accessToken) {
      console.error("[polar-checkout] POLAR_ACCESS_TOKEN not configured");
      return jsonResponse({ error: "Billing service unavailable" }, 503);
    }

    const productId = resolveProductIdForPlan(body?.plan, config);
    if (!productId) {
      return jsonResponse({ error: "Invalid or unconfigured plan" }, 400);
    }

    // 3. Validar URLs de retorno contra allowlist para evitar open-redirect
    const requestedSuccessUrl = body?.success_url?.trim();
    const successUrl = isAllowedReturnUrl(requestedSuccessUrl, config.allowedReturnUrls)
      ? requestedSuccessUrl!
      : config.defaultWebReturnUrl;

    const requestedReturnUrl = body?.return_url?.trim();
    const returnUrl = isAllowedReturnUrl(requestedReturnUrl, config.allowedReturnUrls)
      ? requestedReturnUrl!
      : undefined;

    // 4. Evitar compras duplicadas si ya existe una suscripción vigente
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const { data: existingSub, error: subErr } = await adminClient
      .from("subscriptions")
      .select("tier, status, provider, current_period_end, trial_ends_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (subErr) {
      console.error("[polar-checkout] Error checking existing subscription:", subErr.message);
      return jsonResponse({ error: "Failed to verify subscription status" }, 500);
    }

    if (existingSub && existingSub.tier === "pro") {
      const nowMs = Date.now();
      const periodEndMs = existingSub.current_period_end
        ? Date.parse(existingSub.current_period_end)
        : Infinity;
      const trialEndMs = existingSub.trial_ends_at
        ? Date.parse(existingSub.trial_ends_at)
        : Infinity;

      const hasActiveAccess =
        (existingSub.status === "active" && periodEndMs > nowMs) ||
        (existingSub.status === "trialing" && trialEndMs > nowMs);

      if (hasActiveAccess) {
        return jsonResponse(
          {
            error: "User already has an active Pro subscription",
            code: "ALREADY_SUBSCRIBED",
            use_portal: true,
          },
          409,
        );
      }
    }

    // 5. Crear sesión de checkout en Polar asociando UUID de Supabase
    const polar = createPolar({
      accessToken: config.accessToken,
      environment: config.environment,
    });

    const checkout = await polar.checkouts.create({
      products: [productId],
      external_customer_id: userId,
      customer_email: userEmail,
      success_url: successUrl,
      ...(returnUrl ? { return_url: returnUrl } : {}),
      metadata: {
        supabase_user_id: userId,
        plan: body!.plan!,
      },
    });

    return jsonResponse({
      checkout_url: checkout.url,
      checkout_id: checkout.id,
      environment: config.environment,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    console.error("[polar-checkout] Error:", message);
    return jsonResponse({ error: "Failed to create checkout session" }, 502);
  }
});
