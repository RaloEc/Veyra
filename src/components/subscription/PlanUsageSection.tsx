import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudOff,
  Crown,
  HardDrive,
  LayoutTemplate,
  LogIn,
  RefreshCw,
  Share2,
  Sparkles,
} from '@tamagui/lucide-icons';
import { useVeyraTheme } from '../../theme/useVeyraTheme';
import { useStore } from '../../store/useStore';
import {
  formatBytesMiB,
  useSubscriptionStore,
} from '../../store/useSubscriptionStore';
import { PolarBillingService } from '../../services/polarBillingService';
import { QuotaDetailModal, type QuotaDetailKind } from './QuotaDetailModal';

interface TileMeterProps {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  usedLabel: string;
  limitLabel: string;
  percent: number | null;
  sublabel?: string;
  accentColor: string;
  fullWidth?: boolean;
  onPress?: () => void;
}

function getSemanticColor(percent: number | null, fallback: string): string {
  if (percent === null) return '#10B981';
  if (percent >= 100) return '#EF4444';
  if (percent >= 80) return '#F59E0B';
  return fallback;
}

const FlatUsageTile: React.FC<TileMeterProps> = ({
  icon,
  iconBg,
  label,
  usedLabel,
  limitLabel,
  percent,
  sublabel,
  accentColor,
  fullWidth = false,
  onPress,
}) => {
  const { colors, isDark } = useVeyraTheme();
  const clamped = percent === null ? 100 : Math.min(100, Math.max(0, percent));
  const barColor = getSemanticColor(percent, accentColor);
  const badgeText = percent === null ? '∞' : `${Math.min(100, Math.round(percent))}%`;

  const tileSurface = isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.035)';
  const trackBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)';

  const content = (
    <>
      <View style={styles.tileTopRow}>
        <View style={[styles.tileIconBadge, { backgroundColor: iconBg }]}>
          {icon}
        </View>
        <View style={styles.tileTopRight}>
          <View
            style={[
              styles.pctPill,
              { backgroundColor: `${barColor}1A` },
            ]}
          >
            <Text style={[styles.pctPillText, { color: barColor }]}>
              {badgeText}
            </Text>
          </View>
          {onPress && <ChevronRight size={13} color={colors.textMuted as any} />}
        </View>
      </View>

      <Text style={[styles.tileLabel, { color: colors.textSecondary }]} numberOfLines={1}>
        {label}
      </Text>

      <View style={styles.tileValueRow}>
        <Text style={[styles.tileUsed, { color: colors.textPrimary }]} numberOfLines={1}>
          {usedLabel}
        </Text>
        <Text style={[styles.tileLimit, { color: colors.textMuted }]} numberOfLines={1}>
          / {limitLabel}
        </Text>
      </View>

      <View style={[styles.track, { backgroundColor: trackBg }]}>
        <View
          style={[
            styles.fill,
            {
              width: `${clamped}%` as any,
              backgroundColor: barColor,
              opacity: percent === null ? 0.65 : 1,
            },
          ]}
        />
      </View>

      {!!sublabel && (
        <Text style={[styles.tileSublabel, { color: colors.textMuted }]} numberOfLines={2}>
          {sublabel}
        </Text>
      )}
    </>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.72}
        onPress={onPress}
        style={[
          styles.tileCard,
          fullWidth ? styles.tileFull : styles.tileHalf,
          { backgroundColor: tileSurface },
        ]}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return (
    <View
      style={[
        styles.tileCard,
        fullWidth ? styles.tileFull : styles.tileHalf,
        { backgroundColor: tileSurface },
      ]}
    >
      {content}
    </View>
  );
};

