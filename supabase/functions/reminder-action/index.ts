// Supabase Edge Function: reminder-action
// Executes notification quick actions (complete / snooze) after strict HMAC verification.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';
import { verifyActionToken } from '../_shared/actionToken.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ACTION_TOKEN_HMAC_SECRET = Deno.env.get('ACTION_TOKEN_HMAC_SECRET');
if (!ACTION_TOKEN_HMAC_SECRET) {
  throw new Error('[reminder-action] ACTION_TOKEN_HMAC_SECRET secret not configured');
}

function computeNextReminderOccurrenceMs(
  dueDateMs: number,
  repeatRuleRaw: unknown,
  nowMs: number
): number | null {
  if (!repeatRuleRaw) return null;
  let parsed: any = repeatRuleRaw;
  if (typeof repeatRuleRaw === 'string') {
    const trimmed = repeatRuleRaw.trim();
    if (!trimmed || trimmed === 'none' || trimmed === 'null') return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const lower = trimmed.toLowerCase();
      if (lower.includes('weekdays')) parsed = { type: 'weekdays' };
      else if (lower.includes('daily') || lower.includes('diario')) parsed = { type: 'daily', interval: 1 };
      else if (lower.includes('weekly') || lower.includes('semanal')) parsed = { type: 'weekly', interval: 1 };
      else if (lower.includes('monthly') || lower.includes('mensual')) parsed = { type: 'monthly', interval: 1 };
      else if (lower.includes('yearly') || lower.includes('anual')) parsed = { type: 'yearly', interval: 1 };
      else return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || parsed.type === 'none') return null;

  const date = new Date(dueDateMs);
  if (isNaN(date.getTime())) return null;

  const MAX_ITERATIONS = 1000;
  let iterations = 0;

  switch (parsed.type) {
    case 'daily': {
      const interval = Math.max(1, Number(parsed.interval) || 1);
      do {
        date.setDate(date.getDate() + interval);
        iterations++;
      } while (date.getTime() <= nowMs && iterations < MAX_ITERATIONS);
      break;
    }
    case 'weekdays': {
      do {
        date.setDate(date.getDate() + 1);
        iterations++;
      } while ((date.getTime() <= nowMs || date.getDay() === 0 || date.getDay() === 6) && iterations < MAX_ITERATIONS);
      break;
    }
    case 'weekly': {
      const interval = Math.max(1, Number(parsed.interval) || 1);
      const rawDays = parsed.by_weekday || parsed.days;
      const byWeekday = Array.isArray(rawDays)
        ? rawDays.map((d: any) => Number(d)).filter((d: number) => d >= 0 && d <= 6)
        : [];
      if (byWeekday.length === 0) {
        do {
          date.setDate(date.getDate() + 7 * interval);
          iterations++;
        } while (date.getTime() <= nowMs && iterations < MAX_ITERATIONS);
      } else {
        do {
          date.setDate(date.getDate() + 1);
          iterations++;
        } while ((date.getTime() <= nowMs || !byWeekday.includes(date.getDay())) && iterations < MAX_ITERATIONS);
      }
      break;
    }
    case 'monthly': {
      const interval = Math.max(1, Number(parsed.interval) || 1);
      do {
        date.setMonth(date.getMonth() + interval);
        iterations++;
      } while (date.getTime() <= nowMs && iterations < MAX_ITERATIONS);
      break;
    }
    case 'yearly': {
      const interval = Math.max(1, Number(parsed.interval) || 1);
      do {
        date.setFullYear(date.getFullYear() + interval);
        iterations++;
      } while (date.getTime() <= nowMs && iterations < MAX_ITERATIONS);
      break;
    }
    default:
      return null;
  }

  if (iterations >= MAX_ITERATIONS) return null;
  return date.getTime();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') || '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    );
    const body = await req.json();
    const { reminderId, action, minutes, token } = body ?? {};

    if (!reminderId || !action) {
      return new Response(JSON.stringify({ error: 'Missing reminderId or action' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action !== 'complete' && action !== 'snooze') {
      return new Response(JSON.stringify({ error: 'Invalid action' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const isValid = await verifyActionToken(
      String(token || ''),
      String(reminderId),
      ACTION_TOKEN_HMAC_SECRET
    );
    if (!isValid) {
      return new Response(JSON.stringify({ error: 'Invalid or expired action token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const nowMs = Date.now();
    if (action === 'complete') {
      const { data: current, error: fetchErr } = await supabase
        .from('reminders')
        .select('id, user_id, due_date_ms, repeat_rule, subtasks')
        .eq('id', reminderId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;

      const nextDateMs = current?.repeat_rule
        ? computeNextReminderOccurrenceMs(Number(current.due_date_ms), current.repeat_rule, nowMs)
        : null;

      if (nextDateMs && current) {
        let resetSubtasks: unknown = undefined;
        if (current.subtasks) {
          try {
            const arr = typeof current.subtasks === 'string' ? JSON.parse(current.subtasks) : current.subtasks;
            if (Array.isArray(arr)) {
              resetSubtasks = arr.map((st: any) => ({ ...st, completed: false }));
            }
          } catch {}
        }

        const { error: updateErr } = await supabase
          .from('reminders')
          .update({
            due_date_ms: nextDateMs,
            snooze_until_ms: null,
            status: 'pending',
            retry_count: 0,
            next_attempt_ms: null,
            last_modified_ms: nowMs,
            ...(resetSubtasks !== undefined ? { subtasks: resetSubtasks } : {}),
          })
          .eq('id', reminderId);
        if (updateErr) throw updateErr;
      } else {
        const { error: updateErr } = await supabase
          .from('reminders')
          .update({ status: 'completed', last_modified_ms: nowMs })
          .eq('id', reminderId);
        if (updateErr) throw updateErr;
      }

      if (current?.user_id) {
        await supabase.from('compliance_events').insert({
          id: crypto.randomUUID(),
          user_id: current.user_id,
          reminder_id: reminderId,
          event_type: 'completed',
          timestamp_ms: nowMs,
          synced: 1,
        });
      }
    } else if (action === 'snooze') {
      const snoozeMinutes = typeof minutes === 'number' && minutes > 0 ? minutes : 10;
      const snoozeUntilMs = nowMs + snoozeMinutes * 60 * 1000;
      const { data: updated, error } = await supabase
        .from('reminders')
        .update({ snooze_until_ms: snoozeUntilMs, last_modified_ms: nowMs })
        .eq('id', reminderId)
        .select('user_id')
        .maybeSingle();
      if (error) throw error;
      if (updated?.user_id) {
        await supabase.from('compliance_events').insert({
          id: crypto.randomUUID(),
          user_id: updated.user_id,
          reminder_id: reminderId,
          event_type: 'snoozed',
          timestamp_ms: nowMs,
          synced: 1,
        });
      }
    }

    return new Response(JSON.stringify({ success: true, reminderId, action }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: unknown) {
    console.error('[reminder-action] Error:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
