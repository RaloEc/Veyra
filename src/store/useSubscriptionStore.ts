import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useStore } from './useStore';
import { withDB } from '../db';
import type { AccentTheme } from '../theme/accentColors';

export type SubscriptionTier = 'free' | 'pro';
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired';
export type AnalyticsEventName = 'limit_hit' | 'upgrade_prompt_shown' | 'trial_started';

export interface UpgradePromptOptions {
  feature?: string;
  title?: string;
  description?: string;
  usageLabel?: string;
}

export interface PlanLimits {
  tier: SubscriptionTier;
  ai_daily_credits: number;
  ai_monthly_credits: number;
  ai_multimodal_monthly_limit: number | null;
  ai_full_doc_edit_enabled: boolean;
  storage_quota_bytes: number;
  storage_max_file_bytes: number;
  drive_max_files: number | null;
  max_shared_resources: number | null;
  collab_limits: {
    reminder: number;
    event: number;
    note: number;
    folder: number;
  };
  max_saved_templates: number | null;
  allowed_accent_themes: AccentTheme[];
  pdf_clean_export: boolean;
  table_formulas_enabled: boolean;
  pomodoro_sync_enabled: boolean;
  escalation_custom_enabled: boolean;
}

export interface SubscriptionUsage {
  ai: {
    daily_used: number;
    daily_limit: number;
    monthly_used: number;
    monthly_limit: number;
    multimodal_used: number;
    multimodal_limit: number | null;
    reset_date: string;
  };
  storage: {
    used_bytes: number;
    reserved_bytes: number;
    quota_bytes: number;
    max_file_bytes: number;
  };
  drive: {
    attached_files: number;
    max_files: number | null;
  };
  collaboration: {
    active_shared_resources: number;
    max_shared_resources: number | null;
    collaborator_limits: {
      reminder: number;
      event: number;
      note: number;
      folder: number;
    };
  };
  templates: {
    saved_count: number;
    max_saved_templates: number | null;
  };
}

export interface SubscriptionInfo {
  status: SubscriptionStatus;
  provider: string | null;
  current_period_end: string | null;
  trial_ends_at: string | null;
  grace_period_ends_at: string | null;
  cancel_at_period_end: boolean;
}

export interface SubscriptionEntitlements {
  tier: SubscriptionTier;
  is_premium: boolean;
  subscription: SubscriptionInfo;
  limits: PlanLimits;
  usage: SubscriptionUsage;
}

const FREE_LIMITS: PlanLimits = {
  tier: 'free',
  ai_daily_credits: 30,
  ai_monthly_credits: 300,
  ai_multimodal_monthly_limit: 3,
  ai_full_doc_edit_enabled: false,
  storage_quota_bytes: 50 * 1024 * 1024,
  storage_max_file_bytes: 10 * 1024 * 1024,
  drive_max_files: 10,
  max_shared_resources: 5,
  collab_limits: { reminder: 5, event: 10, note: 5, folder: 5 },
  max_saved_templates: 3,
  allowed_accent_themes: ['teal'],
  pdf_clean_export: false,
  table_formulas_enabled: false,
  pomodoro_sync_enabled: false,
  escalation_custom_enabled: false,
};

const PRO_LIMITS: PlanLimits = {
  tier: 'pro',
  ai_daily_credits: 400,
  ai_monthly_credits: 6000,
  ai_multimodal_monthly_limit: null,
  ai_full_doc_edit_enabled: true,
  storage_quota_bytes: 300 * 1024 * 1024,
  storage_max_file_bytes: 50 * 1024 * 1024,
  drive_max_files: null,
  max_shared_resources: null,
  collab_limits: { reminder: 30, event: 50, note: 50, folder: 50 },
  max_saved_templates: null,
  allowed_accent_themes: ['teal', 'blue', 'purple', 'red', 'green', 'amber', 'pink'],
  pdf_clean_export: true,
  table_formulas_enabled: true,
  pomodoro_sync_enabled: true,
  escalation_custom_enabled: true,
};

