import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    Switch,
    Platform,
    Alert,
    Modal,
    Vibration,
    BackHandler,
    AppState,
    TextInput,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { toast } from '../src/lib/toast';
import {
    Bell,
    Moon,
    Sun,
    Globe,
    Volume2,
    Zap,
    Clock,
    AlertOctagon,
    ChevronRight,
    Cloud,
    RefreshCw,
    Check,
    ChevronLeft,
    Sparkles,
    ShieldAlert,
    Shield,
    Smartphone,
    FileText,
    Layers,
    GraduationCap,
    Eye,
    Folder,
    Vibrate,
    Plus,
    X,
    SlidersHorizontal,
    User,
    Link2,
    Lock,
    Monitor,
    Trash2,
} from '@tamagui/lucide-icons';
import Constants from 'expo-constants';

import { useStore } from '../src/store/useStore';
import { getSoundName } from '../src/constants/sounds';
import { ACCENT_OPTIONS, isAccentThemePro } from '../src/theme/accentColors';
import { useVeyraTheme } from '../src/theme/useVeyraTheme';
import { VeyraIconButton } from '../src/components/ui/VeyraIconButton';
import { KuralyLogo } from '../src/components/ui/KuralyLogo';
import { AlarmPermissionsModal } from '../src/components/settings/AlarmPermissionsModal';
import { GoogleDriveIntegrationsCard } from '../src/components/settings/GoogleDriveIntegrationsCard';
import { ProBadge } from '../src/components/subscription/ProBadge';
import { useSubscriptionStore } from '../src/store/useSubscriptionStore';
import { NotificationService } from '../src/services/notificationService';
import { VeyraAlarm } from '../src/services/veyraAlarm';
import {
    DEFAULT_ESCALATION_DELAY_MINUTES,
    ESCALATION_DELAY_OPTIONS_MINUTES,
    getCachedEscalationDelayMinutes,
    loadEscalationDelayMinutes,
    setStoredEscalationDelayMinutes,
} from '../src/utils/reminderEscalation';
import { ActiveWidgetsMap, WidgetService } from '../src/services/widgetService';
import { WidgetPreviewCard, WidgetPreviewType } from '../src/components/widgets/WidgetPreviewCard';
import { updateTodayWidget } from '../src/widgets/widgetUpdater';
import { useNotesStore } from '../src/store/useNotesStore';
import { useFoldersStore } from '../src/store/useFoldersStore';
import { DeviceService, ConnectedDevice } from '../src/services/deviceService';

type SettingsSection = 'main' | 'notifications' | 'appearance' | 'widgets' | 'cloud' | 'integrations' | 'legal';

