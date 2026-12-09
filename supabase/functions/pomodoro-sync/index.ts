// Supabase Edge Function: pomodoro-sync
// Envía un push silencioso de alta prioridad a los dispositivos móviles del usuario
// para que programen o cancelen la notificación local del Modo Enfoque incluso con la pantalla bloqueada.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    // Verificar usuario autenticado con el JWT del cliente
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const pomodoro = body?.pomodoro;
    if (!pomodoro || typeof pomodoro !== 'object') {
      return new Response(JSON.stringify({ error: 'Missing pomodoro payload' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Verificar entitlement Pro (Pomodoro multi-dispositivo es función Pro)
    let isPro = false;
    const { data: tierData, error: tierErr } = await adminClient.rpc('get_effective_user_tier', {
      p_user_id: user.id,
    });
    if (!tierErr && typeof tierData === 'string') {
      isPro = tierData === 'pro';
    } else {
      const { data: profileRow } = await adminClient
        .from('profiles')
        .select('is_premium')
        .eq('id', user.id)
        .maybeSingle();
      isPro = Boolean(profileRow?.is_premium);
    }

    if (!isPro) {
      return new Response(
        JSON.stringify({
          error: 'Pomodoro multi-device sync requires Veyra Pro',
          code: 'PRO_REQUIRED',
        }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const { data: pushTokens, error: tokensError } = await adminClient
      .from('push_tokens')
      .select('token, platform')
      .eq('user_id', user.id);

    if (tokensError) {
      return new Response(JSON.stringify({ error: tokensError.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const validTokens = (pushTokens || [])
      .map((t) => t.token)
      .filter((t): t is string => Boolean(t && t.startsWith('ExponentPushToken')));

    let sent = 0;
    if (validTokens.length > 0) {
      const expoMessages = validTokens.map((token) => ({
        to: token,
        priority: 'high',
        _contentAvailable: true,
        data: {
          type: 'pomodoro_sync',
          pomodoro,
        },
      }));

      const expoRes = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(expoMessages),
      });

      if (expoRes.ok) {
        sent = expoMessages.length;
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        sent,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err: unknown) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