export function buildDefaultEntitlements(tier: SubscriptionTier): SubscriptionEntitlements {
  const limits = tier === 'pro' ? PRO_LIMITS : FREE_LIMITS;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return {
    tier,
    is_premium: tier === 'pro',
    subscription: {
      status: 'active',
      provider: null,
      current_period_end: null,
      trial_ends_at: null,
      grace_period_ends_at: null,
      cancel_at_period_end: false,
    },
    limits,
    usage: {
      ai: {
        daily_used: 0,
        daily_limit: limits.ai_daily_credits,
        monthly_used: 0,
        monthly_limit: limits.ai_monthly_credits,
        multimodal_used: 0,
        multimodal_limit: limits.ai_multimodal_monthly_limit,
        reset_date: tomorrow,
      },
      storage: {
        used_bytes: 0,
        reserved_bytes: 0,
        quota_bytes: limits.storage_quota_bytes,
        max_file_bytes: limits.storage_max_file_bytes,
      },
      drive: {
        attached_files: 0,
        max_files: limits.drive_max_files,
      },
      collaboration: {
        active_shared_resources: 0,
        max_shared_resources: limits.max_shared_resources,
        collaborator_limits: limits.collab_limits,
      },
      templates: {
        saved_count: 0,
        max_saved_templates: limits.max_saved_templates,
      },
    },
  };
}

export function formatBytesMiB(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  const mb = safe / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  return `${mb.toFixed(2)} MB`;
}

export function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

interface SubscriptionStoreState {
  isPremium: boolean;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  subscription: SubscriptionInfo;
  limits: PlanLimits;
  usage: SubscriptionUsage;
  loading: boolean;
  lastUpdatedAt: number | null;
  isOfflineFallback: boolean;
  upgradeModalVisible: boolean;
  upgradeModalOptions: UpgradePromptOptions;
  refresh: () => Promise<void>;
  startRealtimeSync: (userId: string) => void;
  stopRealtimeSync: () => void;
  openUpgradeModal: (options?: UpgradePromptOptions) => void;
  closeUpgradeModal: () => void;
  trackAnalyticsEvent: (
    eventName: AnalyticsEventName,
    feature?: string,
    metadata?: Record<string, unknown>
  ) => void;
}

const CACHE_KEY_PREFIX = 'veyra_subscription_cache_';
const SQLITE_META_PREFIX = 'subscription_entitlements_';
export const OFFLINE_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000; // 7 días de gracia offline máxima

interface CachedEntitlementsPayload {
  entitlements: SubscriptionEntitlements;
  updatedAt: number;
  validUntil: number | null;
}

export function computeKnownValidUntilMs(entitlements: SubscriptionEntitlements): number | null {
  if (!entitlements.is_premium) return null;
  const sub = entitlements.subscription;
  const candidate =
    sub.status === 'trialing'
      ? sub.trial_ends_at
      : sub.status === 'past_due'
        ? sub.grace_period_ends_at
        : sub.current_period_end;
  if (!candidate) return null;
  const parsed = Date.parse(candidate);
  return Number.isNaN(parsed) ? null : parsed;
}

export function evaluateOfflineEntitlements(
  cached: CachedEntitlementsPayload,
  nowMs = Date.now()
): { entitlements: SubscriptionEntitlements; offlineExpired: boolean } {
  const ageMs = nowMs - cached.updatedAt;
  const graceExceeded = ageMs > OFFLINE_GRACE_PERIOD_MS;
  const validityExceeded = cached.validUntil !== null && cached.validUntil <= nowMs;

  if (cached.entitlements.is_premium && (graceExceeded || validityExceeded)) {
    const free = buildDefaultEntitlements('free');
    return {
      entitlements: {
        ...free,
        subscription: {
          ...cached.entitlements.subscription,
          status: validityExceeded ? 'expired' : cached.entitlements.subscription.status,
        },
      },
      offlineExpired: true,
    };
  }

  return { entitlements: cached.entitlements, offlineExpired: false };
}

