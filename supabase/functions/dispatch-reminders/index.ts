// Supabase Edge Function: dispatch-reminders
// Ejecutado periódicamente (pg_cron cada minuto o webhook)
// Consulta recordatorios y eventos debidos y envía Web Push a las suscripciones activas

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';
import * as webPush from 'https://esm.sh/web-push@3.6.7?target=deno';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY');
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY');
const ACTION_TOKEN_HMAC_SECRET = Deno.env.get('ACTION_TOKEN_HMAC_SECRET');
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@veyra.app';
const MEDICAL_ESCALATION_DELAY_MS = 3 * 60 * 1000;
const MEDICAL_HASHTAG_REGEX = /#(medicina|medicamento|medicamentos|salud)\b/i;

function isMedicalReminder(title?: string | null, description?: string | null): boolean {
  const plainDesc = (description || '').replace(/<[^>]*>/g, ' ');
  return MEDICAL_HASHTAG_REGEX.test(`${title || ''} ${plainDesc}`);
}

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  throw new Error('[dispatch-reminders] VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY secret not configured');
}
if (!ACTION_TOKEN_HMAC_SECRET) {
  throw new Error('[dispatch-reminders] ACTION_TOKEN_HMAC_SECRET secret not configured');
}

webPush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

interface UserPushSettings {
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  defaultLeadMinutes: number;
  timezone: string;
  displayName: string;
}

async function signActionToken(reminderId: string, expMs: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${reminderId}:${expMs}`)
  );
  const sigHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${expMs}.${sigHex}`;
}

