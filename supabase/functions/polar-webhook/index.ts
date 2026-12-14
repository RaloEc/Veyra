import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createPolar, webhooks } from "npm:@polar-sh/sdk@1.6.0/2026-10";
import {
  extractExternalUserId,
  getPolarEnvConfig,
  isValidUuid,
  jsonResponse,
  mapPolarSubscriptionToVeyra,
  shouldApplySubscriptionEvent,
  type PolarSubscriptionLike,
} from "../_shared/polar.ts";

const SUBSCRIPTION_EVENTS = new Set([
  "subscription.created",
  "subscription.updated",
  "subscription.active",
  "subscription.canceled",
  "subscription.uncanceled",
  "subscription.revoked",
]);

function parseWebhookTimestamp(headerVal: string | null): string | null {
  if (!headerVal) return null;
  const num = Number(headerVal);
  if (!Number.isNaN(num) && num > 0) {
    // Standard Webhooks webhook-timestamp is Unix seconds
    return new Date(num * 1000).toISOString();
  }
  const parsed = Date.parse(headerVal);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const config = getPolarEnvConfig((k) => Deno.env.get(k));
  if (!config.webhookSecret) {
    console.error("[polar-webhook] POLAR_WEBHOOK_SECRET not configured");
    return jsonResponse({ error: "Webhook secret not configured" }, 500);
  }

  // 1. Leer cuerpo raw y cabeceras Standard Webhooks antes de parsear JSON
  const rawBody = await req.text();
  const webhookId = req.headers.get("webhook-id") ?? "";
  const webhookTimestampHeader = req.headers.get("webhook-timestamp") ?? "";
  const webhookSignature = req.headers.get("webhook-signature") ?? "";

  const headers: Record<string, string> = {
    "webhook-id": webhookId,
    "webhook-timestamp": webhookTimestampHeader,
    "webhook-signature": webhookSignature,
  };

  let event: Awaited<ReturnType<typeof webhooks.validateEvent>>;
  try {
    event = await webhooks.validateEvent(rawBody, headers, config.webhookSecret);
  } catch (err) {
    if (err instanceof webhooks.PolarWebhookVerificationError) {
      console.warn("[polar-webhook] Invalid webhook signature");
      return jsonResponse({ error: "Invalid signature" }, 403);
    }
    if (err instanceof webhooks.PolarWebhookUnknownTypeError) {
      console.warn("[polar-webhook] Unknown event type:", err.message);
      return jsonResponse({ received: true, ignored: true }, 202);
    }
    console.error("[polar-webhook] Error validating webhook:", err);
    return jsonResponse({ error: "Bad webhook payload" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const eventTimestamp =
    parseWebhookTimestamp(webhookTimestampHeader) ?? new Date().toISOString();
  const effectiveWebhookId =
    webhookId || `${event.type}:${eventTimestamp}:${crypto.randomUUID()}`;

  // 2. Idempotencia: registrar evento antes de procesar
  const { error: insertErr } = await adminClient
    .from("polar_webhook_events")
    .insert({
      webhook_id: effectiveWebhookId,
      event_type: event.type,
      event_timestamp: eventTimestamp,
      payload: event as unknown as Record<string, unknown>,
      processing_status: "processing",
    });

  if (insertErr) {
    if (insertErr.code === "23505") {
      const { data: existing } = await adminClient
        .from("polar_webhook_events")
        .select("processing_status")
        .eq("webhook_id", effectiveWebhookId)
        .maybeSingle();

      if (existing && existing.processing_status !== "failed") {
        return jsonResponse({ received: true, duplicate: true }, 200);
      }
      await adminClient
        .from("polar_webhook_events")
        .update({ processing_status: "processing", error_message: null })
        .eq("webhook_id", effectiveWebhookId);
    } else {
      console.error("[polar-webhook] Failed to record event:", insertErr.message);
      return jsonResponse({ error: "Database error" }, 500);
    }
  }

  const markEvent = async (
    status: "processed" | "ignored" | "failed",
    extra: {
      user_id?: string | null;
      polar_subscription_id?: string | null;
      polar_customer_id?: string | null;
      error_message?: string | null;
    } = {},
  ) => {
    await adminClient
      .from("polar_webhook_events")
      .update({
        processing_status: status,
        processed_at: new Date().toISOString(),
        ...extra,
      })
      .eq("webhook_id", effectiveWebhookId);
  };

  try {
    const allowedProductIds = [config.monthlyProductId, config.yearlyProductId].filter(
      Boolean,
    );

    const syncSubscriptionObject = async (sub: PolarSubscriptionLike, eventType?: string) => {
      const customerId = sub.customerId ?? sub.customer_id ?? sub.customer?.id ?? null;

      // Resolver user_id: 1) external_customer_id / metadata, 2) lookup en subscriptions
      let userId = extractExternalUserId(sub);

      const { data: existingBySub } = await adminClient
        .from("subscriptions")
        .select("user_id, grace_period_ends_at, last_event_at")
        .eq("provider_subscription_id", sub.id)
        .maybeSingle();

      if (!userId && existingBySub?.user_id) {
        userId = existingBySub.user_id;
      }

      if (!userId && customerId) {
        const { data: existingByCust } = await adminClient
          .from("subscriptions")
          .select("user_id")
          .eq("polar_customer_id", customerId)
          .maybeSingle();
        if (existingByCust?.user_id) {
          userId = existingByCust.user_id;
        }
      }

      if (!isValidUuid(userId)) {
        await markEvent("ignored", {
          polar_subscription_id: sub.id,
          polar_customer_id: customerId,
          error_message: "Unable to resolve valid Supabase user_id",
        });
        return;
      }

      const { data: existingByUser } = await adminClient
        .from("subscriptions")
        .select("grace_period_ends_at, last_event_at")
        .eq("user_id", userId)
        .maybeSingle();

      const lastEventAt = existingByUser?.last_event_at ?? existingBySub?.last_event_at;
      if (!shouldApplySubscriptionEvent(lastEventAt, eventTimestamp)) {
        await markEvent("ignored", {
          user_id: userId,
          polar_subscription_id: sub.id,
          polar_customer_id: customerId,
          error_message: "Ignored out-of-order older webhook event",
        });
        return;
      }

      const mapped = mapPolarSubscriptionToVeyra(sub, {
        existingGracePeriodEndsAt:
          existingByUser?.grace_period_ends_at ?? existingBySub?.grace_period_ends_at,
        allowedProductIds,
        eventType,
      });

      const { error: upsertErr } = await adminClient.from("subscriptions").upsert(
        {
          user_id: userId,
          ...mapped,
          last_event_at: eventTimestamp,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

      if (upsertErr) {
        throw new Error(`Upsert subscription failed: ${upsertErr.message}`);
      }

      await markEvent("processed", {
        user_id: userId,
        polar_subscription_id: sub.id,
        polar_customer_id: customerId,
      });
    };

    if (SUBSCRIPTION_EVENTS.has(event.type)) {
      await syncSubscriptionObject(event.data as unknown as PolarSubscriptionLike, event.type);
      return jsonResponse({ received: true }, 200);
    }

    if (event.type === "order.refunded") {
      const order = event.data as unknown as {
        subscriptionId?: string | null;
        subscription_id?: string | null;
        customerId?: string | null;
        customer_id?: string | null;
      };
      const subId = order.subscriptionId ?? order.subscription_id ?? null;
      if (subId && config.accessToken) {
        // Consultar el estado oficial de la suscripción en Polar tras el reembolso
        const polar = createPolar({
          accessToken: config.accessToken,
          environment: config.environment,
        });
        const liveSub = await polar.subscriptions.get(subId);
        await syncSubscriptionObject(liveSub as unknown as PolarSubscriptionLike);
      } else {
        await markEvent("ignored", {
          polar_subscription_id: subId,
          polar_customer_id: order.customerId ?? order.customer_id ?? null,
          error_message: "Refund event without subscription_id or access token",
        });
      }
      return jsonResponse({ received: true }, 200);
    }

    if (event.type === "order.paid") {
      const order = event.data as unknown as {
        subscriptionId?: string | null;
        subscription_id?: string | null;
        customerId?: string | null;
        customer_id?: string | null;
      };
      await markEvent("processed", {
        polar_subscription_id: order.subscriptionId ?? order.subscription_id ?? null,
        polar_customer_id: order.customerId ?? order.customer_id ?? null,
      });
      return jsonResponse({ received: true }, 200);
    }

    await markEvent("ignored", {
      error_message: `Unhandled event type: ${event.type}`,
    });
    return jsonResponse({ received: true }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown processing error";
    console.error("[polar-webhook] Processing failed:", message);
    await markEvent("failed", { error_message: message });
    return jsonResponse({ error: "Webhook processing failed" }, 500);
  }
});
