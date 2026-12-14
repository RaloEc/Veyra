import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createPolar } from "npm:@polar-sh/sdk@1.6.0/2026-10";
import {
  CORS_HEADERS,
  getPolarEnvConfig,
  isAllowedReturnUrl,
  jsonResponse,
} from "../_shared/polar.ts";

interface PortalRequestBody {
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

    const config = getPolarEnvConfig((k) => Deno.env.get(k));
    if (!config.accessToken) {
      console.error("[polar-portal] POLAR_ACCESS_TOKEN not configured");
      return jsonResponse({ error: "Billing service unavailable" }, 503);
    }

    const body = (await req.json().catch(() => null)) as PortalRequestBody | null;
    const requestedReturnUrl = body?.return_url?.trim();
    const returnUrl = isAllowedReturnUrl(requestedReturnUrl, config.allowedReturnUrls)
      ? requestedReturnUrl!
      : config.defaultWebReturnUrl;

    // 2. Buscar polar_customer_id asociado al usuario autenticado
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const { data: subRow, error: subErr } = await adminClient
      .from("subscriptions")
      .select("polar_customer_id, provider")
      .eq("user_id", userId)
      .maybeSingle();

    if (subErr) {
      console.error("[polar-portal] DB error:", subErr.message);
      return jsonResponse({ error: "Failed to lookup customer" }, 500);
    }

    if (!subRow || (subRow.provider !== "polar" && !subRow.polar_customer_id)) {
      return jsonResponse(
        { error: "No Polar billing account found for this user", code: "NO_BILLING_ACCOUNT" },
        404,
      );
    }

    // 3. Crear sesión de Customer Portal en Polar
    const polar = createPolar({
      accessToken: config.accessToken,
      environment: config.environment,
    });

    const session = await polar.customerSessions.create(
      subRow.polar_customer_id
        ? { customer_id: subRow.polar_customer_id, return_url: returnUrl }
        : { external_customer_id: userId, return_url: returnUrl },
    );

    return jsonResponse({
      portal_url: session.customer_portal_url,
      environment: config.environment,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    console.error("[polar-portal] Error:", message);
    return jsonResponse({ error: "Failed to create customer portal session" }, 502);
  }
});