function parseMinutes(hhmm: string): number {
  const [hStr, mStr] = (hhmm || '').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function isWithinQuietHours(nowMs: number, startStr: string, endStr: string, timeZone: string): boolean {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(nowMs));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const curMin = hour * 60 + minute;
    const startMin = parseMinutes(startStr);
    const endMin = parseMinutes(endStr);

    if (startMin === endMin) return false;
    if (startMin > endMin) {
      return curMin >= startMin || curMin < endMin;
    }
    return curMin >= startMin && curMin < endMin;
  } catch {
    return false;
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const nowMs = Date.now();
    const lowerBoundMs = nowMs - 30 * 60 * 1000;
    const maxLeadLookaheadMs = nowMs + 60 * 60 * 1000;

    // Cache user settings & subscriptions per user_id during this invocation
    const userSettingsCache = new Map<string, UserPushSettings>();
    const userSubsCache = new Map<string, Array<{ id: string; endpoint: string; p256dh: string; auth: string }>>();

    const getUserSettings = async (userId: string): Promise<UserPushSettings> => {
      const cached = userSettingsCache.get(userId);
      if (cached) return cached;

      const defaults: UserPushSettings = {
        quietHoursEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
        defaultLeadMinutes: 0,
        timezone: 'UTC',
        displayName: '',
      };

      try {
        const { data } = await supabase.auth.admin.getUserById(userId);
        const meta = data?.user?.user_metadata || {};
        const raw = meta.settings || {};
        const rawName =
          meta.full_name ||
          meta.name ||
          raw.userName ||
          (data?.user?.email ? data.user.email.split('@')[0] : '');
        const cleanName = typeof rawName === 'string' ? rawName.trim() : '';
        const displayName = cleanName
          ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
          : '';
        const resolved: UserPushSettings = {
          quietHoursEnabled: Boolean(raw.quietHoursEnabled),
          quietHoursStart: typeof raw.quietHoursStart === 'string' ? raw.quietHoursStart : '22:00',
          quietHoursEnd: typeof raw.quietHoursEnd === 'string' ? raw.quietHoursEnd : '07:00',
          defaultLeadMinutes: typeof raw.defaultLeadMinutes === 'number' ? raw.defaultLeadMinutes : 0,
          timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : 'UTC',
          displayName,
        };
        userSettingsCache.set(userId, resolved);
        return resolved;
      } catch {
        userSettingsCache.set(userId, defaults);
        return defaults;
      }
    };

    const getUserSubs = async (userId: string) => {
      if (userSubsCache.has(userId)) return userSubsCache.get(userId)!;
      const { data: subs } = await supabase
        .from('web_push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', userId);
      const list = subs || [];
      userSubsCache.set(userId, list);
      return list;
    };

    const userMobileTokensCache = new Map<string, string[]>();
    const getUserMobileTokens = async (userId: string): Promise<string[]> => {
      if (userMobileTokensCache.has(userId)) return userMobileTokensCache.get(userId)!;
      const { data: rows } = await supabase
        .from('push_tokens')
        .select('token')
        .eq('user_id', userId);
      const tokens = (rows || []).map((r: { token?: string }) => r.token).filter(Boolean) as string[];
      userMobileTokensCache.set(userId, tokens);
      return tokens;
    };

    const sendMobilePush = async (
      tokens: string[],
      payload: { title: string; body: string; data: Record<string, unknown>; priority?: string; sound?: string }
    ): Promise<number> => {
      if (tokens.length === 0) return 0;
      const messages = tokens.map((to) => ({
        to,
        title: payload.title,
        body: payload.body,
        data: payload.data,
        priority: payload.priority || 'high',
        sound: payload.sound || 'default',
      }));
      try {
        const res = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(messages),
        });
        return res.ok ? messages.length : 0;
      } catch (e) {
        console.warn('[dispatch-reminders] Mobile Expo push error:', e);
        return 0;
      }
    };

    const sendPushToSubs = async (
      subs: Array<{ id: string; endpoint: string; p256dh: string; auth: string }>,
      payloadStr: string
    ): Promise<number> => {
      let sent = 0;
      for (const sub of subs) {
        try {
          await webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadStr
          );
          sent++;
        } catch (pushErr: unknown) {
          const errorStatus = (pushErr as { statusCode?: number })?.statusCode;
          console.warn('[dispatch-reminders] Error sending to endpoint:', errorStatus);
          if (errorStatus === 404 || errorStatus === 410) {
            await supabase.from('web_push_subscriptions').delete().eq('id', sub.id);
          }
        }
      }
      return sent;
    };

    let dispatchedCount = 0;

    // 1. Process pending, non-deleted reminders (including lookahead for lead minutes)
    const { data: reminders, error: remError } = await supabase
      .from('reminders')
      .select('id, user_id, title, description, due_date_ms, snooze_until_ms, control_level, offset_minutes')
      .eq('status', 'pending')
      .eq('deleted', 0)
      .or(`due_date_ms.lte.${maxLeadLookaheadMs},snooze_until_ms.lte.${nowMs}`);

    if (remError) {
      console.error('[dispatch-reminders] Error fetching reminders:', remError);
    }

    for (const rem of reminders || []) {
      const settings = await getUserSettings(rem.user_id);
      const isSnoozed = Boolean(rem.snooze_until_ms && rem.snooze_until_ms > 0);
      const effectiveDueMs = isSnoozed ? rem.snooze_until_ms! : rem.due_date_ms;
      const leadMinutes = isSnoozed
        ? 0
        : (typeof rem.offset_minutes === 'number' ? rem.offset_minutes : settings.defaultLeadMinutes);
      const level = rem.control_level?.toLowerCase() === 'critical' ? 'critical' : 'normal';
      const isMedical = isMedicalReminder(rem.title, rem.description);

      const resolveAttemptForDue = (targetDueMs: number, allowLead: boolean): string | null => {
        if (targetDueMs >= lowerBoundMs && targetDueMs <= nowMs) {
          const elapsedMs = nowMs - targetDueMs;
          let type = 'base';
          if (level === 'critical') {
            if (elapsedMs >= 25 * 60 * 1000) type = 'critical_5';
            else if (elapsedMs >= 20 * 60 * 1000) type = 'critical_4';
            else if (elapsedMs >= 15 * 60 * 1000) type = 'critical_3';
            else if (elapsedMs >= 10 * 60 * 1000) type = 'critical_2';
            else if (elapsedMs >= 5 * 60 * 1000) type = 'critical_1';
          }
          return type;
        }
        const leadTriggerMs = targetDueMs - Math.max(0, leadMinutes) * 60 * 1000;
        if (allowLead && !isSnoozed && leadMinutes > 0 && nowMs >= leadTriggerMs && nowMs < targetDueMs && leadTriggerMs >= lowerBoundMs) {
          return 'lead';
        }
        return null;
      };

      const { data: collabs } = await supabase
        .from('collaborations')
        .select('member_id, role')
        .eq('target_type', 'reminder')
        .eq('target_id', rem.id);

      const recipients: Array<{ userId: string; role: 'owner' | 'editor' | 'viewer' }> = [
        { userId: rem.user_id, role: 'owner' },
      ];
      const seenRecipients = new Set<string>([rem.user_id]);
      for (const c of collabs || []) {
        if (c.member_id && !seenRecipients.has(c.member_id)) {
          seenRecipients.add(c.member_id);
          recipients.push({
            userId: c.member_id,
            role: c.role === 'editor' ? 'editor' : 'viewer',
          });
        }
      }

      for (const recipient of recipients) {
        const isSharedRecipient = recipient.userId !== rem.user_id;
        const escalationMs = isSharedRecipient && isMedical ? MEDICAL_ESCALATION_DELAY_MS : 0;
        const recipientDueMs = effectiveDueMs + escalationMs;
        const attemptType = resolveAttemptForDue(recipientDueMs, !(isSharedRecipient && isMedical));

        if (!attemptType) continue;
        if (recipient.role === 'viewer' && attemptType.startsWith('critical_')) {
          continue;
        }

        const deliveryKey =
          recipient.userId === rem.user_id
            ? `${attemptType}_${effectiveDueMs}`
            : `${attemptType}_${effectiveDueMs}_${recipient.userId}`;

        const { data: existingDelivery } = await supabase
          .from('notification_deliveries')
          .select('id')
          .eq('reminder_id', rem.id)
          .eq('attempt_type', deliveryKey)
          .maybeSingle();

        if (existingDelivery) continue;

        const subs = await getUserSubs(recipient.userId);
        const mobileTokens = await getUserMobileTokens(recipient.userId);
        if (subs.length === 0 && mobileTokens.length === 0) continue;

        const recipientSettings = await getUserSettings(recipient.userId);
        const effectiveLevel = recipient.role === 'viewer' ? 'normal' : level;
        const isQuiet =
          recipientSettings.quietHoursEnabled &&
          effectiveLevel !== 'critical' &&
          isWithinQuietHours(
            nowMs,
            recipientSettings.quietHoursStart,
            recipientSettings.quietHoursEnd,
            recipientSettings.timezone
          );

        const ownerPrefix =
          isSharedRecipient && settings.displayName
            ? isMedical
              ? `${settings.displayName} aún no confirma: `
              : `De ${settings.displayName}: `
            : '';
        const titlePrefix =
          attemptType === 'lead'
            ? `⏰ En ${leadMinutes} min: `
            : effectiveLevel === 'critical'
              ? '🚨 Urgente: '
              : isSharedRecipient && isMedical
                ? '💊 '
                : '';

        const actionToken =
          recipient.role === 'viewer'
            ? undefined
            : await signActionToken(rem.id, nowMs + 24 * 60 * 60 * 1000, ACTION_TOKEN_HMAC_SECRET);

        const pushPayload = JSON.stringify({
          title: `${titlePrefix}${ownerPrefix}${rem.title}`,
          body: rem.description || (isSharedRecipient && isMedical ? 'Recordatorio médico pendiente de confirmación' : 'Recordatorio de Veyra'),
          reminderId: rem.id,
          level: effectiveLevel,
          silent: isQuiet,
          ...(actionToken ? { actionToken } : {}),
        });

        const sent = subs.length > 0 ? await sendPushToSubs(subs, pushPayload) : 0;
        let mobileSent = 0;
        if (mobileTokens.length > 0 && (attemptType === 'due' || attemptType === 'critical_1')) {
          mobileSent = await sendMobilePush(mobileTokens, {
            title: `${titlePrefix}${ownerPrefix}${rem.title}`,
            body: rem.description || (isSharedRecipient && isMedical ? 'Recordatorio médico pendiente de confirmación' : 'Recordatorio de Veyra'),
            data: {
              reminderId: rem.id,
              url: `kuraly://confirm/${rem.id}`,
            },
            priority: 'high',
            sound: isQuiet ? undefined : 'default',
          });
        }
        dispatchedCount += sent + mobileSent;

        await supabase.from('notification_deliveries').insert({
          reminder_id: rem.id,
          user_id: recipient.userId,
          attempt_type: deliveryKey,
        });
      }
    }

    // 2. Process upcoming non-deleted calendar events within max offset (7 days)
    const maxEventLookaheadMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    const { data: events, error: evError } = await supabase
      .from('events')
      .select('id, user_id, title, description, location, start_time_ms, timezone, notification_offset_min, notification_offsets')
      .eq('deleted', 0)
      .gte('start_time_ms', nowMs - 15 * 60 * 1000)
      .lte('start_time_ms', maxEventLookaheadMs);

    if (evError) {
      console.error('[dispatch-reminders] Error fetching events:', evError);
    }

    for (const ev of events || []) {
      const settings = await getUserSettings(ev.user_id);

      let offsets: number[] = [];
      if (ev.notification_offsets) {
        try {
          const parsed = JSON.parse(ev.notification_offsets);
          if (Array.isArray(parsed)) {
            offsets = parsed.map(Number).filter((n) => Number.isFinite(n) && n >= 0);
          }
        } catch {
          // ignore malformed JSON
        }
      }
      if (offsets.length === 0) {
        const fallbackOffset =
          typeof ev.notification_offset_min === 'number'
            ? ev.notification_offset_min
            : (settings.defaultLeadMinutes || 15);
        offsets = [fallbackOffset];
      }

      const subs = await getUserSubs(ev.user_id);
      if (subs.length === 0) continue;

      const tz = ev.timezone || settings.timezone || 'UTC';
      const isQuiet =
        settings.quietHoursEnabled &&
        isWithinQuietHours(nowMs, settings.quietHoursStart, settings.quietHoursEnd, tz);

      for (const offsetMin of offsets) {
        const triggerMs = Number(ev.start_time_ms) - offsetMin * 60 * 1000;
        if (triggerMs > nowMs || triggerMs < lowerBoundMs) continue;

        const attemptKey = `offset_${offsetMin}_${ev.start_time_ms}`;
        const { data: existingEvDelivery } = await supabase
          .from('event_notification_deliveries')
          .select('id')
          .eq('event_id', ev.id)
          .eq('attempt_key', attemptKey)
          .maybeSingle();

        if (existingEvDelivery) continue;

        const eventTitle = offsetMin === 0 ? ev.title : `📅 En ${offsetMin} min: ${ev.title}`;
        const eventBody = ev.description || (ev.location ? `Ubicación: ${ev.location}` : 'Evento agendado en Veyra');

        const pushPayload = JSON.stringify({
          title: eventTitle,
          body: eventBody,
          url: `/events/${ev.id}`,
          tag: `event-${ev.id}-${offsetMin}`,
          level: 'normal',
          silent: isQuiet,
        });

        const sent = subs.length > 0 ? await sendPushToSubs(subs, pushPayload) : 0;
        let mobileSent = 0;
        if (mobileTokens.length > 0 && (attemptType === 'due' || attemptType === 'critical_1')) {
          mobileSent = await sendMobilePush(mobileTokens, {
            title: `${titlePrefix}${ownerPrefix}${rem.title}`,
            body: rem.description || (isSharedRecipient && isMedical ? 'Recordatorio médico pendiente de confirmación' : 'Recordatorio de Veyra'),
            data: {
              reminderId: rem.id,
              url: `kuraly://confirm/${rem.id}`,
            },
            priority: 'high',
            sound: isQuiet ? undefined : 'default',
          });
        }
        dispatchedCount += sent + mobileSent;

        await supabase.from('event_notification_deliveries').insert({
          event_id: ev.id,
          user_id: ev.user_id,
          attempt_key: attemptKey,
        });
      }
    }

    return new Response(
      JSON.stringify({
        dispatched: dispatchedCount,
        processedReminders: (reminders || []).length,
        processedEvents: (events || []).length,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err: unknown) {
    console.error('[dispatch-reminders] Fatal:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
