import { Platform, Alert } from 'react-native';
import Constants from 'expo-constants';
import * as Localization from 'expo-localization';
import { supabase } from '../lib/supabase';

export type TelemetryFeature =
  | 'app'
  | 'notes'
  | 'reminders'
  | 'events'
  | 'folders'
  | 'ai_notes'
  | 'ai_quick_add'
  | 'ai_multimodal'
  | 'storage'
  | 'google_drive'
  | 'collaboration'
  | 'pomodoro'
  | 'templates'
  | 'campus_sync'
  | 'export_pdf';

export type TelemetryAction =
  | 'session_start'
  | 'heartbeat'
  | 'create'
  | 'update'
  | 'complete'
  | 'delete'
  | 'share'
  | 'ai_request'
  | 'upload'
  | 'sync'
  | 'export';

function getPlatformName(): 'web' | 'android' | 'ios' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

function getAppVersion(): string {
  return String(Constants.expoConfig?.version || '1.0.0');
}

function getRegionCode(): string | null {
  try {
    const locales = Localization.getLocales();
    const code = locales?.[0]?.regionCode;
    if (code && /^[A-Z]{2}$/i.test(code)) {
      return code.toUpperCase();
    }
    return null;
  } catch {
    return null;
  }
}

let lastSessionUserId: string | null = null;
let lastHeartbeatAt = 0;
let suspensionHandledForUser: string | null = null;
const HEARTBEAT_INTERVAL_MS = 15 * 60 * 1000;

async function handleSuspendedAccount(userId: string) {
  if (suspensionHandledForUser === userId) return;
  suspensionHandledForUser = userId;
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // ignore
  }
  Alert.alert(
    'Cuenta suspendida',
    'Tu cuenta ha sido suspendida temporalmente por un administrador. Contacta a soporte@kuraly.app si necesitas ayuda.',
  );
}

export function trackUsage(
  feature: TelemetryFeature,
  action: TelemetryAction,
  options?: { tokens?: number },
): void {
  const platform = getPlatformName();
  const appVersion = getAppVersion();
  const country = getRegionCode();

  void (async () => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData?.session?.user?.id;
      if (!userId) return;

      const { data } = await (supabase.rpc as any)('log_usage_event', {
        p_feature: feature,
        p_action: action,
        p_platform: platform,
        p_app_version: appVersion,
        p_tokens: typeof options?.tokens === 'number' ? Math.round(options.tokens) : null,
        p_country: country,
        p_region: null,
      });

      if (data?.code === 'ACCOUNT_SUSPENDED') {
        await handleSuspendedAccount(userId);
      }
    } catch {
      // Never disrupt mobile UX
    }
  })();
}

export const TelemetryService = {
  async onSessionActive(userId: string): Promise<void> {
    if (!userId) return;
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('status')
        .eq('id', userId)
        .maybeSingle();

      if ((profile as any)?.status === 'suspended') {
        await handleSuspendedAccount(userId);
        return;
      }
    } catch {
      // ignore offline
    }

    const now = Date.now();
    if (lastSessionUserId !== userId) {
      lastSessionUserId = userId;
      lastHeartbeatAt = now;
      trackUsage('app', 'session_start');
    } else if (now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeatAt = now;
      trackUsage('app', 'heartbeat');
    }
  },
};