export const PlanUsageSection: React.FC = () => {
  const router = useRouter();
  const { colors, accent, isDark } = useVeyraTheme();
  const session = useStore((s) => s.session);
  const isPremium = useSubscriptionStore((s) => s.isPremium);
  const status = useSubscriptionStore((s) => s.status);
  const subscription = useSubscriptionStore((s) => s.subscription);
  const limits = useSubscriptionStore((s) => s.limits);
  const usage = useSubscriptionStore((s) => s.usage);
  const loading = useSubscriptionStore((s) => s.loading);
  const lastUpdatedAt = useSubscriptionStore((s) => s.lastUpdatedAt);
  const isOfflineFallback = useSubscriptionStore((s) => s.isOfflineFallback);
  const refresh = useSubscriptionStore((s) => s.refresh);
  const [detailKind, setDetailKind] = useState<QuotaDetailKind>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const aiDailyPct = (usage.ai.daily_used / Math.max(1, usage.ai.daily_limit)) * 100;
  const aiMonthlyPct = (usage.ai.monthly_used / Math.max(1, usage.ai.monthly_limit)) * 100;
  const storageUsed = usage.storage.used_bytes + usage.storage.reserved_bytes;
  const storagePct = (storageUsed / Math.max(1, usage.storage.quota_bytes)) * 100;
  const drivePct =
    usage.drive.max_files === null
      ? null
      : (usage.drive.attached_files / Math.max(1, usage.drive.max_files)) * 100;
  const collabPct =
    usage.collaboration.max_shared_resources === null
      ? null
      : (usage.collaboration.active_shared_resources /
          Math.max(1, usage.collaboration.max_shared_resources)) *
        100;
  const templatesPct =
    usage.templates.max_saved_templates === null
      ? null
      : (usage.templates.saved_count / Math.max(1, usage.templates.max_saved_templates)) * 100;

  const isCanceling = isPremium && (status === 'canceled' || subscription.cancel_at_period_end);

  const statusLabel =
    status === 'trialing'
      ? 'Prueba gratuita activa'
      : status === 'past_due'
        ? 'Pago pendiente (gracia)'
        : isCanceling
          ? 'Cancelada (hasta fin de período)'
          : isPremium
            ? 'Suscripción activa'
            : 'Plan gratuito';

  const endDateIso =
    status === 'trialing'
      ? subscription.trial_ends_at
      : status === 'past_due'
        ? subscription.grace_period_ends_at
        : subscription.current_period_end;

  const flatSurface = isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.035)';
  const pillSurface = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.06)';

  if (!session) {
    return (
      <View style={styles.container}>
        <View style={[styles.localCard, { backgroundColor: flatSurface }]}>
          <View style={styles.localHeaderRow}>
            <View style={[styles.planIconBox, { backgroundColor: `${accent.primary}1A` }]}>
              <Cloud size={18} color={accent.primary as any} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.planTitle, { color: colors.textPrimary }]}>
                Modo local activo
              </Text>
              <Text style={[styles.planSub, { color: colors.textSecondary }]}>
                Sin sesión iniciada
              </Text>
            </View>
          </View>

          <Text style={[styles.localDesc, { color: colors.textSecondary }]}>
            El asistente de IA, respaldo en la nube, Google Drive y colaboración requieren una cuenta conectada. Inicia sesión para activar tus cuotas gratuitas o sincronizar tu plan.
          </Text>

          <View style={styles.localHighlightsRow}>
            <View style={[styles.localChip, { backgroundColor: pillSurface }]}>
              <Sparkles size={12} color="#8B5CF6" />
              <Text style={[styles.localChipText, { color: colors.textPrimary }]}>
                {limits.ai_daily_credits} IA/día
              </Text>
            </View>
            <View style={[styles.localChip, { backgroundColor: pillSurface }]}>
              <Cloud size={12} color="#3B82F6" />
              <Text style={[styles.localChipText, { color: colors.textPrimary }]}>
                {formatBytesMiB(limits.storage_quota_bytes)} nube
              </Text>
            </View>
            <View style={[styles.localChip, { backgroundColor: pillSurface }]}>
              <HardDrive size={12} color="#10B981" />
              <Text style={[styles.localChipText, { color: colors.textPrimary }]}>
                {limits.drive_max_files ?? '∞'} Drive
              </Text>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => router.push('/login' as any)}
            style={[styles.localLoginBtn, { backgroundColor: accent.primary }]}
          >
            <LogIn size={15} color="#FFFFFF" />
            <Text style={styles.localLoginBtnText}>Iniciar sesión para activar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Cabecera flat del plan */}
      <View style={[styles.planBanner, { backgroundColor: flatSurface }]}>
        <View style={styles.planTopRow}>
          <View style={styles.planLeftRow}>
            <View
              style={[
                styles.planIconBox,
                { backgroundColor: `${accent.primary}1A` },
              ]}
            >
              <Crown size={18} color={accent.primary as any} />
            </View>

            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.planTitleRow}>
                <Text style={[styles.planTitle, { color: colors.textPrimary }]}>
                  {isPremium ? 'Index Pro' : 'Index Free'}
                </Text>
              </View>
              <Text style={[styles.planSub, { color: colors.textSecondary }]} numberOfLines={1}>
                {statusLabel}
                {endDateIso ? ` · ${new Date(endDateIso).toLocaleDateString()}` : ''}
              </Text>
            </View>
          </View>

          <View style={styles.planActionsRow}>
            {!isPremium ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => router.push('/upgrade' as any)}
                style={[styles.upgradeBtn, { backgroundColor: accent.primary }]}
              >
                <Sparkles size={12} color="#FFFFFF" />
                <Text style={styles.upgradeBtnText}>Mejorar</Text>
              </TouchableOpacity>
            ) : subscription.provider === 'polar' ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => void PolarBillingService.openCustomerPortal()}
                style={[styles.upgradeBtn, { backgroundColor: pillSurface }]}
              >
                <Text style={[styles.upgradeBtnText, { color: colors.textPrimary }]}>
                  Administrar
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => void refresh()}
              disabled={loading}
              activeOpacity={0.7}
              style={[styles.refreshBtn, { backgroundColor: pillSurface }]}
              accessibilityLabel="Actualizar consumo"
            >
              {loading ? (
                <ActivityIndicator size="small" color={accent.primary} />
              ) : (
                <RefreshCw size={14} color={colors.textSecondary as any} />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Aviso de modo sin conexión (caché local) */}
      {isOfflineFallback && (
        <View style={[styles.offlineBanner, { backgroundColor: flatSurface }]}>
          <CloudOff size={14} color={colors.textMuted as any} />
          <Text style={[styles.offlineText, { color: colors.textSecondary }]} numberOfLines={1}>
            Sin conexión · Mostrando último consumo guardado
            {lastUpdatedAt
              ? ` (${new Date(lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
              : ''}
          </Text>
        </View>
      )}

      {/* Aviso de cuota excedida */}
      {storageUsed > usage.storage.quota_bytes && (
        <View style={styles.warningBox}>
          <AlertTriangle size={15} color="#F59E0B" />
          <Text style={styles.warningText}>
            Almacenamiento sobre cuota ({formatBytesMiB(storageUsed)} /{' '}
            {formatBytesMiB(usage.storage.quota_bytes)}). Tus archivos siguen en solo lectura;
            libera espacio o reactiva Pro.
          </Text>
        </View>
      )}

      {/* Bloque destacado de IA (ancho completo) */}
      <FlatUsageTile
        fullWidth
        icon={<Sparkles size={15} color="#8B5CF6" />}
        iconBg={isDark ? 'rgba(139, 92, 246, 0.18)' : 'rgba(139, 92, 246, 0.12)'}
        accentColor="#8B5CF6"
        label="Créditos de IA hoy"
        usedLabel={`${usage.ai.daily_used}`}
        limitLabel={`${usage.ai.daily_limit}`}
        percent={aiDailyPct}
        sublabel={`Mes: ${usage.ai.monthly_used}/${usage.ai.monthly_limit} (${Math.round(aiMonthlyPct)}%) · Multimodal: ${usage.ai.multimodal_used}/${usage.ai.multimodal_limit ?? '∞'} · Reinicio: ${usage.ai.reset_date}`}
      />

      {isPremium ? (
        <>
          {/* En Pro: enfoque total en espacio en la nube + nota compacta de ilimitados */}
          <FlatUsageTile
            fullWidth
            icon={<Cloud size={15} color="#3B82F6" />}
            iconBg={isDark ? 'rgba(59, 130, 246, 0.18)' : 'rgba(59, 130, 246, 0.12)'}
            accentColor="#3B82F6"
            label="Almacenamiento en la nube"
            usedLabel={formatBytesMiB(storageUsed)}
            limitLabel={formatBytesMiB(usage.storage.quota_bytes)}
            percent={storagePct}
            sublabel={`Máximo por archivo: ${formatBytesMiB(usage.storage.max_file_bytes)}`}
          />

          <View style={[styles.proUnlimitedStrip, { backgroundColor: flatSurface }]}>
            <CheckCircle2 size={14} color="#10B981" />
            <Text style={[styles.proUnlimitedText, { color: colors.textSecondary }]}>
              Google Drive, compartidos y plantillas ilimitados en tu plan Pro
            </Text>
          </View>
        </>
      ) : (
        /* En Free: grilla simétrica 2×2 con acceso al detalle de Drive y Compartidos */
        <View style={styles.grid}>
          <FlatUsageTile
            icon={<Cloud size={15} color="#3B82F6" />}
            iconBg={isDark ? 'rgba(59, 130, 246, 0.18)' : 'rgba(59, 130, 246, 0.12)'}
            accentColor="#3B82F6"
            label="Nube"
            usedLabel={formatBytesMiB(storageUsed)}
            limitLabel={formatBytesMiB(usage.storage.quota_bytes)}
            percent={storagePct}
            sublabel={`Máx/archivo: ${formatBytesMiB(usage.storage.max_file_bytes)}`}
          />

          <FlatUsageTile
            icon={<HardDrive size={15} color="#10B981" />}
            iconBg={isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.12)'}
            accentColor="#10B981"
            label="Google Drive"
            usedLabel={`${usage.drive.attached_files}`}
            limitLabel={usage.drive.max_files === null ? 'Ilimitado' : `${usage.drive.max_files}`}
            percent={drivePct}
            sublabel="Toca para ver notas"
            onPress={() => setDetailKind('drive')}
          />

          <FlatUsageTile
            icon={<Share2 size={15} color="#F59E0B" />}
            iconBg={isDark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(245, 158, 11, 0.12)'}
            accentColor="#F59E0B"
            label="Compartidos"
            usedLabel={`${usage.collaboration.active_shared_resources}`}
            limitLabel={
              usage.collaboration.max_shared_resources === null
                ? 'Ilimitado'
                : `${usage.collaboration.max_shared_resources}`
            }
            percent={collabPct}
            sublabel="Toca para ver elementos"
            onPress={() => setDetailKind('shared')}
          />

          <FlatUsageTile
            icon={<LayoutTemplate size={15} color="#EC4899" />}
            iconBg={isDark ? 'rgba(236, 72, 153, 0.18)' : 'rgba(236, 72, 153, 0.12)'}
            accentColor="#EC4899"
            label="Plantillas"
            usedLabel={`${usage.templates.saved_count}`}
            limitLabel={
              usage.templates.max_saved_templates === null
                ? 'Ilimitado'
                : `${usage.templates.max_saved_templates}`
            }
            percent={templatesPct}
            sublabel="Guardadas en cuenta"
          />
        </View>
      )}

      <QuotaDetailModal kind={detailKind} onClose={() => setDetailKind(null)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  planBanner: {
    borderRadius: 16,
    padding: 13,
  },
  planTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  planLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
  },
  planIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  planTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  planSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  planActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  upgradeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  upgradeBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    padding: 12,
    borderRadius: 13,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16.5,
    color: '#F59E0B',
    fontWeight: '500',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tileCard: {
    borderRadius: 15,
    padding: 12,
    gap: 6,
  },
  tileFull: {
    width: '100%',
  },
  tileHalf: {
    width: '48.4%',
    flexGrow: 1,
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  tileTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  proUnlimitedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  proUnlimitedText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '500',
  },
  tileIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctPill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  pctPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  tileLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  tileValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  tileUsed: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  tileLimit: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  track: {
    height: 5.5,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 2,
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
  tileSublabel: {
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 1,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
  },
  offlineText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '500',
  },
  localCard: {
    borderRadius: 16,
    padding: 14,
    gap: 11,
  },
  localHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  localDesc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  localHighlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  localChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  localChipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  localLoginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 2,
  },
  localLoginBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
