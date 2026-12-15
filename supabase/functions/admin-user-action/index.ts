import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

type ActionType = "suspend_user" | "reactivate_user" | "set_manual_plan" | "delete_user";

interface AdminActionPayload {
  action?: ActionType;
  target_user_id?: string;
  reason?: string;
  tier?: "free" | "pro";
  duration_days?: number | null;
  force?: boolean;
  confirm_email?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1. Verify caller identity & MFA aal2 via their own JWT
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    const actor = userData.user;

    const { data: identity, error: idErr } = await userClient.rpc("my_staff_identity");
    if (idErr || !identity?.is_staff) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
    if (!identity.mfa_verified) {
      return jsonResponse({ error: "MFA verification (aal2) required" }, 403);
    }

    const permissions = new Set<string>(
      Array.isArray(identity.permissions) ? identity.permissions : [],
    );

    const body = (await req.json().catch(() => null)) as AdminActionPayload | null;
    const action = body?.action;
    const targetUserId = body?.target_user_id?.trim();

    if (!action || !targetUserId) {
      return jsonResponse({ error: "Missing action or target_user_id" }, 400);
    }

    if (targetUserId === actor.id) {
      return jsonResponse({ error: "No puedes ejecutar esta acción sobre tu propia cuenta." }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    // Fetch target user & staff role
    const { data: targetUserRes, error: targetLookupErr } =
      await adminClient.auth.admin.getUserById(targetUserId);

    if (targetLookupErr || !targetUserRes?.user) {
      return jsonResponse({ error: "Usuario no encontrado" }, 404);
    }
    const targetUser = targetUserRes.user;

    const { data: targetStaff } = await adminClient
      .from("staff_members")
      .select("role, active")
      .eq("user_id", targetUserId)
      .maybeSingle();

    const targetIsOwner = targetStaff?.active && targetStaff?.role === "owner";
    const targetIsAdmin = targetStaff?.active && targetStaff?.role === "admin";

    const writeAudit = async (auditAction: string, details: Record<string, unknown>) => {
      await adminClient.from("admin_audit_logs").insert({
        actor_id: actor.id,
        actor_email: actor.email ?? null,
        actor_role: String(identity.role || "staff"),
        action: auditAction,
        target_user_id: targetUserId,
        target_email: targetUser.email ?? null,
        details,
      });
    };

    if (action === "suspend_user") {
      if (!permissions.has("users.suspend")) {
        return jsonResponse({ error: "Missing permission: users.suspend" }, 403);
      }
      if (targetIsOwner || (targetIsAdmin && identity.role !== "owner")) {
        return jsonResponse({ error: "No tienes jerarquía para suspender a este miembro de staff." }, 403);
      }
      const reason = body?.reason?.trim();
      if (!reason || reason.length < 3) {
        return jsonResponse({ error: "Debes indicar un motivo de suspensión." }, 400);
      }

      const { error: profErr } = await adminClient
        .from("profiles")
        .update({
          status: "suspended",
          suspended_at: new Date().toISOString(),
          suspended_reason: reason.slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetUserId);

      if (profErr) {
        return jsonResponse({ error: profErr.message }, 500);
      }

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: "876000h",
      });
      if (banErr) {
        return jsonResponse({ error: banErr.message }, 500);
      }

      await writeAudit("user.suspend", { reason: reason.slice(0, 500) });
      return jsonResponse({ ok: true, action, status: "suspended" });
    }

    if (action === "reactivate_user") {
      if (!permissions.has("users.suspend")) {
        return jsonResponse({ error: "Missing permission: users.suspend" }, 403);
      }

      const { error: profErr } = await adminClient
        .from("profiles")
        .update({
          status: "active",
          suspended_at: null,
          suspended_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetUserId);

      if (profErr) {
        return jsonResponse({ error: profErr.message }, 500);
      }

      const { error: unbanErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: "none",
      });
      if (unbanErr) {
        return jsonResponse({ error: unbanErr.message }, 500);
      }

      await writeAudit("user.reactivate", {});
      return jsonResponse({ ok: true, action, status: "active" });
    }

    if (action === "set_manual_plan") {
      if (!permissions.has("users.plan")) {
        return jsonResponse({ error: "Missing permission: users.plan" }, 403);
      }
      const tier = body?.tier;
      if (tier !== "free" && tier !== "pro") {
        return jsonResponse({ error: "Tier inválido (free | pro)" }, 400);
      }

      const { data: existingSub } = await adminClient
        .from("subscriptions")
        .select("provider, status, tier")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (
        existingSub?.provider === "polar" &&
        existingSub?.status === "active" &&
        !body?.force
      ) {
        return jsonResponse(
          {
            error:
              "El usuario tiene una suscripción activa en Polar. Confirma 'force' si deseas sobrescribirla manualmente.",
            code: "ACTIVE_POLAR_SUBSCRIPTION",
          },
          409,
        );
      }

      const now = new Date();
      const durationDays =
        typeof body?.duration_days === "number" && body.duration_days > 0
          ? Math.min(Math.round(body.duration_days), 3650)
          : null;
      const periodEnd =
        tier === "pro" && durationDays
          ? new Date(now.getTime() + durationDays * 86400_000).toISOString()
          : null;

      const { error: subErr } = await adminClient.from("subscriptions").upsert(
        {
          user_id: targetUserId,
          tier,
          status: "active",
          provider: "manual",
          current_period_start: now.toISOString(),
          current_period_end: periodEnd,
          cancel_at_period_end: false,
          updated_at: now.toISOString(),
        },
        { onConflict: "user_id" },
      );

      if (subErr) {
        return jsonResponse({ error: subErr.message }, 500);
      }

      await adminClient
        .from("profiles")
        .update({ is_premium: tier === "pro", updated_at: now.toISOString() })
        .eq("id", targetUserId);

      await writeAudit("user.set_manual_plan", {
        tier,
        duration_days: durationDays,
        previous_provider: existingSub?.provider ?? null,
      });

      return jsonResponse({ ok: true, action, tier, period_end: periodEnd });
    }

    if (action === "delete_user") {
      if (!permissions.has("users.delete")) {
        return jsonResponse({ error: "Missing permission: users.delete" }, 403);
      }
      if (targetStaff?.active) {
        return jsonResponse(
          { error: "No puedes eliminar a un miembro de staff activo. Desactívalo primero." },
          403,
        );
      }
      const expectedEmail = (targetUser.email ?? "").trim().toLowerCase();
      const providedConfirm = (body?.confirm_email ?? "").trim().toLowerCase();
      if (!providedConfirm || (expectedEmail && providedConfirm !== expectedEmail)) {
        return jsonResponse(
          { error: "El correo de confirmación no coincide con el usuario." },
          400,
        );
      }

      // Enqueue storage attachments & objects before deleting auth.users
      const { data: queuedCount, error: queueErr } = await adminClient.rpc(
        "admin_enqueue_storage_for_deletion",
        { p_target_user_id: targetUserId },
      );
      if (queueErr) {
        return jsonResponse({ error: `Storage queue failed: ${queueErr.message}` }, 500);
      }

      await writeAudit("user.delete", {
        queued_storage_items: queuedCount ?? 0,
        reason: body?.reason?.trim() || "admin_action",
      });

      const { error: delErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (delErr) {
        return jsonResponse({ error: delErr.message }, 500);
      }

      return jsonResponse({ ok: true, action, deleted_user_id: targetUserId });
    }

    return jsonResponse({ error: "Unsupported action" }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    console.error("[admin-user-action] Error:", message);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