export default function SettingsScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<{ section?: string }>();
    const { t } = useTranslation();

    const initialSection: SettingsSection =
        params.section && params.section !== 'plan'
            ? (params.section as SettingsSection)
            : 'main';
    const [currentSection, setCurrentSection] = useState<SettingsSection>(initialSection);
    const [showAlarmPermissionsModal, setShowAlarmPermissionsModal] = useState(false);
    const [showAlarmWarrantyBanner, setShowAlarmWarrantyBanner] = useState(false);
    const [showAddWidgetModal, setShowAddWidgetModal] = useState(false);
    const [showNotesFilterModal, setShowNotesFilterModal] = useState(false);
    const [notesFilterSearch, setNotesFilterSearch] = useState('');
    const [connectedDevices, setConnectedDevices] = useState<ConnectedDevice[]>([]);
    const [loadingDevices, setLoadingDevices] = useState(false);
    const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
    const [selectedDevice, setSelectedDevice] = useState<ConnectedDevice | null>(null);
    const [previewWidgetType, setPreviewWidgetType] = useState<WidgetPreviewType>('today');
    const [activeWidgets, setActiveWidgets] = useState<ActiveWidgetsMap>({
        today: 0,
        notes: 0,
        quick: 0,
        schedule: 0,
    });

    const checkAlarmPermissionsStatus = useCallback(async () => {
        if (Platform.OS !== 'android') {
            setShowAlarmWarrantyBanner(false);
            return;
        }
        try {
            const [diag, critical, batteryIgnored] = await Promise.all([
                NotificationService.getDiagnosticInfo(),
                NotificationService.checkCriticalAlarmPermissions(),
                VeyraAlarm.isIgnoringBatteryOptimizations(),
            ]);
            const allCompleted =
                Boolean(diag?.permissionsGranted) &&
                Boolean(critical?.canExact) &&
                Boolean(critical?.canFullScreen) &&
                Boolean(batteryIgnored);
            setShowAlarmWarrantyBanner(!allCompleted);
        } catch {
            // Si falla la comprobación, mantener visible por seguridad
            setShowAlarmWarrantyBanner(true);
        }
    }, []);

    const refreshActiveWidgets = useCallback(async () => {
        if (Platform.OS !== 'android') return;
        const active = await WidgetService.getActiveWidgets();
        setActiveWidgets(active);
    }, []);

    useEffect(() => {
        void checkAlarmPermissionsStatus();
        void refreshActiveWidgets();
        if (Platform.OS !== 'android') return;
        const sub = AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') {
                void checkAlarmPermissionsStatus();
                void refreshActiveWidgets();
            }
        });
        return () => sub.remove();
    }, [checkAlarmPermissionsStatus, refreshActiveWidgets]);
    const [escalationDelayMin, setEscalationDelayMin] = useState<number>(() =>
        getCachedEscalationDelayMinutes()
    );
    const subscriptionIsPremium = useSubscriptionStore((s) => s.isPremium);
    const openUpgradeModal = useSubscriptionStore((s) => s.openUpgradeModal);

    useEffect(() => {
        void loadEscalationDelayMinutes().then((mins) => setEscalationDelayMin(mins));
    }, []);

    const notes = useNotesStore(state => state.notes);
    const folders = useFoldersStore(state => state.folders);
    const [notesWidgetFilter, setNotesWidgetFilterState] = useState<{ mode: string; folderId?: string; noteId?: string }>({ mode: 'all' });

    useEffect(() => {
        if (Platform.OS === 'android') {
            WidgetService.getNotesWidgetFilter().then(f => {
                if (f) setNotesWidgetFilterState(f);
            }).catch(() => {});
        }
    }, []);

    useEffect(() => {
        if (currentSection === 'widgets' && Platform.OS === 'android') {
            void refreshActiveWidgets();
        }
    }, [currentSection, refreshActiveWidgets]);

    const loadConnectedDevices = useCallback(async () => {
        if (!session?.user?.id) {
            setConnectedDevices([]);
            return;
        }
        setLoadingDevices(true);
        try {
            const list = await DeviceService.fetchConnectedDevices(session.user.id);
            setConnectedDevices(list);
        } finally {
            setLoadingDevices(false);
        }
    }, [session?.user?.id]);

    useEffect(() => {
        if (currentSection === 'cloud' && session?.user?.id) {
            void loadConnectedDevices();
        }
    }, [currentSection, session?.user?.id, loadConnectedDevices]);

    const handleRemoveDevice = (device: ConnectedDevice) => {
        Alert.alert(
            language === 'es' ? 'Desvincular dispositivo' : 'Unlink device',
            language === 'es'
                ? `¿Quieres cerrar la sesión en "${device.name}"?`
                : `Sign out of "${device.name}"?`,
            [
                { text: language === 'es' ? 'Cancelar' : 'Cancel', style: 'cancel' },
                {
                    text: language === 'es' ? 'Desvincular' : 'Unlink',
                    style: 'destructive',
                    onPress: async () => {
                        setRemovingDeviceId(device.id);
                        const res = await DeviceService.removeDevice(device, session?.user?.id);
                        setRemovingDeviceId(null);
                        if (res.success) {
                            setConnectedDevices((prev) => prev.filter((d) => d.id !== device.id));
                            toast.success(
                                language === 'es' ? 'Dispositivo desvinculado' : 'Device unlinked'
                            );
                        } else {
                            toast.error(
                                res.error ||
                                    (language === 'es'
                                        ? 'No se pudo desvincular'
                                        : 'Could not unlink device')
                            );
                        }
                    },
                },
            ]
        );
    };

    // Manejar el botón "Atrás" físico de Android para volver al Hub principal
    useEffect(() => {
        const onBackPress = () => {
            if (currentSection !== 'main') {
                setCurrentSection('main');
                return true;
            }
            return false;
        };
        const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
        return () => sub.remove();
    }, [currentSection]);

    const {
        theme,
        setTheme,
        amoledEnabled,
        setAmoledEnabled,
        defaultControlLevel,
        setDefaultControlLevel,
        soundSettings,
        language,
        setLanguage,
        cloudSyncEnabled,
        setCloudSyncEnabled,
        isSyncing,
        lastSyncTime,
        triggerSync,
        session,
        userName,
        userEmail,
        isPremium,
        accentTheme,
        setAccentTheme,
        widgetTextScale,
        setWidgetTextScale,
        widgetHighContrast,
        setWidgetHighContrast,
        widgetGlassmorphic,
        setWidgetGlassmorphic,
        widgetFrostedGlass,
        setWidgetFrostedGlass,
        vibrationEnabled,
        setVibrationEnabled,
        notePageFormat,
        setNotePageFormat,
        notePaperMode,
        setNotePaperMode,
    } = useStore();

    const TEXT_SCALE_OPTIONS = [
        { scale: 0.85, key: 'compact', pct: '85%' },
        { scale: 1.0, key: 'normal', pct: '100%' },
        { scale: 1.15, key: 'large', pct: '115%' },
        { scale: 1.30, key: 'extra', pct: '130%' },
    ] as const;

    const [notificationsEnabled, setNotificationsEnabled] = useState(true);
    const [soundEnabled, setSoundEnabled] = useState(true);

    const { colors, typography, accent, isDark, isAmoled } = useVeyraTheme();
    const insets = useSafeAreaInsets();

    const controlLevels = [
        { value: 'normal', label: t('settings.normal', 'Normal'), color: isDark ? '#34D399' : '#059669', badgeBg: isDark ? 'rgba(52, 211, 153, 0.15)' : 'rgba(5, 150, 105, 0.10)' },
        { value: 'critical', label: t('settings.critical', 'Crítico'), color: isDark ? '#FB7185' : '#E11D48', badgeBg: isDark ? 'rgba(251, 113, 133, 0.15)' : 'rgba(225, 29, 72, 0.10)' },
    ];

    const WIDGET_OPTIONS: Array<{
        key: WidgetPreviewType;
        title: string;
        subtitle: string;
        icon: any;
        color: string;
        action: () => Promise<boolean>;
    }> = [
        {
            key: 'today',
            title: language === 'es' ? 'Widget "Hoy"' : '"Today" Widget',
            subtitle: language === 'es' ? 'Agenda, tareas urgentes y eventos próximos' : 'Agenda, urgent tasks & next events',
            icon: Sparkles,
            color: accent.primary,
            action: WidgetService.requestPin,
        },
        {
            key: 'notes',
            title: language === 'es' ? 'Widget "Notas"' : '"Notes" Widget',
            subtitle: language === 'es' ? 'Acceso rápido y notas fijadas' : 'Quick access & pinned notes',
            icon: FileText,
            color: '#8B5CF6',
            action: WidgetService.requestPinNotes,
        },
        {
            key: 'quick',
            title: language === 'es' ? 'Widget "Acciones Rápidas"' : '"Quick Actions" Widget',
            subtitle: language === 'es' ? 'Crear tarea, nota o evento en 1 toque' : 'Create task, note or event in 1 tap',
            icon: Zap,
            color: '#F59E0B',
            action: WidgetService.requestPinQuick,
        },
        {
            key: 'schedule',
            title: language === 'es' ? 'Widget "Horario de Clases"' : '"Class Schedule" Widget',
            subtitle: language === 'es' ? 'Clases y materias programadas del día' : "Today's scheduled classes",
            icon: GraduationCap,
            color: '#3B82F6',
            action: WidgetService.requestPinSchedule,
        },
    ];

    const handleAddWidget = async (widget: typeof WIDGET_OPTIONS[0]) => {
        setShowAddWidgetModal(false);
        const success = await widget.action();
        if (success) {
            toast.info(widget.title, {
                description:
                    language === 'es'
                        ? 'Confirma el anclaje en el diálogo del sistema para colocar el widget en tu inicio.'
                        : 'Confirm the system prompt to place the widget on your home screen.',
            });
            setTimeout(() => {
                void refreshActiveWidgets();
            }, 900);
        } else {
            Alert.alert(
                widget.title,
                language === 'es'
                    ? 'Tu launcher actual no permite añadir widgets automáticamente desde la app.\n\nPara añadirlo manualmente:\n1. Mantén pulsado un espacio vacío en tu pantalla de inicio.\n2. Toca "Widgets".\n3. Busca Veyra / Index y arrastra el widget.'
                    : 'Your current launcher does not support automatic widget pinning.\n\nTo add it manually:\n1. Long-press an empty space on your home screen.\n2. Tap "Widgets".\n3. Find Veyra / Index and drag the widget.'
            );
        }
    };

    const handleBack = () => {
        if (currentSection !== 'main') {
            setCurrentSection('main');
        } else {
            router.back();
        }
    };

    const getHeaderTitle = () => {
        switch (currentSection) {
            case 'notifications':
                return t('settings.notifications', 'Notificaciones y Alertas');
            case 'appearance':
                return t('settings.general', 'Apariencia y Tema');
            case 'widgets':
                return language === 'es' ? 'Widgets de Inicio' : 'Home Widgets';
            case 'cloud':
                return t('settings.cloud_sync', 'Nube y Cuenta');
            case 'integrations':
                return language === 'es' ? 'Integraciones' : 'Integrations';
            case 'legal':
                return language === 'es' ? 'Información y Legal' : 'Legal & Info';
            default:
                return t('settings.title', 'Ajustes');
        }
    };

    const cardBgStyle = {
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.035)',
    };

    return (
        <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top', 'right', 'left']}>
            {/* Header de navegación contextual flat */}
            <View style={styles.navHeader}>
                <VeyraIconButton
                    variant="ghost"
                    size="sm"
                    icon={<ChevronLeft size={22} color={colors.textPrimary} />}
                    onPress={handleBack}
                />
                <Text style={[styles.navHeaderTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {getHeaderTitle()}
                </Text>
            </View>

            <ScrollView
                contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 48 }]}
                showsVerticalScrollIndicator={false}
            >

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 1. HUB PRINCIPAL DE AJUSTES                                    */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'main' && (
                    <>
                        {/* Garantía de Alarma y Pantalla de Bloqueo (Android — solo si hay pasos pendientes) */}
                        {Platform.OS === 'android' && showAlarmWarrantyBanner && (
                            <TouchableOpacity
                                onPress={() => setShowAlarmPermissionsModal(true)}
                                activeOpacity={0.8}
                                style={[
                                    styles.warrantyBanner,
                                    {
                                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.09)' : 'rgba(239, 68, 68, 0.06)',
                                    },
                                ]}
                            >
                                <View style={[styles.warrantyIconCircle, { backgroundColor: 'rgba(239, 68, 68, 0.14)' }]}>
                                    <ShieldAlert size={19} color="#EF4444" strokeWidth={2.3} />
                                </View>
                                <View style={styles.warrantyTextCol}>
                                    <View style={styles.warrantyTitleRow}>
                                        <Text style={[styles.warrantyTitle, { color: isDark ? '#F87171' : '#DC2626' }]}>
                                            {t('settings.alarm_warranty', 'Garantía de Alarma')}
                                        </Text>
                                        <View style={styles.warrantyLiveBadge}>
                                            <Text style={styles.warrantyLiveText}>
                                                {language === 'es' ? 'PENDIENTE' : 'PENDING'}
                                            </Text>
                                        </View>
                                    </View>
                                    <Text style={[styles.warrantyDesc, { color: colors.textSecondary }]}>
                                        {t('settings.alarm_warranty_desc', 'Verifica permisos para que ninguna alarma se detenga sobre la pantalla de bloqueo')}
                                    </Text>
                                </View>
                                <ChevronRight size={17} color={isDark ? '#F87171' : '#DC2626'} />
                            </TouchableOpacity>
                        )}

                        {/* Tarjeta de Cuenta / Perfil */}
                        <View style={[styles.groupCard, cardBgStyle]}>
                            <ModernSettingsRow
                                icon={User}
                                iconColor={accent.primary}
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.16)' : 'rgba(59, 130, 246, 0.11)'}
                                title={session ? (userName || session.user?.email || (language === 'es' ? 'Mi Perfil' : 'My Profile')) : (language === 'es' ? 'Iniciar Sesión / Cuenta' : 'Sign In / Account')}
                                description={session ? (isPremium ? (language === 'es' ? 'Plan Premium Activo' : 'Premium Active') : (language === 'es' ? 'Plan Gratuito' : 'Free Plan')) : (language === 'es' ? 'Crea una cuenta para sincronizar tus notas y tareas' : 'Create an account to sync notes and tasks')}
                                value={session ? (isPremium ? 'PRO' : (language === 'es' ? 'Gratis' : 'Free')) : (language === 'es' ? 'Conectar' : 'Connect')}
                                isLink
                                onPress={() => {
                                    if (session) {
                                        router.push('/profile' as any);
                                    } else {
                                        router.push('/login' as any);
                                    }
                                }}
                            />
                        </View>

                        {/* SECCIÓN: PREFERENCIAS PRINCIPALES */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'PREFERENCIAS PRINCIPALES' : 'CORE PREFERENCES'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            {/* Notificaciones y Alertas */}
                            <ModernSettingsRow
                                icon={Bell}
                                iconColor="#3B82F6"
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                title={t('settings.notifications', 'Notificaciones y Alertas')}
                                description={language === 'es' ? 'Tonos, vibración y niveles de control' : 'Ringtones, vibration & urgency levels'}
                                value={notificationsEnabled ? (soundEnabled ? (language === 'es' ? 'Activo' : 'Active') : (language === 'es' ? 'Silencio' : 'Silent')) : (language === 'es' ? 'Desactivado' : 'Off')}
                                isLink
                                onPress={() => setCurrentSection('notifications')}
                            />

                            <RowDivider />
                            {/* Apariencia y Tema */}
                            <ModernSettingsRow
                                icon={Sparkles}
                                iconColor="#EC4899"
                                iconBg={isDark ? 'rgba(236, 72, 153, 0.15)' : 'rgba(236, 72, 153, 0.10)'}
                                title={t('settings.general', 'Apariencia y Tema')}
                                description={language === 'es' ? 'Modo oscuro/claro, color de acento e idioma' : 'Dark/light mode, accent color & language'}
                                value={`${theme === 'system' ? 'Auto' : theme === 'dark' ? (language === 'es' ? 'Oscuro' : 'Dark') : (language === 'es' ? 'Claro' : 'Light')}${isAmoled ? ' (AMOLED)' : ''} · ${t(`settings.accent_${accentTheme}`, accentTheme)}`}
                                isLink
                                onPress={() => setCurrentSection('appearance')}
                            />

                            {/* Widgets de Inicio (Android) */}
                            {Platform.OS === 'android' && (
                                <>
                                    <RowDivider />
                                    <ModernSettingsRow
                                        icon={Layers}
                                        iconColor="#06B6D4"
                                        iconBg={isDark ? 'rgba(6, 182, 212, 0.15)' : 'rgba(6, 182, 212, 0.10)'}
                                        title={language === 'es' ? 'Widgets de Inicio' : 'Home Widgets'}
                                        description={language === 'es' ? 'Añadir al launcher, estilos y accesibilidad' : 'Launcher widgets, styles & scaling'}
                                        value={widgetFrostedGlass ? (language === 'es' ? 'Esmerilado' : 'Frosted') : widgetGlassmorphic ? (language === 'es' ? 'Cristal' : 'Glass') : (language === 'es' ? 'Estándar' : 'Standard')}
                                        isLink
                                        onPress={() => setCurrentSection('widgets')}
                                    />
                                </>
                            )}
                        </View>

                        {/* SECCIÓN: NUBE Y RESPALDO */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'DATOS Y SINCRONIZACIÓN' : 'DATA & SYNC'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            <ModernSettingsRow
                                icon={Cloud}
                                iconColor="#0EA5E9"
                                iconBg={isDark ? 'rgba(14, 165, 233, 0.15)' : 'rgba(14, 165, 233, 0.10)'}
                                title={t('settings.cloud_sync', 'Nube y Cuenta')}
                                description={session ? (language === 'es' ? 'Copia de seguridad en tiempo real' : 'Real-time backup') : (language === 'es' ? 'Inicia sesión para sincronizar tus datos' : 'Log in to sync your data')}
                                value={session ? (cloudSyncEnabled ? (language === 'es' ? 'Sincronizado' : 'Synced') : (language === 'es' ? 'Pausado' : 'Paused')) : (language === 'es' ? 'Invitado' : 'Guest')}
                                isLink
                                onPress={() => setCurrentSection('cloud')}
                            />

                            <RowDivider />
                            <ModernSettingsRow
                                icon={Link2}
                                iconColor="#10B981"
                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                title={language === 'es' ? 'Integraciones' : 'Integrations'}
                                description={language === 'es' ? 'Conectar o desconectar Google Drive' : 'Connect or disconnect Google Drive'}
                                value="Google Drive"
                                isLink
                                onPress={() => setCurrentSection('integrations')}
                            />
                        </View>

                        {/* SECCIÓN: SISTEMA */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'SISTEMA' : 'SYSTEM'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            <ModernSettingsRow
                                icon={Shield}
                                iconColor="#10B981"
                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                title={language === 'es' ? 'Información y Legal' : 'Legal & Info'}
                                description={language === 'es' ? 'Políticas de privacidad y condiciones de uso' : 'Privacy policy & terms of service'}
                                value={`v${Constants.expoConfig?.version || '1.0.0'}`}
                                isLink
                                onPress={() => setCurrentSection('legal')}
                            />
                        </View>
                    </>
                )}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 2. SUB-PANTALLA: NOTIFICACIONES Y ALERTAS                     */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'notifications' && (
                    <>
                        <View style={[styles.groupCard, cardBgStyle]}>
                            {/* Switch Notificaciones del Sistema */}
                            <ModernSettingsRow
                                icon={Bell}
                                iconColor="#3B82F6"
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                title={t('settings.notifications_label', 'Notificaciones')}
                                description={language === 'es' ? 'Avisos en la barra de estado y pantalla' : 'Status bar & lock screen alerts'}
                                rightElement={
                                    <Switch
                                        value={notificationsEnabled}
                                        onValueChange={setNotificationsEnabled}
                                        trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                        thumbColor="#FFFFFF"
                                    />
                                }
                            />

                            {notificationsEnabled && (
                                <>
                                    <RowDivider />
                                    {/* Switch Sonido de Alerta */}
                                    <ModernSettingsRow
                                        icon={Volume2}
                                        iconColor="#8B5CF6"
                                        iconBg={isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)'}
                                        title={t('settings.sound', 'Sonidos de alerta')}
                                        description={language === 'es' ? 'Reproducir tonos audibles' : 'Play audio ringtones'}
                                        rightElement={
                                            <Switch
                                                value={soundEnabled}
                                                onValueChange={setSoundEnabled}
                                                trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                                thumbColor="#FFFFFF"
                                            />
                                        }
                                    />

                                    <RowDivider />
                                    {/* Switch Vibración Táctil */}
                                    <ModernSettingsRow
                                        icon={Vibrate}
                                        iconColor="#10B981"
                                        iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                        title={language === 'es' ? 'Vibración del teléfono' : 'Device vibration'}
                                        description={language === 'es' ? 'Vibración física en recordatorios y pantalla completa' : 'Hardware haptic vibration on alerts'}
                                        rightElement={
                                            <Switch
                                                value={vibrationEnabled ?? true}
                                                onValueChange={(val) => {
                                                    setVibrationEnabled(val);
                                                    if (val) {
                                                        try { Vibration.vibrate(25); } catch (_) {}
                                                    }
                                                }}
                                                trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                                thumbColor="#FFFFFF"
                                            />
                                        }
                                    />
                                </>
                            )}
                        </View>

                        {/* Nivel de Control Predeterminado */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'NIVEL DE URGENCIA POR DEFECTO' : 'DEFAULT URGENCY LEVEL'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            <View style={styles.inlineSelectorRow}>
                                <View style={styles.inlineSelectorHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(245, 158, 11, 0.10)' }]}>
                                        <SlidersHorizontal size={17} color="#F59E0B" />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                            {t('settings.control_level', 'Nivel de control predeterminado')}
                                        </Text>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {language === 'es' ? 'Intensidad al crear nuevos recordatorios' : 'Default urgency for new tasks'}
                                        </Text>
                                    </View>
                                </View>

                                <View style={[styles.levelSegmentsWrap, { backgroundColor: colors.surfaceElevated }]}>
                                    {controlLevels.map((lvl) => {
                                        const isSelected = defaultControlLevel === lvl.value;
                                        return (
                                            <TouchableOpacity
                                                key={lvl.value}
                                                onPress={() => setDefaultControlLevel(lvl.value as any)}
                                                activeOpacity={0.7}
                                                style={[
                                                    styles.levelSegmentBtn,
                                                    isSelected && {
                                                        backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                        borderColor: lvl.color,
                                                        shadowColor: '#000000',
                                                        shadowOpacity: 0.08,
                                                        shadowRadius: 3,
                                                        elevation: 2,
                                                    },
                                                ]}
                                            >
                                                <View style={[styles.levelDot, { backgroundColor: lvl.color }]} />
                                                <Text
                                                    style={[
                                                        styles.levelSegmentLabel,
                                                        {
                                                            color: isSelected ? colors.textPrimary : colors.textMuted,
                                                            fontWeight: isSelected ? '700' : '500',
                                                        },
                                                    ]}
                                                >
                                                    {lvl.label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>
                        </View>

                        {/* Tonos de Alerta por Nivel */}
                        {notificationsEnabled && soundEnabled && (
                            <>
                                <View style={styles.sectionHeaderWrap}>
                                    <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                        {language === 'es' ? 'TONOS AUDIBLES' : 'AUDIBLE RINGTONES'}
                                    </Text>
                                </View>

                                <View style={[styles.groupCard, cardBgStyle]}>
                                    <ModernSettingsRow
                                        icon={Bell}
                                        iconColor="#10B981"
                                        iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                        title={language === 'es' ? 'Tono: Normal' : 'Ringtone: Normal'}
                                        description={language === 'es' ? 'Para tareas estándar' : 'For standard tasks'}
                                        value={getSoundName(soundSettings.normal)}
                                        isLink
                                        onPress={() => router.push({ pathname: '/sounds', params: { level: 'normal' } })}
                                    />
                                    <RowDivider />
                                    <ModernSettingsRow
                                        icon={AlertOctagon}
                                        iconColor="#E11D48"
                                        iconBg={isDark ? 'rgba(225, 29, 72, 0.15)' : 'rgba(225, 29, 72, 0.10)'}
                                        title={language === 'es' ? 'Tono: Crítico' : 'Ringtone: Critical'}
                                        description={language === 'es' ? 'Alarma invasiva y persistente' : 'Invasive persistent alarm'}
                                        value={getSoundName(soundSettings.critical)}
                                        isLink
                                        onPress={() => router.push({ pathname: '/sounds', params: { level: 'critical' } })}
                                    />
                                </View>
                            </>
                        )}

                        {/* Escalación a colaboradores en recordatorios compartidos */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'ESCALACIÓN COMPARTIDA' : 'SHARED ESCALATION'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            <View style={styles.themeRowWrap}>
                                <View style={styles.themeRowHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(245, 158, 11, 0.10)' }]}>
                                        <Clock size={17} color="#F59E0B" />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                                {language === 'es' ? 'Margen de escalación' : 'Escalation grace delay'}
                                            </Text>
                                            {!subscriptionIsPremium && <ProBadge />}
                                        </View>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {language === 'es'
                                                ? 'Tiempo de espera en recordatorios compartidos con #importante o #urgente antes de alertar a colaboradores'
                                                : 'Grace window for shared reminders tagged #importante or #urgente before alerting collaborators'}
                                        </Text>
                                    </View>
                                </View>

                                <View style={[styles.levelSegmentsWrap, { backgroundColor: colors.surfaceElevated }]}>
                                    {ESCALATION_DELAY_OPTIONS_MINUTES.map((mins) => {
                                        const isLocked = !subscriptionIsPremium && mins !== DEFAULT_ESCALATION_DELAY_MINUTES;
                                        const active = (subscriptionIsPremium ? escalationDelayMin : DEFAULT_ESCALATION_DELAY_MINUTES) === mins;
                                        return (
                                            <TouchableOpacity
                                                key={mins}
                                                activeOpacity={0.7}
                                                onPress={() => {
                                                    if (isLocked) {
                                                        openUpgradeModal({
                                                            feature: 'escalation_custom',
                                                            title: 'Escalación configurable con Veyra Pro',
                                                            description:
                                                                'En Free el margen estándar es de 3 minutos. Con Veyra Pro puedes ajustar el tiempo de espera antes de alertar a colaboradores.',
                                                        });
                                                        return;
                                                    }
                                                    setEscalationDelayMin(mins);
                                                    void setStoredEscalationDelayMinutes(mins);
                                                }}
                                                style={[
                                                    styles.levelSegmentBtn,
                                                    active && {
                                                        backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                        borderColor: accent.primary,
                                                        shadowColor: '#000000',
                                                        shadowOpacity: 0.08,
                                                        shadowRadius: 3,
                                                        elevation: 2,
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.levelSegmentLabel,
                                                        {
                                                            color: active ? colors.textPrimary : colors.textMuted,
                                                            fontWeight: active ? '700' : '500',
                                                        },
                                                    ]}
                                                >
                                                    {mins}m
                                                </Text>
                                                {isLocked && <Lock size={11} color={colors.textMuted} />}
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>
                        </View>
                    </>
                )}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 3. SUB-PANTALLA: APARIENCIA Y TEMA                           */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'appearance' && (
                    <>
                        <View style={[styles.groupCard, cardBgStyle]}>
                            {/* Selector de Tema */}
                            <View style={styles.themeRowWrap}>
                                <View style={styles.themeRowHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)' }]}>
                                        {theme === 'system' ? (
                                            <Smartphone size={17} color="#3B82F6" />
                                        ) : isDark ? (
                                            <Moon size={17} color="#A78BFA" />
                                        ) : (
                                            <Sun size={17} color="#F59E0B" />
                                        )}
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                            {t('settings.theme', 'Tema de la App')}
                                        </Text>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {theme === 'system'
                                                ? `${t('settings.theme_system', 'Sistema')} (${isDark ? t('settings.theme_dark', 'Oscuro') : t('settings.theme_light', 'Claro')})`
                                                : theme === 'dark'
                                                ? t('settings.theme_dark', 'Oscuro')
                                                : t('settings.theme_light', 'Claro')}
                                        </Text>
                                    </View>
                                </View>

                                <View style={[styles.segmentedControl, { backgroundColor: colors.surfaceElevated }]}>
                                    {(['system', 'light', 'dark'] as const).map((tMode) => {
                                        const isSelected = theme === tMode;
                                        const label = tMode === 'system'
                                            ? t('settings.theme_system', 'Sistema')
                                            : tMode === 'light'
                                            ? t('settings.theme_light', 'Claro')
                                            : t('settings.theme_dark', 'Oscuro');
                                        return (
                                            <TouchableOpacity
                                                key={tMode}
                                                activeOpacity={0.7}
                                                onPress={() => setTheme(tMode)}
                                                style={[
                                                    styles.segmentButton,
                                                    isSelected && {
                                                        backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                        shadowColor: '#000000',
                                                        shadowOpacity: 0.08,
                                                        shadowRadius: 3,
                                                        elevation: 2,
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.segmentText,
                                                        {
                                                            color: isSelected ? colors.textPrimary : colors.textMuted,
                                                            fontWeight: isSelected ? '700' : '500',
                                                        },
                                                    ]}
                                                >
                                                    {label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            <RowDivider />

                            {/* Switch Negro puro (AMOLED) */}
                            <View style={styles.themeRowWrap}>
                                <View style={styles.themeRowHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? (isAmoled ? '#0D0D0D' : 'rgba(0, 0, 0, 0.40)') : 'rgba(0, 0, 0, 0.05)', borderColor: isAmoled ? colors.borderSubtle : 'transparent', borderWidth: isAmoled ? 1 : 0 }]}>
                                        <Moon size={17} color={isDark && amoledEnabled ? accent.primary : colors.textMuted} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.rowTitleText, { color: isDark ? colors.textPrimary : colors.textMuted }]}>
                                            Negro puro (AMOLED)
                                        </Text>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {!isDark
                                                ? 'Solo disponible en modo oscuro'
                                                : 'Ahorra batería en pantallas OLED'}
                                        </Text>
                                    </View>
                                    <Switch
                                        value={Boolean(amoledEnabled && isDark)}
                                        disabled={!isDark}
                                        onValueChange={(val) => setAmoledEnabled(val)}
                                        trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                        thumbColor="#FFFFFF"
                                    />
                                </View>
                            </View>

                            <RowDivider />

                            {/* Formato de Hoja en Notas */}
                            <View style={styles.themeRowWrap}>
                                <View style={styles.themeRowHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)' }]}>
                                        <FileText size={17} color={accent.primary as any} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                            {language === 'es' ? 'Formato de hoja en notas' : 'Note page format'}
                                        </Text>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {(notePageFormat ?? 'infinite') === 'a4'
                                                ? (language === 'es' ? 'Separación visual de hojas A4' : 'A4 sheet visual breaks')
                                                : (language === 'es' ? 'Lienzo continuo (Infinita)' : 'Continuous canvas (Infinite)')}
                                        </Text>
                                    </View>
                                </View>

                                <View style={[styles.segmentedControl, { backgroundColor: colors.surfaceElevated }]}>
                                    {(['infinite', 'a4'] as const).map((fmt) => {
                                        const isSelected = (notePageFormat ?? 'infinite') === fmt;
                                        const label = fmt === 'infinite'
                                            ? (language === 'es' ? 'Infinita' : 'Infinite')
                                            : (language === 'es' ? 'Hoja A4' : 'A4 Sheet');
                                        return (
                                            <TouchableOpacity
                                                key={fmt}
                                                activeOpacity={0.7}
                                                onPress={() => setNotePageFormat(fmt)}
                                                style={[
                                                    styles.segmentButton,
                                                    isSelected && {
                                                        backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                        shadowColor: '#000000',
                                                        shadowOpacity: 0.08,
                                                        shadowRadius: 3,
                                                        elevation: 2,
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.segmentText,
                                                        {
                                                            color: isSelected ? colors.textPrimary : colors.textMuted,
                                                            fontWeight: isSelected ? '700' : '500',
                                                        },
                                                    ]}
                                                >
                                                    {label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            {/* Papel en modo oscuro (A4) */}
                            {isDark && (
                                <>
                                    <RowDivider />
                                    <View style={styles.themeRowWrap}>
                                        <View style={styles.themeRowHeader}>
                                            <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.15)' : 'rgba(56, 189, 248, 0.10)' }]}>
                                                <Sun size={17} color="#38BDF8" />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                                    {language === 'es' ? 'Papel en modo oscuro (Vista infinita)' : 'Paper in dark mode (Infinite view)'}
                                                </Text>
                                                <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                                    {(notePaperMode ?? 'auto') === 'light'
                                                        ? (language === 'es' ? 'Lienzo blanco en vista infinita (A4 siempre es blanco)' : 'White sheet in infinite view (A4 is always white)')
                                                        : (language === 'es' ? 'Lienzo oscuro sincronizado con el tema (A4 siempre es blanco)' : 'Dark sheet matching theme (A4 is always white)')}
                                                </Text>
                                            </View>
                                        </View>

                                        <View style={[styles.segmentedControl, { backgroundColor: colors.surfaceElevated }]}>
                                            {(['auto', 'light'] as const).map((mode) => {
                                                const isSelected = (notePaperMode ?? 'auto') === mode;
                                                const label = mode === 'auto'
                                                    ? (language === 'es' ? 'Oscuro (Auto)' : 'Dark (Auto)')
                                                    : (language === 'es' ? 'Blanco (Impresión)' : 'White (Print)');
                                                return (
                                                    <TouchableOpacity
                                                        key={mode}
                                                        activeOpacity={0.7}
                                                        onPress={() => setNotePaperMode(mode)}
                                                        style={[
                                                            styles.segmentButton,
                                                            isSelected && {
                                                                backgroundColor: colors.surfaceCard,
                                                                shadowColor: '#000000',
                                                                shadowOpacity: 0.08,
                                                                shadowRadius: 3,
                                                                elevation: 2,
                                                            },
                                                        ]}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.segmentText,
                                                                {
                                                                    color: isSelected ? colors.textPrimary : colors.textMuted,
                                                                    fontWeight: isSelected ? '700' : '500',
                                                                },
                                                            ]}
                                                        >
                                                            {label}
                                                        </Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                </>
                            )}

                            <RowDivider />
                            {/* Paleta de Acento */}
                            <View style={styles.accentRowWrap}>
                                <View style={styles.accentRowHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(236, 72, 153, 0.15)' : 'rgba(236, 72, 153, 0.10)' }]}>
                                        <Sparkles size={17} color="#EC4899" />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                                {t('settings.accent_theme', 'Paleta de Acento')}
                                            </Text>
                                            {!subscriptionIsPremium && <ProBadge />}
                                        </View>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {t(`settings.accent_${accentTheme}`, accentTheme)}
                                        </Text>
                                    </View>
                                </View>

                                <View style={styles.accentsRow}>
                                    {ACCENT_OPTIONS.map(option => {
                                        const isActive = accentTheme === option.key;
                                        const isLocked = !subscriptionIsPremium && isAccentThemePro(option.key);
                                        const displayColor = isDark ? option.darkColor : option.lightColor;
                                        return (
                                            <TouchableOpacity
                                                key={option.key}
                                                onPress={() => {
                                                    if (isLocked) {
                                                        openUpgradeModal({
                                                            feature: 'accent_themes',
                                                            title: 'Colores de acento personalizados con Veyra Pro',
                                                            description:
                                                                'El plan Free incluye el color Teal por defecto. Desbloquea los 7 colores sincronizados en Web y Android con Veyra Pro.',
                                                        });
                                                        return;
                                                    }
                                                    setAccentTheme(option.key);
                                                }}
                                                activeOpacity={0.7}
                                                style={styles.accentItem}
                                            >
                                                <View
                                                    style={[
                                                        styles.accentCircle,
                                                        {
                                                            backgroundColor: displayColor,
                                                            borderColor: isDark ? '#FFFFFF' : '#0F172A',
                                                            borderWidth: isActive ? 2.5 : 0,
                                                            opacity: isLocked ? 0.8 : 1,
                                                            transform: isActive ? [{ scale: 1.1 }] : [{ scale: 1 }],
                                                        },
                                                    ]}
                                                >
                                                    {isActive ? (
                                                        <Check size={14} color="#FFFFFF" strokeWidth={3} />
                                                    ) : isLocked ? (
                                                        <Lock size={12} color="#FFFFFF" />
                                                    ) : null}
                                                </View>
                                                <Text
                                                    style={[
                                                        styles.accentLabel,
                                                        {
                                                            color: isActive ? displayColor : colors.textMuted,
                                                            fontWeight: isActive ? '800' : '600',
                                                            fontSize: 10,
                                                        },
                                                    ]}
                                                >
                                                    {t(`settings.accent_${option.key}`)}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            <RowDivider />
                            {/* Idioma */}
                            <ModernSettingsRow
                                icon={Globe}
                                iconColor="#10B981"
                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                title={t('settings.language', 'Idioma')}
                                value={language === 'es' ? t('settings.spanish', 'Español') : t('settings.english', 'Inglés')}
                                isLink
                                onPress={() => setLanguage(language === 'es' ? 'en' : 'es')}
                            />

                            <RowDivider />
                            {/* Formato de Hora */}
                            <ModernSettingsRow
                                icon={Clock}
                                iconColor="#3B82F6"
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                title={t('settings.time_format_label', 'Formato de hora')}
                                value={t('settings.hours_format', '24 horas')}
                            />
                        </View>
                    </>
                )}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 4. SUB-PANTALLA: WIDGETS DE INICIO                           */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'widgets' && Platform.OS === 'android' && (
                    <>
                        {/* WIDGETS ACTIVOS EN EL LAUNCHER */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'WIDGETS EN TU PANTALLA DE INICIO' : 'WIDGETS ON YOUR HOME SCREEN'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle, { padding: 14, gap: 10 }]}>
                            <View style={styles.activeWidgetsGrid}>
                                {WIDGET_OPTIONS.map((w) => {
                                    const count = activeWidgets[w.key] || 0;
                                    const isActive = count > 0;
                                    const WIcon = w.icon;
                                    return (
                                        <View
                                            key={w.key}
                                            style={[
                                                styles.activeWidgetChip,
                                                {
                                                    backgroundColor: isActive
                                                        ? (isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.10)')
                                                        : colors.surfaceElevated,
                                                    borderColor: isActive
                                                        ? (isDark ? 'rgba(16, 185, 129, 0.38)' : 'rgba(16, 185, 129, 0.30)')
                                                        : 'transparent',
                                                },
                                            ]}
                                        >
                                            <WIcon size={15} color={isActive ? '#10B981' : colors.textMuted} />
                                            <Text
                                                numberOfLines={1}
                                                style={[
                                                    styles.activeWidgetChipLabel,
                                                    { color: isActive ? colors.textPrimary : colors.textMuted },
                                                ]}
                                            >
                                                {w.key === 'today'
                                                    ? (language === 'es' ? 'Hoy' : 'Today')
                                                    : w.key === 'notes'
                                                    ? (language === 'es' ? 'Notas' : 'Notes')
                                                    : w.key === 'quick'
                                                    ? (language === 'es' ? 'Acciones' : 'Quick')
                                                    : (language === 'es' ? 'Horario' : 'Schedule')}
                                            </Text>
                                            <View
                                                style={[
                                                    styles.activeWidgetDot,
                                                    { backgroundColor: isActive ? '#10B981' : colors.textMuted },
                                                ]}
                                            />
                                            <Text
                                                style={{
                                                    fontSize: 11,
                                                    fontWeight: '700',
                                                    color: isActive ? '#10B981' : colors.textMuted,
                                                }}
                                            >
                                                {isActive
                                                    ? (count > 1 ? `${count}x` : (language === 'es' ? 'Activo' : 'Active'))
                                                    : (language === 'es' ? 'Inactivo' : 'Off')}
                                            </Text>
                                        </View>
                                    );
                                })}
                            </View>
                        </View>

                        {/* Fila Principal: Añadir Widget al Launcher */}
                        <View style={[styles.groupCard, cardBgStyle, { marginTop: 12 }]}>
                            <ModernSettingsRow
                                icon={Plus}
                                iconColor={accent.primary}
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                title={language === 'es' ? 'Añadir widget a la pantalla' : 'Add widget to home screen'}
                                description={language === 'es' ? 'Previsualiza y elige entre Hoy, Notas, Acciones o Horario' : 'Preview & choose from Today, Notes, Quick or Classes'}
                                isLink
                                onPress={() => setShowAddWidgetModal(true)}
                            />

                            <RowDivider />
                            {/* Filtro del widget de Notas */}
                            <ModernSettingsRow
                                icon={Folder}
                                iconColor="#8B5CF6"
                                iconBg={isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)'}
                                title={language === 'es' ? 'Filtro del widget de Notas' : 'Notes widget filter'}
                                value={
                                    notesWidgetFilter.mode === 'pinned'
                                        ? (language === 'es' ? 'Solo fijadas' : 'Pinned only')
                                        : notesWidgetFilter.mode === 'folder'
                                        ? (folders.find(f => f.id === notesWidgetFilter.folderId)?.name || (language === 'es' ? 'Carpeta' : 'Folder'))
                                        : notesWidgetFilter.mode === 'note'
                                        ? (notes.find(n => n.id === notesWidgetFilter.noteId)?.title || (language === 'es' ? 'Nota' : 'Note'))
                                        : (language === 'es' ? 'Todas' : 'All')
                                }
                                isLink
                                onPress={() => {
                                    setNotesFilterSearch('');
                                    setShowNotesFilterModal(true);
                                }}
                            />
                        </View>

                        {/* PREVISUALIZADOR EN VIVO */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'VISTA PREVIA EN VIVO' : 'LIVE PREVIEW'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle, { padding: 14, gap: 12 }]}>
                            <View style={[styles.segmentedControl, { backgroundColor: colors.surfaceElevated }]}>
                                {WIDGET_OPTIONS.map((w) => {
                                    const isSelected = previewWidgetType === w.key;
                                    const shortTitle = w.key === 'today'
                                        ? (language === 'es' ? 'Hoy' : 'Today')
                                        : w.key === 'notes'
                                        ? (language === 'es' ? 'Notas' : 'Notes')
                                        : w.key === 'quick'
                                        ? (language === 'es' ? 'Acciones' : 'Quick')
                                        : (language === 'es' ? 'Horario' : 'Schedule');
                                    return (
                                        <TouchableOpacity
                                            key={w.key}
                                            activeOpacity={0.75}
                                            onPress={() => setPreviewWidgetType(w.key)}
                                            style={[
                                                styles.segmentButton,
                                                isSelected && {
                                                    backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                    shadowColor: '#000000',
                                                    shadowOpacity: 0.08,
                                                    shadowRadius: 3,
                                                    elevation: 2,
                                                },
                                            ]}
                                        >
                                            <Text
                                                numberOfLines={1}
                                                style={[
                                                    styles.segmentText,
                                                    {
                                                        color: isSelected ? colors.textPrimary : colors.textMuted,
                                                        fontWeight: isSelected ? '700' : '500',
                                                    },
                                                ]}
                                            >
                                                {shortTitle}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            <WidgetPreviewCard
                                type={previewWidgetType}
                                isDark={isDark}
                                isAmoled={isAmoled}
                                accentColor={accent.primary}
                                glassmorphic={widgetGlassmorphic ?? false}
                                frostedGlass={widgetFrostedGlass ?? false}
                                highContrast={widgetHighContrast ?? false}
                                textScale={widgetTextScale ?? 1.0}
                                language={language}
                            />
                        </View>

                        {/* ESTILO Y CRISTAL */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'DISEÑO Y ACABADO VISUAL' : 'DESIGN & VISUAL FINISH'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            {/* Switch Estilo Cristal (Glassmorphic) */}
                            <ModernSettingsRow
                                icon={Sparkles}
                                iconColor="#8B5CF6"
                                iconBg={isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)'}
                                title={t('settings.widgets_glassmorphic', 'Estilo Cristal (Glassmorphic)')}
                                description={t('settings.widgets_glassmorphic_desc', 'Fondo translúcido elegante que se funde con tu fondo de pantalla')}
                                rightElement={
                                    <Switch
                                        value={widgetGlassmorphic ?? false}
                                        onValueChange={setWidgetGlassmorphic}
                                        trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                        thumbColor="#FFFFFF"
                                    />
                                }
                            />

                            <RowDivider />
                            {/* Switch Efecto Esmerilado (Frosted Glass) */}
                            <ModernSettingsRow
                                icon={Layers}
                                iconColor="#06B6D4"
                                iconBg={isDark ? 'rgba(6, 182, 212, 0.15)' : 'rgba(6, 182, 212, 0.10)'}
                                title={t('settings.widgets_frosted_glass', 'Efecto Esmerilado Satinado')}
                                description={t('settings.widgets_frosted_glass_desc', 'Gradiente de refracción satinado y bisel de luz pulido estilo cristal')}
                                rightElement={
                                    <Switch
                                        value={widgetFrostedGlass ?? false}
                                        onValueChange={setWidgetFrostedGlass}
                                        trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                        thumbColor="#FFFFFF"
                                    />
                                }
                            />

                            <RowDivider />
                            {/* Switch Alto Contraste */}
                            <ModernSettingsRow
                                icon={SlidersHorizontal}
                                iconColor="#F59E0B"
                                iconBg={isDark ? 'rgba(245, 158, 11, 0.15)' : 'rgba(245, 158, 11, 0.10)'}
                                title={t('settings.widgets_high_contrast', 'Modo Alto Contraste')}
                                description={t('settings.widgets_high_contrast_desc', 'Fondos puros y contornos reforzados para máxima legibilidad')}
                                rightElement={
                                    <Switch
                                        value={widgetHighContrast ?? false}
                                        onValueChange={setWidgetHighContrast}
                                        trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                        thumbColor="#FFFFFF"
                                    />
                                }
                            />
                        </View>

                        {/* ACCESIBILIDAD Y TAMAÑO */}
                        <View style={styles.sectionHeaderWrap}>
                            <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'ESCALA DE TEXTO' : 'TEXT SCALING'}
                            </Text>
                        </View>

                        <View style={[styles.groupCard, cardBgStyle]}>
                            <View style={styles.inlineSelectorRow}>
                                <View style={styles.inlineSelectorHeader}>
                                    <View style={[styles.rowIconBadge, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)' }]}>
                                        <Eye size={17} color={accent.primary} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                                            {t('settings.widgets_text_size', 'Escala de texto en widgets')}
                                        </Text>
                                        <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                                            {t('settings.widgets_text_size_desc', 'Ajusta el tamaño en todos los widgets del launcher')}
                                        </Text>
                                    </View>
                                </View>

                                <View style={[styles.segmentedControl, { backgroundColor: colors.surfaceElevated, marginTop: 8 }]}>
                                    {TEXT_SCALE_OPTIONS.map((opt) => {
                                        const isSelected = Math.abs((widgetTextScale ?? 1.0) - opt.scale) < 0.05;
                                        return (
                                            <TouchableOpacity
                                                key={opt.key}
                                                activeOpacity={0.7}
                                                onPress={() => setWidgetTextScale(opt.scale)}
                                                style={[
                                                    styles.segmentButton,
                                                    isSelected && {
                                                        backgroundColor: isDark ? colors.surfaceCard : '#FFFFFF',
                                                        shadowColor: '#000000',
                                                        shadowOpacity: 0.08,
                                                        shadowRadius: 3,
                                                        elevation: 2,
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.segmentText,
                                                        {
                                                            color: isSelected ? colors.textPrimary : colors.textMuted,
                                                            fontWeight: isSelected ? '700' : '500',
                                                        },
                                                    ]}
                                                >
                                                    {opt.pct}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            <RowDivider />
                            {/* Sincronizar Widgets Ahora */}
                            <ModernSettingsRow
                                icon={RefreshCw}
                                iconColor="#10B981"
                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                title={language === 'es' ? 'Sincronizar widgets ahora' : 'Sync widgets now'}
                                description={language === 'es' ? 'Fuerza la actualización de datos en el sistema' : 'Force launcher widget cache refresh'}
                                onPress={async () => {
                                    await updateTodayWidget();
                                    const success = await WidgetService.syncAll();
                                    if (success) {
                                        toast.success(
                                            language === 'es' ? 'Widgets actualizados' : 'Widgets updated',
                                            {
                                                description:
                                                    language === 'es'
                                                        ? 'La agenda, las notas y las carpetas de los widgets se han sincronizado con éxito.'
                                                        : 'Widget agenda, notes, and folders have been synced successfully.',
                                            }
                                        );
                                    }
                                }}
                            />
                        </View>
                    </>
                )}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 5. SUB-PANTALLA: NUBE Y CUENTA                                */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'cloud' && (
                    <>
                        <View style={[styles.groupCard, cardBgStyle]}>
                            {session ? (
                                <>
                                    <ModernSettingsRow
                                        icon={Cloud}
                                        iconColor="#0EA5E9"
                                        iconBg={isDark ? 'rgba(14, 165, 233, 0.15)' : 'rgba(14, 165, 233, 0.10)'}
                                        title={t('settings.cloud_sync_toggle', 'Sincronización automática')}
                                        description={language === 'es' ? 'Copia de seguridad en tiempo real con Supabase' : 'Real-time cloud backup with Supabase'}
                                        rightElement={
                                            <Switch
                                                value={cloudSyncEnabled}
                                                onValueChange={setCloudSyncEnabled}
                                                trackColor={{ false: colors.surfaceElevated, true: accent.primary }}
                                                thumbColor="#FFFFFF"
                                            />
                                        }
                                    />

                                    {cloudSyncEnabled && (
                                        <>
                                            <RowDivider />
                                            <ModernSettingsRow
                                                icon={RefreshCw}
                                                iconColor={isSyncing ? colors.textMuted : '#10B981'}
                                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                                title={t('settings.sync_now', 'Sincronizar ahora')}
                                                description={
                                                    isSyncing
                                                        ? t('settings.syncing', 'Sincronizando...')
                                                        : lastSyncTime
                                                        ? `${language === 'es' ? 'Último respaldo:' : 'Last backup:'} ${new Date(lastSyncTime).toLocaleTimeString()}`
                                                        : t('settings.never', 'Nunca')
                                                }
                                                onPress={isSyncing ? undefined : triggerSync}
                                            />
                                        </>
                                    )}

                                    <RowDivider />
                                    <ModernSettingsRow
                                        icon={User}
                                        iconColor="#8B5CF6"
                                        iconBg={isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)'}
                                        title={language === 'es' ? 'Gestionar Perfil' : 'Manage Profile'}
                                        description={session.user?.email || ''}
                                        isLink
                                        onPress={() => router.push('/profile' as any)}
                                    />
                                </>
                            ) : (
                                <>
                                    <ModernSettingsRow
                                        icon={User}
                                        iconColor={accent.primary}
                                        iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                        title={language === 'es' ? 'Iniciar Sesión' : 'Sign In'}
                                        description={language === 'es' ? 'Accede a tu cuenta para respaldar tus datos' : 'Log in to backup your data'}
                                        isLink
                                        onPress={() => router.push('/login' as any)}
                                    />
                                    <RowDivider />
                                    <ModernSettingsRow
                                        icon={Plus}
                                        iconColor="#10B981"
                                        iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                        title={language === 'es' ? 'Crear Cuenta' : 'Create Account'}
                                        description={language === 'es' ? 'Empieza a sincronizar de forma gratuita' : 'Start syncing for free'}
                                        isLink
                                        onPress={() => router.push('/register' as any)}
                                    />
                                </>
                            )}
                        </View>

                        {session && (
                            <>
                                <View style={[styles.sectionHeaderWrap, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                                    <Text style={[styles.sectionHeaderText, { color: colors.textSecondary }]}>
                                        {language === 'es' ? 'DISPOSITIVOS CONECTADOS' : 'CONNECTED DEVICES'}
                                    </Text>
                                    <TouchableOpacity
                                        onPress={() => void loadConnectedDevices()}
                                        disabled={loadingDevices}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    >
                                        <RefreshCw
                                            size={14}
                                            color={loadingDevices ? colors.textMuted : accent.primary}
                                        />
                                    </TouchableOpacity>
                                </View>

                                <View style={[styles.groupCard, cardBgStyle]}>
                                    {loadingDevices && connectedDevices.length === 0 ? (
                                        <View style={{ padding: 16 }}>
                                            <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                                {language === 'es' ? 'Cargando dispositivos...' : 'Loading devices...'}
                                            </Text>
                                        </View>
                                    ) : (
                                        connectedDevices.map((device, index) => {
                                            const isMobile =
                                                device.type === 'mobile_android' || device.type === 'mobile_ios';
                                            const DeviceIcon = isMobile ? Smartphone : Monitor;
                                            const subtitleParts = [device.os];
                                            if (device.location) subtitleParts.push(device.location);
                                            if (device.isCurrent) {
                                                subtitleParts.push(
                                                    language === 'es' ? 'Sesión actual' : 'Current session'
                                                );
                                            }
                                            const subtitle = subtitleParts.join(' · ');

                                            return (
                                                <React.Fragment key={device.id}>
                                                    {index > 0 && <RowDivider />}
                                                    <ModernSettingsRow
                                                        icon={DeviceIcon}
                                                        iconColor={device.isCurrent ? '#10B981' : accent.primary}
                                                        iconBg={
                                                            device.isCurrent
                                                                ? isDark
                                                                    ? 'rgba(16, 185, 129, 0.15)'
                                                                    : 'rgba(16, 185, 129, 0.10)'
                                                                : isDark
                                                                ? 'rgba(59, 130, 246, 0.15)'
                                                                : 'rgba(59, 130, 246, 0.10)'
                                                        }
                                                        title={device.name}
                                                        description={subtitle}
                                                        onPress={() => setSelectedDevice(device)}
                                                        rightElement={
                                                            device.isCurrent ? (
                                                                <View
                                                                    style={{
                                                                        paddingHorizontal: 8,
                                                                        paddingVertical: 3,
                                                                        borderRadius: 999,
                                                                        backgroundColor: isDark
                                                                            ? 'rgba(16, 185, 129, 0.18)'
                                                                            : 'rgba(16, 185, 129, 0.12)',
                                                                    }}
                                                                >
                                                                    <Text
                                                                        style={{
                                                                            fontSize: 11,
                                                                            fontWeight: '600',
                                                                            color: '#10B981',
                                                                        }}
                                                                    >
                                                                        {language === 'es' ? 'Actual' : 'Current'}
                                                                    </Text>
                                                                </View>
                                                            ) : (
                                                                <TouchableOpacity
                                                                    onPress={() => handleRemoveDevice(device)}
                                                                    disabled={removingDeviceId === device.id}
                                                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                                                    style={{ padding: 4 }}
                                                                >
                                                                    <Trash2
                                                                        size={17}
                                                                        color={
                                                                            removingDeviceId === device.id
                                                                                ? colors.textMuted
                                                                                : '#EF4444'
                                                                        }
                                                                    />
                                                                </TouchableOpacity>
                                                            )
                                                        }
                                                    />
                                                </React.Fragment>
                                            );
                                        })
                                    )}
                                </View>
                            </>
                        )}
                    </>
                )}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 5b. SUB-PANTALLA: INTEGRACIONES (GOOGLE DRIVE)                 */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'integrations' && <GoogleDriveIntegrationsCard />}

                {/* ══════════════════════════════════════════════════════════════ */}
                {/* 6. SUB-PANTALLA: INFORMACIÓN Y LEGAL                         */}
                {/* ══════════════════════════════════════════════════════════════ */}
                {currentSection === 'legal' && (
                    <>
                        <View style={[styles.groupCard, cardBgStyle]}>
                            <ModernSettingsRow
                                icon={Shield}
                                iconColor="#10B981"
                                iconBg={isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.10)'}
                                title={language === 'es' ? 'Política de Privacidad' : 'Privacy Policy'}
                                description={language === 'es' ? 'Protección y uso de tus datos personales' : 'Protection and usage of personal data'}
                                isLink
                                onPress={() => router.push({ pathname: '/legal', params: { tab: 'privacy' } })}
                            />
                            <RowDivider />
                            <ModernSettingsRow
                                icon={FileText}
                                iconColor="#3B82F6"
                                iconBg={isDark ? 'rgba(59, 130, 246, 0.15)' : 'rgba(59, 130, 246, 0.10)'}
                                title={language === 'es' ? 'Términos y Condiciones' : 'Terms & Conditions'}
                                description={language === 'es' ? 'Condiciones de uso y servicio' : 'Service terms & user guidelines'}
                                isLink
                                onPress={() => router.push({ pathname: '/legal', params: { tab: 'terms' } })}
                            />
                        </View>

                        <View style={[styles.groupCard, cardBgStyle, { marginTop: 14 }]}>
                            <ModernSettingsRow
                                icon={Smartphone}
                                iconColor="#8B5CF6"
                                iconBg={isDark ? 'rgba(139, 92, 246, 0.15)' : 'rgba(139, 92, 246, 0.10)'}
                                title="Index"
                                description={`v${Constants.expoConfig?.version || '1.0.0'} (${Platform.OS})`}
                                value="Build 2026"
                            />
                        </View>
                    </>
                )}

                {/* Pie de página con versión en el Hub principal */}
                {currentSection === 'main' && (
                    <View style={styles.footerWrap}>
                        <KuralyLogo size={24} style={{ marginBottom: 4 }} />
                        <Text style={[styles.footerVersion, { color: colors.textMuted }]}>
                            Index v{Constants.expoConfig?.version || '1.0.0'} ({Platform.OS})
                        </Text>
                    </View>
                )}
            </ScrollView>

            {/* Modal para Añadir Widgets con Previsualización */}
            <Modal
                visible={showAddWidgetModal}
                transparent
                animationType="fade"
                onRequestClose={() => setShowAddWidgetModal(false)}
            >
                <View style={styles.modalBackdrop}>
                    <View style={[styles.modalCard, {
                        backgroundColor: isDark ? '#16181D' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)',
                        maxHeight: '86%',
                    }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                                    {language === 'es' ? 'Añadir Widget al Launcher' : 'Add Widget to Launcher'}
                                </Text>
                                <Text style={[styles.modalSubtitle, { color: colors.textMuted }]}>
                                    {language === 'es' ? 'Previsualiza y selecciona el widget que deseas anclar' : 'Preview and select the widget you want to pin'}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setShowAddWidgetModal(false)}
                                style={[styles.modalCloseBtn, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)' }]}
                            >
                                <X size={18} color={colors.textPrimary} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ gap: 14, paddingBottom: 4 }}
                        >
                            {WIDGET_OPTIONS.map((item) => {
                                const ItemIcon = item.icon;
                                const activeCount = activeWidgets[item.key] || 0;
                                return (
                                    <View
                                        key={item.key}
                                        style={[
                                            styles.addWidgetPreviewCard,
                                            {
                                                backgroundColor: isDark ? '#1E222B' : '#F8FAFC',
                                                borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                                            },
                                        ]}
                                    >
                                        <View style={styles.addWidgetCardTop}>
                                            <View style={[styles.widgetOptionIconBox, { backgroundColor: `${item.color}1E` }]}>
                                                <ItemIcon size={20} color={item.color} strokeWidth={2.2} />
                                            </View>
                                            <View style={styles.widgetOptionTextCol}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                    <Text style={[styles.widgetOptionTitle, { color: colors.textPrimary }]}>
                                                        {item.title}
                                                    </Text>
                                                    {activeCount > 0 && (
                                                        <View style={styles.activeBadgePill}>
                                                            <Text style={styles.activeBadgePillText}>
                                                                {language === 'es' ? `Activo (${activeCount})` : `Active (${activeCount})`}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={[styles.widgetOptionSub, { color: colors.textMuted }]}>
                                                    {item.subtitle}
                                                </Text>
                                            </View>
                                        </View>

                                        <WidgetPreviewCard
                                            type={item.key}
                                            isDark={isDark}
                                            isAmoled={isAmoled}
                                            accentColor={accent.primary}
                                            glassmorphic={widgetGlassmorphic ?? false}
                                            frostedGlass={widgetFrostedGlass ?? false}
                                            highContrast={widgetHighContrast ?? false}
                                            textScale={widgetTextScale ?? 1.0}
                                            language={language}
                                            compact
                                        />

                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleAddWidget(item)}
                                            style={[styles.addWidgetBtn, { backgroundColor: accent.primary }]}
                                        >
                                            <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
                                            <Text style={styles.addWidgetBtnText}>
                                                {language === 'es' ? 'Añadir a inicio' : 'Add to home screen'}
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                );
                            })}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* Modal para Filtro del Widget de Notas */}
            <Modal
                visible={showNotesFilterModal}
                transparent
                animationType="fade"
                onRequestClose={() => setShowNotesFilterModal(false)}
            >
                <View style={styles.modalBackdrop}>
                    <View style={[styles.modalCard, {
                        backgroundColor: isDark ? '#16181D' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)',
                        maxHeight: '82%',
                    }]}>
                        <View style={styles.modalHeader}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                                    {language === 'es' ? 'Filtro del Widget de Notas' : 'Notes Widget Filter'}
                                </Text>
                                <Text style={[styles.modalSubtitle, { color: colors.textMuted }]}>
                                    {language === 'es' ? 'Elige qué notas mostrar en el launcher' : 'Choose which notes to show on your launcher'}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setShowNotesFilterModal(false)}
                                style={[styles.modalCloseBtn, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)' }]}
                            >
                                <X size={18} color={colors.textPrimary} />
                            </TouchableOpacity>
                        </View>

                        <TextInput
                            value={notesFilterSearch}
                            onChangeText={setNotesFilterSearch}
                            placeholder={language === 'es' ? 'Buscar carpeta o nota...' : 'Search folder or note...'}
                            placeholderTextColor={colors.textMuted}
                            style={[
                                styles.filterSearchInput,
                                {
                                    backgroundColor: colors.surfaceElevated,
                                    color: colors.textPrimary,
                                    borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                                },
                            ]}
                        />

                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
                            <Text style={[styles.filterSectionLabel, { color: colors.textSecondary }]}>
                                {language === 'es' ? 'MODO GENERAL' : 'GENERAL MODE'}
                            </Text>
                            {[
                                {
                                    key: 'all',
                                    label: language === 'es' ? 'Todas las notas' : 'All notes',
                                    active: notesWidgetFilter.mode === 'all',
                                    onSelect: async () => {
                                        await WidgetService.setNotesWidgetFilter({ mode: 'all' });
                                        setNotesWidgetFilterState({ mode: 'all' });
                                        setShowNotesFilterModal(false);
                                    },
                                },
                                {
                                    key: 'pinned',
                                    label: language === 'es' ? 'Solo notas fijadas' : 'Pinned notes only',
                                    active: notesWidgetFilter.mode === 'pinned',
                                    onSelect: async () => {
                                        await WidgetService.setNotesWidgetFilter({ mode: 'pinned' });
                                        setNotesWidgetFilterState({ mode: 'pinned' });
                                        setShowNotesFilterModal(false);
                                    },
                                },
                            ].map((opt) => (
                                <TouchableOpacity
                                    key={opt.key}
                                    activeOpacity={0.75}
                                    onPress={opt.onSelect}
                                    style={[
                                        styles.filterOptionRow,
                                        {
                                            backgroundColor: opt.active
                                                ? (isDark ? 'rgba(139, 92, 246, 0.16)' : 'rgba(139, 92, 246, 0.10)')
                                                : colors.surfaceElevated,
                                        },
                                    ]}
                                >
                                    <FileText size={16} color={opt.active ? '#8B5CF6' : colors.textSecondary} />
                                    <Text style={[styles.filterOptionText, { color: colors.textPrimary, flex: 1 }]}>
                                        {opt.label}
                                    </Text>
                                    {opt.active && <Check size={16} color="#8B5CF6" />}
                                </TouchableOpacity>
                            ))}

                            {folders.length > 0 && (
                                <>
                                    <Text style={[styles.filterSectionLabel, { color: colors.textSecondary, marginTop: 10 }]}>
                                        {language === 'es' ? `CARPETAS (${folders.length})` : `FOLDERS (${folders.length})`}
                                    </Text>
                                    {folders
                                        .filter((f) => !notesFilterSearch.trim() || f.name.toLowerCase().includes(notesFilterSearch.trim().toLowerCase()))
                                        .map((f) => {
                                            const active = notesWidgetFilter.mode === 'folder' && notesWidgetFilter.folderId === f.id;
                                            const count = notes.filter((n) => !n.deleted && n.folder_id === f.id).length;
                                            return (
                                                <TouchableOpacity
                                                    key={f.id}
                                                    activeOpacity={0.75}
                                                    onPress={async () => {
                                                        await WidgetService.setNotesWidgetFilter({ mode: 'folder', folderId: f.id });
                                                        setNotesWidgetFilterState({ mode: 'folder', folderId: f.id });
                                                        setShowNotesFilterModal(false);
                                                    }}
                                                    style={[
                                                        styles.filterOptionRow,
                                                        {
                                                            backgroundColor: active
                                                                ? (isDark ? 'rgba(139, 92, 246, 0.16)' : 'rgba(139, 92, 246, 0.10)')
                                                                : colors.surfaceElevated,
                                                        },
                                                    ]}
                                                >
                                                    <View style={[styles.folderDot, { backgroundColor: f.color || '#8B5CF6' }]} />
                                                    <Text numberOfLines={1} style={[styles.filterOptionText, { color: colors.textPrimary, flex: 1 }]}>
                                                        {f.name}
                                                    </Text>
                                                    <Text style={{ fontSize: 12, color: colors.textMuted, marginRight: 4 }}>
                                                        {count}
                                                    </Text>
                                                    {active && <Check size={16} color="#8B5CF6" />}
                                                </TouchableOpacity>
                                            );
                                        })}
                                </>
                            )}

                            {notes.filter((n) => !n.deleted).length > 0 && (
                                <>
                                    <Text style={[styles.filterSectionLabel, { color: colors.textSecondary, marginTop: 10 }]}>
                                        {language === 'es' ? 'NOTA ESPECÍFICA' : 'SPECIFIC NOTE'}
                                    </Text>
                                    {notes
                                        .filter((n) => !n.deleted)
                                        .sort((a, b) => (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0))
                                        .filter((n) => !notesFilterSearch.trim() || (n.title || '').toLowerCase().includes(notesFilterSearch.trim().toLowerCase()))
                                        .slice(0, 25)
                                        .map((n) => {
                                            const active = notesWidgetFilter.mode === 'note' && notesWidgetFilter.noteId === n.id;
                                            return (
                                                <TouchableOpacity
                                                    key={n.id}
                                                    activeOpacity={0.75}
                                                    onPress={async () => {
                                                        await WidgetService.setNotesWidgetFilter({ mode: 'note', noteId: n.id });
                                                        setNotesWidgetFilterState({ mode: 'note', noteId: n.id });
                                                        setShowNotesFilterModal(false);
                                                    }}
                                                    style={[
                                                        styles.filterOptionRow,
                                                        {
                                                            backgroundColor: active
                                                                ? (isDark ? 'rgba(139, 92, 246, 0.16)' : 'rgba(139, 92, 246, 0.10)')
                                                                : colors.surfaceElevated,
                                                        },
                                                    ]}
                                                >
                                                    <FileText size={15} color={n.is_pinned ? '#F59E0B' : colors.textSecondary} />
                                                    <Text numberOfLines={1} style={[styles.filterOptionText, { color: colors.textPrimary, flex: 1 }]}>
                                                        {n.title || (language === 'es' ? 'Sin título' : 'Untitled')}
                                                    </Text>
                                                    {active && <Check size={16} color="#8B5CF6" />}
                                                </TouchableOpacity>
                                            );
                                        })}
                                </>
                            )}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* Modal de Garantía de Alarmas */}
            {Platform.OS === 'android' && (
                <AlarmPermissionsModal
                    visible={showAlarmPermissionsModal}
                    onClose={() => {
                        setShowAlarmPermissionsModal(false);
                        void checkAlarmPermissionsStatus();
                    }}
                />
            )}
            {/* Modal de actividad del dispositivo */}
            <Modal
                visible={Boolean(selectedDevice)}
                transparent
                animationType="fade"
                onRequestClose={() => setSelectedDevice(null)}
            >
                <TouchableOpacity
                    activeOpacity={1}
                    onPress={() => setSelectedDevice(null)}
                    style={{
                        flex: 1,
                        backgroundColor: 'rgba(0,0,0,0.55)',
                        justifyContent: 'center',
                        paddingHorizontal: 20,
                    }}
                >
                    <TouchableOpacity
                        activeOpacity={1}
                        onPress={(e) => e.stopPropagation()}
                        style={{
                            backgroundColor: colors.surface,
                            borderRadius: 18,
                            padding: 18,
                            borderWidth: 1,
                            borderColor: colors.borderSubtle,
                            gap: 12,
                        }}
                    >
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.textPrimary, flex: 1 }} numberOfLines={1}>
                                {selectedDevice?.name}
                            </Text>
                            <TouchableOpacity onPress={() => setSelectedDevice(null)} style={{ padding: 4 }}>
                                <X size={18} color={colors.textMuted} />
                            </TouchableOpacity>
                        </View>

                        <View style={{ gap: 8 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                    {language === 'es' ? 'Sistema' : 'System'}
                                </Text>
                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                                    {selectedDevice?.os}
                                    {selectedDevice?.isPwa ? ' (PWA)' : ''}
                                </Text>
                            </View>

                            {selectedDevice?.model && (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                        {language === 'es' ? 'Modelo' : 'Model'}
                                    </Text>
                                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                                        {selectedDevice.model}
                                    </Text>
                                </View>
                            )}

                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                    {language === 'es' ? 'Ubicación aprox.' : 'Approx. location'}
                                </Text>
                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                                    {selectedDevice?.location || (language === 'es' ? 'No disponible' : 'Unavailable')}
                                </Text>
                            </View>

                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                    {language === 'es' ? 'Última actividad' : 'Last activity'}
                                </Text>
                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                                    {selectedDevice?.lastActive
                                        ? new Date(selectedDevice.lastActive).toLocaleString()
                                        : '—'}
                                </Text>
                            </View>

                            {selectedDevice?.createdAt && (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontSize: 13, color: colors.textMuted }}>
                                        {language === 'es' ? 'Primer acceso' : 'First seen'}
                                    </Text>
                                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                                        {new Date(selectedDevice.createdAt).toLocaleString()}
                                    </Text>
                                </View>
                            )}
                        </View>

                        {selectedDevice && !selectedDevice.isCurrent && (
                            <TouchableOpacity
                                onPress={() => {
                                    const dev = selectedDevice;
                                    setSelectedDevice(null);
                                    handleRemoveDevice(dev);
                                }}
                                style={{
                                    marginTop: 4,
                                    paddingVertical: 11,
                                    borderRadius: 12,
                                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                    alignItems: 'center',
                                }}
                            >
                                <Text style={{ fontSize: 14, fontWeight: '700', color: '#EF4444' }}>
                                    {language === 'es' ? 'Desvincular dispositivo' : 'Unlink device'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </TouchableOpacity>
                </TouchableOpacity>
            </Modal>
        </SafeAreaView>
    );
}

/**
 * Fila de ajuste moderna y estilizada
 */
interface ModernSettingsRowProps {
    icon: any;
    iconColor: string;
    iconBg: string;
    title: string;
    description?: string;
    value?: string;
    rightElement?: React.ReactNode;
    isLink?: boolean;
    onPress?: () => void;
}

function ModernSettingsRow({
    icon: Icon,
    iconColor,
    iconBg,
    title,
    description,
    value,
    rightElement,
    isLink,
    onPress,
}: ModernSettingsRowProps) {
    const { colors } = useVeyraTheme();

    return (
        <TouchableOpacity
            onPress={onPress}
            disabled={!onPress}
            activeOpacity={onPress ? 0.7 : 1}
            style={styles.modernRowContainer}
        >
            <View style={[styles.rowIconBadge, { backgroundColor: iconBg }]}>
                <Icon size={17} color={iconColor} strokeWidth={2.2} />
            </View>

            <View style={styles.rowLabelCol}>
                <Text style={[styles.rowTitleText, { color: colors.textPrimary }]}>
                    {title}
                </Text>
                {description && (
                    <Text style={[styles.rowDescText, { color: colors.textMuted }]}>
                        {description}
                    </Text>
                )}
            </View>

            <View style={styles.rowRightCol}>
                {value && (
                    <Text style={[styles.rowValueBadgeText, { color: colors.textSecondary }]} numberOfLines={1}>
                        {value}
                    </Text>
                )}
                {rightElement}
                {isLink && <ChevronRight size={16} color={colors.textMuted} />}
            </View>
        </TouchableOpacity>
    );
}

function RowDivider() {
    const { isDark } = useVeyraTheme();
    return (
        <View style={[styles.rowDivider, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)' }]} />
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    navHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 6,
    },
    navHeaderTitle: {
        flex: 1,
        fontSize: 18,
        fontWeight: '700',
        letterSpacing: -0.3,
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 6,
        gap: 12,
    },
    warrantyBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 13,
        borderRadius: 16,
        gap: 12,
    },
    warrantyIconCircle: {
        width: 36,
        height: 36,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    warrantyTextCol: {
        flex: 1,
        gap: 2,
    },
    warrantyTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    warrantyTitle: {
        fontSize: 14,
        fontWeight: '700',
    },
    warrantyLiveBadge: {
        backgroundColor: '#EF4444',
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
    },
    warrantyLiveText: {
        color: '#FFFFFF',
        fontSize: 9,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    warrantyDesc: {
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '400',
    },
    sectionHeaderWrap: {
        paddingHorizontal: 4,
        paddingTop: 6,
    },
    sectionHeaderText: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.8,
    },
    groupCard: {
        borderRadius: 16,
        overflow: 'hidden',
    },
    modernRowContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 12,
        minHeight: 50,
        gap: 12,
    },
    rowIconBadge: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowLabelCol: {
        flex: 1,
        gap: 2,
    },
    rowTitleText: {
        fontSize: 14,
        fontWeight: '600',
    },
    rowDescText: {
        fontSize: 11.5,
        fontWeight: '400',
        lineHeight: 15,
    },
    rowRightCol: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    rowValueBadgeText: {
        fontSize: 12.5,
        fontWeight: '500',
        maxWidth: 130,
    },
    rowDivider: {
        height: StyleSheet.hairlineWidth,
        marginLeft: 58,
        marginRight: 14,
    },
    inlineSelectorRow: {
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
    },
    inlineSelectorHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    levelSegmentsWrap: {
        flexDirection: 'row',
        borderRadius: 12,
        padding: 3,
        gap: 4,
        marginTop: 2,
    },
    levelSegmentBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 9,
        gap: 6,
    },
    levelDot: {
        width: 7,
        height: 7,
        borderRadius: 3.5,
    },
    levelSegmentLabel: {
        fontSize: 12,
    },
    themeRowWrap: {
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
    },
    themeRowHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    segmentedControl: {
        flexDirection: 'row',
        borderRadius: 12,
        padding: 3,
        gap: 4,
    },
    segmentButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 9,
        gap: 6,
    },
    segmentText: {
        fontSize: 12,
    },
    accentRowWrap: {
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 12,
    },
    accentRowHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    accentsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 4,
        paddingTop: 2,
    },
    accentItem: {
        alignItems: 'center',
        gap: 5,
    },
    accentCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
    },
    accentLabel: {
        textTransform: 'capitalize',
    },
    footerWrap: {
        alignItems: 'center',
        paddingVertical: 16,
    },
    footerVersion: {
        fontSize: 12,
        fontWeight: '500',
        letterSpacing: 0.2,
    },
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 20,
    },
    modalCard: {
        width: '100%',
        maxWidth: 380,
        borderRadius: 20,
        padding: 20,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
    },
    modalTitle: {
        fontSize: 17,
        fontWeight: '800',
    },
    modalSubtitle: {
        fontSize: 12,
        fontWeight: '500',
        marginTop: 2,
    },
    modalCloseBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    widgetOptionsList: {
        borderRadius: 16,
        overflow: 'hidden',
    },
    widgetOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 4,
        gap: 12,
    },
    widgetOptionIconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    widgetOptionTextCol: {
        flex: 1,
        gap: 2,
    },
    widgetOptionTitle: {
        fontSize: 14,
        fontWeight: '700',
    },
    widgetOptionSub: {
        fontSize: 11.5,
        fontWeight: '400',
    },
    modalRowDivider: {
        height: StyleSheet.hairlineWidth,
        marginLeft: 52,
    },
    activeWidgetsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    activeWidgetChip: {
        width: '48.5%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 9,
        borderRadius: 12,
        borderWidth: 1,
    },
    activeWidgetChipLabel: {
        fontSize: 12.5,
        fontWeight: '600',
        flex: 1,
    },
    activeWidgetDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    addWidgetPreviewCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 12,
        gap: 10,
    },
    addWidgetCardTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    activeBadgePill: {
        backgroundColor: 'rgba(16, 185, 129, 0.16)',
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
    },
    activeBadgePillText: {
        color: '#10B981',
        fontSize: 10.5,
        fontWeight: '700',
    },
    addWidgetBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        borderRadius: 11,
    },
    addWidgetBtnText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
    },
    filterSearchInput: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 13.5,
        marginBottom: 12,
    },
    filterSectionLabel: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.6,
        marginBottom: 4,
    },
    filterOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 11,
        borderRadius: 12,
    },
    filterOptionText: {
        fontSize: 13.5,
        fontWeight: '600',
    },
    folderDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
    },
});
