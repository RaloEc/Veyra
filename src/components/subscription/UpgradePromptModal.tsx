import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Check, Crown, Sparkles, X } from '@tamagui/lucide-icons';
import { useVeyraTheme } from '../../theme/useVeyraTheme';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { VeyraButton } from '../ui/VeyraButton';
import { toast } from '../../lib/toast';

const PRO_HIGHLIGHTS = [
  '400 créditos diarios de IA, edición completa de notas y multimodal sin tope mensual',
  '300 MiB en la nube + adjuntos de Google Drive ilimitados',
  'Recursos compartidos ilimitados y hasta 50 colaboradores por elemento',
  'Todos los colores de acento, PDF limpio sin marca y Pomodoro Sync',
];

export const UpgradePromptModal: React.FC = () => {
  const router = useRouter();
  const { colors, isDark } = useVeyraTheme();
  const visible = useSubscriptionStore((s) => s.upgradeModalVisible);
  const options = useSubscriptionStore((s) => s.upgradeModalOptions);
  const closeUpgradeModal = useSubscriptionStore((s) => s.closeUpgradeModal);
  const trackAnalyticsEvent = useSubscriptionStore((s) => s.trackAnalyticsEvent);

  const [betaRequested, setBetaRequested] = useState(false);

  useEffect(() => {
    if (visible) {
      setBetaRequested(false);
    }
  }, [visible]);

  const title = options.title || 'Desbloquea Veyra Pro';
  const description =
    options.description ||
    'Pasa a Veyra Pro para ampliar tus cuotas diarias, desbloquear personalización y trabajar sin límites.';

  const handleRequestBeta = () => {
    setBetaRequested(true);
    trackAnalyticsEvent('trial_started', options.feature || 'beta_waitlist', {
      source: 'mobile_upgrade_modal',
    });
    toast.success('Solicitud de acceso beta registrada', {
      description: 'Te avisaremos en cuanto Veyra Pro esté disponible.',
    });
  };

  const handleViewPlans = () => {
    closeUpgradeModal();
    router.push('/upgrade' as any);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={closeUpgradeModal}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={closeUpgradeModal}>
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderSubtle,
            },
          ]}
          onPress={() => {}}
        >
          {/* Header */}
          <View
            style={[
              styles.header,
              {
                borderBottomColor: colors.borderSubtle,
                backgroundColor: isDark
                  ? 'rgba(245, 158, 11, 0.08)'
                  : 'rgba(245, 158, 11, 0.06)',
              },
            ]}
          >
            <View style={styles.headerLeft}>
              <View style={styles.iconWrap}>
                <Crown size={20} color="#F59E0B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
                  {title}
                </Text>
                {!!options.usageLabel && (
                  <Text style={styles.usageLabel}>Uso actual: {options.usageLabel}</Text>
                )}
              </View>
            </View>

            <TouchableOpacity
              onPress={closeUpgradeModal}
              hitSlop={10}
              style={styles.closeBtn}
              accessibilityLabel="Cerrar"
            >
              <X size={18} color={colors.textMuted as any} />
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View style={styles.body}>
            <Text style={[styles.description, { color: colors.textSecondary }]}>
              {description}
            </Text>

            <View
              style={[
                styles.highlightsBox,
                {
                  backgroundColor: isDark
                    ? 'rgba(255,255,255,0.03)'
                    : 'rgba(15,23,42,0.03)',
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              <View style={styles.highlightsHeader}>
                <Sparkles size={13} color="#F59E0B" />
                <Text style={[styles.highlightsTitle, { color: colors.textMuted }]}>
                  INCLUYE CON VEYRA PRO
                </Text>
              </View>

              {PRO_HIGHLIGHTS.map((item) => (
                <View key={item} style={styles.highlightRow}>
                  <View style={styles.checkWrap}>
                    <Check size={11} color="#10B981" />
                  </View>
                  <Text style={[styles.highlightText, { color: colors.textPrimary }]}>
                    {item}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.actions}>
              <VeyraButton
                variant="primary"
                size="md"
                fullWidth
                iconLeft={<Crown size={15} color="#FFFFFF" />}
                label={
                  betaRequested
                    ? 'Solicitud enviada'
                    : 'Próximamente · Solicitar acceso beta'
                }
                disabled={betaRequested}
                onPress={handleRequestBeta}
              />
              <View style={styles.secondaryRow}>
                <VeyraButton
                  variant="secondary"
                  size="sm"
                  label="Ver planes"
                  onPress={handleViewPlans}
                  style={{ flex: 1 }}
                />
                <VeyraButton
                  variant="ghost"
                  size="sm"
                  label="Seguir en Free"
                  onPress={closeUpgradeModal}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  usageLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#F59E0B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    padding: 18,
    gap: 14,
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
  },
  highlightsBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  highlightsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  highlightsTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  checkWrap: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  highlightText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  actions: {
    gap: 8,
    marginTop: 2,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