async function readSubscriptionCache(userId: string): Promise<CachedEntitlementsPayload | null> {
  try {
    const raw = await AsyncStorage.getItem(`${CACHE_KEY_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedEntitlementsPayload;
      if (parsed?.entitlements?.limits && parsed?.entitlements?.usage) {
        return parsed;
      }
    }
  } catch {
    // Fallback a SQLite sync_metadata
  }

  try {
    const row = await withDB((db) =>
      db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_metadata WHERE key = ?',
        [`${SQLITE_META_PREFIX}${userId}`]
      )
    );
    if (row?.value) {
      const parsed = JSON.parse(row.value) as CachedEntitlementsPayload;
      if (parsed?.entitlements?.limits && parsed?.entitlements?.usage) {
        return parsed;
      }
    }
  } catch {
    // Ignorar error de lectura SQLite
  }
  return null;
}

async function writeSubscriptionCache(
  userId: string,
  entitlements: SubscriptionEntitlements
): Promise<number> {
  const updatedAt = Date.now();
  const validUntil = computeKnownValidUntilMs(entitlements);
  const payload: CachedEntitlementsPayload = { entitlements, updatedAt, validUntil };
  const serialized = JSON.stringify(payload);

  try {
    await AsyncStorage.setItem(`${CACHE_KEY_PREFIX}${userId}`, serialized);
  } catch {
    // Ignorar error de escritura en AsyncStorage
  }

  try {
    await withDB((db) =>
      db.runAsync(
        'INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)',
        [`${SQLITE_META_PREFIX}${userId}`, serialized]
      )
    );
  } catch {
    // Ignorar error de escritura en SQLite
  }

  return updatedAt;
}

let activeChannel: RealtimeChannel | null = null;
let netInfoUnsubscribe: (() => void) | null = null;
let subscribedUserId: string | null = null;

const initialEntitlements = buildDefaultEntitlements('free');

export const useSubscriptionStore = create<SubscriptionStoreState>((set, get) => ({
  isPremium: initialEntitlements.is_premium,
  tier: initialEntitlements.tier,
  status: initialEntitlements.subscription.status,
  subscription: initialEntitlements.subscription,
  limits: initialEntitlements.limits,
  usage: initialEntitlements.usage,
  loading: false,
  lastUpdatedAt: null,
  isOfflineFallback: false,
  upgradeModalVisible: false,
  upgradeModalOptions: {},

  trackAnalyticsEvent: (eventName, feature, metadata) => {
    const uid = useStore.getState().session?.user?.id;
    if (!uid) return;
    (supabase as any)
      .from('analytics_events')
      .insert({
        user_id: uid,
        event_name: eventName,
        feature: feature || null,
        metadata: metadata || {},
      })
      .then(() => undefined, () => undefined);
  },

  refresh: async () => {
    set({ loading: true });
    let hasCachedOrMemoryData = false;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user?.id ?? null;

      if (!userId) {
        const free = buildDefaultEntitlements('free');
        set({
          isPremium: false,
          tier: 'free',
          status: free.subscription.status,
          subscription: free.subscription,
          limits: free.limits,
          usage: free.usage,
          loading: false,
          lastUpdatedAt: null,
          isOfflineFallback: false,
        });
        return;
      }

      // Hidratar desde caché local si aún no hay datos cargados (útil en arranque offline)
      if (get().lastUpdatedAt === null) {
        const cached = await readSubscriptionCache(userId);
        if (cached) {
          const evaluated = evaluateOfflineEntitlements(cached);
          const c = evaluated.entitlements;
          hasCachedOrMemoryData = true;
          set({
            isPremium: Boolean(c.is_premium),
            tier: c.tier === 'pro' ? 'pro' : 'free',
            status: c.subscription?.status || 'active',
            subscription: c.subscription,
            limits: c.limits,
            usage: c.usage,
            lastUpdatedAt: cached.updatedAt,
            isOfflineFallback: true,
          });
          useStore.getState().setPremium(Boolean(c.is_premium));
        }
      } else {
        hasCachedOrMemoryData = true;
      }

      const { data, error } = await (supabase as any).rpc('get_entitlements', {
        p_timezone: getClientTimezone(),
      });

      if (!error && data && typeof data === 'object') {
        const parsed = data as SubscriptionEntitlements;
        const updatedAt = await writeSubscriptionCache(userId, parsed);
        set({
          isPremium: Boolean(parsed.is_premium),
          tier: parsed.tier === 'pro' ? 'pro' : 'free',
          status: parsed.subscription?.status || 'active',
          subscription: parsed.subscription,
          limits: parsed.limits,
          usage: parsed.usage,
          loading: false,
          lastUpdatedAt: updatedAt,
          isOfflineFallback: false,
        });
        useStore.getState().setPremium(Boolean(parsed.is_premium));
        return;
      }

      // Fallback compatible si la RPC nueva aún no se ha aplicado en remoto
      const { data: profileRow, error: profileError } = await supabase
        .from('profiles')
        .select('is_premium')
        .eq('id', userId)
        .maybeSingle();

      if (profileError && hasCachedOrMemoryData) {
        set({ loading: false, isOfflineFallback: true });
        return;
      }

      const isPro = Boolean(profileRow?.is_premium);
      const fallback = buildDefaultEntitlements(isPro ? 'pro' : 'free');
      set({
        isPremium: fallback.is_premium,
        tier: fallback.tier,
        status: fallback.subscription.status,
        subscription: fallback.subscription,
        limits: fallback.limits,
        usage: fallback.usage,
        loading: false,
        isOfflineFallback: Boolean(profileError),
      });
      useStore.getState().setPremium(isPro);
    } catch (err) {
      console.warn('[useSubscriptionStore] Error cargando entitlements:', err);
      set({
        loading: false,
        isOfflineFallback: hasCachedOrMemoryData || get().lastUpdatedAt !== null,
      });
    }
  },

  startRealtimeSync: (userId: string) => {
    if (!userId) return;
    if (subscribedUserId === userId && activeChannel) return;

    if (activeChannel) {
      supabase.removeChannel(activeChannel).catch(() => {});
      activeChannel = null;
    }

    subscribedUserId = userId;
    if (!netInfoUnsubscribe) {
      let wasOffline = false;
      netInfoUnsubscribe = NetInfo.addEventListener((state) => {
        const online = Boolean(state.isConnected && state.isInternetReachable !== false);
        if (online && (wasOffline || get().isOfflineFallback)) {
          void get().refresh();
        }
        wasOffline = !online;
      });
    }

    activeChannel = supabase
      .channel(`mobile_subscription_sync_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        () => {
          void get().refresh();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${userId}` },
        () => {
          void get().refresh();
        }
      )
      .subscribe();
  },

  stopRealtimeSync: () => {
    subscribedUserId = null;
    if (netInfoUnsubscribe) {
      netInfoUnsubscribe();
      netInfoUnsubscribe = null;
    }
    if (activeChannel) {
      supabase.removeChannel(activeChannel).catch(() => {});
      activeChannel = null;
    }
  },

  openUpgradeModal: (options = {}) => {
    set({
      upgradeModalVisible: true,
      upgradeModalOptions: options,
    });
    get().trackAnalyticsEvent('limit_hit', options.feature, {
      usageLabel: options.usageLabel || null,
    });
    get().trackAnalyticsEvent('upgrade_prompt_shown', options.feature);
  },

  closeUpgradeModal: () => {
    set({ upgradeModalVisible: false });
  },
}));
