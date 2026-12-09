// Supabase Edge Function: notify-state-change
// Disparada por Database Webhook / Trigger en la tabla 'reminders'
// Notifica a los demás dispositivos para que cierren/descarguen la notificación al instante ("Completar en un lado cierra todos")

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';
import * as webPush from 'https://esm.sh/web-push@3.6.7?target=deno';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY');
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY');
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@veyra.app';

if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  throw new Error('[notify-state-change] VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY secret not configured');
}

webPush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const record = body.record;
    const oldRecord = body.old_record;
    const table = (body.table as string) || 'reminders';
    const eventType = (body.type as string) || (oldRecord ? 'UPDATE' : 'INSERT');

    if (!record) {
      return new Response(JSON.stringify({ error: 'No record provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const recordId = record.id as string;
    const userId = record.user_id as string;

    // Incluir al dueño y a todos los colaboradores del ítem
    const targetType = table === 'events' ? 'event' : 'reminder';
    const { data: collabs } = await supabase
      .from('collaborations')
      .select('member_id')
      .eq('target_type', targetType)
      .eq('target_id', recordId);

    const targetUserIds = Array.from(
      new Set([userId, ...((collabs || []).map((c: { member_id?: string }) => c.member_id).filter(Boolean) as string[])])
    );

    const { data: pushTokens } = await supabase
      .from('push_tokens')
      .select('token')
      .in('user_id', targetUserIds);

    const validTokens = (pushTokens || []).map((t) => t.token).filter(Boolean);

    // ─── EVENTOS ───────────────────────────────────────────────────────
    if (table === 'events') {
      let mobileSynced = 0;
      if (validTokens.length > 0) {
        const expoMessages = validTokens.map((token) => ({
          to: token,
          priority: 'high',
          _contentAvailable: true,
          data: {
            type: 'sync_event',
            eventId: recordId,
            eventType,
          },
        }));

        try {
          const expoRes = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(expoMessages),
          });
          if (expoRes.ok) {
            mobileSynced = expoMessages.length;
          }
        } catch (expoErr) {
          console.error('[notify-state-change] Expo event sync error:', expoErr);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          table: 'events',
          eventId: recordId,
          mobileSynced,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // ─── RECORDATORIOS ─────────────────────────────────────────────────
    const reminderId = recordId;
    const status = record.status;
    const isCompleted = status === 'completed';
    const isDeleted = record.deleted === 1;

    const isSnoozed = Boolean(
      record.snooze_until_ms && oldRecord && record.snooze_until_ms !== oldRecord.snooze_until_ms
    );
    const isRescheduled = Boolean(
      oldRecord && Number(record.due_date_ms) > Number(oldRecord.due_date_ms)
    );
    const shouldDismiss = isCompleted || isDeleted || isSnoozed || isRescheduled;

    // 1. Silent dismiss push a suscripciones Web Push si aplica
    let webDismissed = 0;
    if (shouldDismiss) {
      const { data: webSubs } = await supabase
        .from('web_push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .in('user_id', targetUserIds);

      if (webSubs && webSubs.length > 0) {
        const dismissPayload = JSON.stringify({
          type: 'dismiss',
          reminderId,
        });

        for (const sub of webSubs) {
          try {
            await webPush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              dismissPayload
            );
            webDismissed++;
          } catch (err: unknown) {
            const status = (err as { statusCode?: number })?.statusCode;
            if (status === 404 || status === 410) {
              await supabase.from('web_push_subscriptions').delete().eq('id', sub.id);
            }
          }
        }
      }
    }

    // 2. Silent push a Expo (móvil):
    //    - Si debe descartarse: envía { type: 'dismiss', reminderId } (y además sincroniza SQLite/widget en el cliente)
    //    - Si es creación o edición activa: envía { type: 'sync_reminder', reminderId } con priority: 'high'
    let mobileDismissed = 0;
    let mobileSynced = 0;

    if (validTokens.length > 0) {
      const pushType = shouldDismiss && (isCompleted || isDeleted) ? 'dismiss' : 'sync_reminder';
      const expoMessages = validTokens.map((token) => ({
        to: token,
        priority: 'high',
        _contentAvailable: true, // Silent background notification on iOS & Android
        data: {
          type: pushType,
          reminderId,
          shouldDismiss,
        },
      }));

      try {
        const expoRes = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(expoMessages),
        });
        if (expoRes.ok) {
          if (pushType === 'dismiss') {
            mobileDismissed = expoMessages.length;
          } else {
            mobileSynced = expoMessages.length;
          }
        }
      } catch (expoErr) {
        console.error('[notify-state-change] Expo sync/dismiss error:', expoErr);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        table: 'reminders',
        reminderId,
        webDismissed,
        mobileDismissed,
        mobileSynced,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err: unknown) {
    console.error('[notify-state-change] Error:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

