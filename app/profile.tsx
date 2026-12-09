import React, { useState, useEffect, useMemo } from 'react';
import {
    View,
    Text,
    TextInput,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    Modal,
    Alert,
    Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { toast } from '../src/lib/toast';
import {
    User,
    Mail,
    Calendar,
    ChevronLeft,
    ChevronRight,
    Edit3,
    Check,
    CheckCircle2,
    AlertCircle,
    XCircle,
    Cloud,
    RefreshCw,
    LogOut,
    Lock,
    Crown,
    Sparkles,
    Settings,
    Shield,
    Trash2,
    AlertTriangle,
} from '@tamagui/lucide-icons';

import { useStore } from '../src/store/useStore';
import { AccountDeletionService } from '../src/services/accountDeletionService';
import { useVeyraTheme } from '../src/theme/useVeyraTheme';
import { VeyraSurface } from '../src/components/ui/VeyraSurface';
import { VeyraIconButton } from '../src/components/ui/VeyraIconButton';
import { VeyraButton } from '../src/components/ui/VeyraButton';
import { VeyraSectionHeader } from '../src/components/ui/VeyraSectionHeader';
import { VeyraBadge } from '../src/components/ui/VeyraBadge';
import { supabase } from '../src/lib/supabase';
import { useSubscriptionStore } from '../src/store/useSubscriptionStore';
import { PlanUsageSection } from '../src/components/subscription/PlanUsageSection';

const AVATAR_PRESETS = [
    // Alegres y amigables
    { id: 'smile', emoji: '😊', label: 'Alegre' },
    { id: 'cool', emoji: '😎', label: 'Relax' },
    { id: 'sparkles', emoji: '✨', label: 'Brillo' },
    { id: 'star', emoji: '🌟', label: 'Estrella' },
    { id: 'happy', emoji: '😄', label: 'Feliz' },
    { id: 'peace', emoji: '✌️', label: 'Paz' },
    { id: 'grin', emoji: '😁', label: 'Sonrisa' },
    { id: 'yum', emoji: '😋', label: 'Buena onda' },
    // Tranquilos o aesthetic
    { id: 'moon', emoji: '🌙', label: 'Luna' },
    { id: 'cloud', emoji: '☁️', label: 'Nube' },
    { id: 'herb', emoji: '🌿', label: 'Natural' },
    { id: 'candle', emoji: '🕯️', label: 'Calma' },
    { id: 'bubbles', emoji: '🫧', label: 'Suave' },
    { id: 'white_heart', emoji: '🤍', label: 'Puro' },
    { id: 'pink_heart', emoji: '🩷', label: 'Rosa' },
    { id: 'rose', emoji: '🌹', label: 'Rosa' },
    // Hobbies y comida
    { id: 'headphones', emoji: '🎧', label: 'Música' },
    { id: 'game', emoji: '🎮', label: 'Gaming' },
    { id: 'book', emoji: '📚', label: 'Lectura' },
    { id: 'coffee', emoji: '☕', label: 'Café' },
    { id: 'art', emoji: '🎨', label: 'Arte' },
    { id: 'pizza', emoji: '🍕', label: 'Pizza' },
    // Con actitud o misteriosos
    { id: 'black_heart', emoji: '🖤', label: 'Actitud' },
    { id: 'butterfly', emoji: '🦋', label: 'Libre' },
    { id: 'fire', emoji: '🔥', label: 'Energía' },
    { id: 'dizzy', emoji: '💫', label: 'Chispa' },
    { id: 'shades', emoji: '🕶️', label: 'Estilo' },
    { id: 'planet', emoji: '🪐', label: 'Cósmico' },
    { id: 'unicorn', emoji: '🦄', label: 'Único' },
];

export default function ProfileScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { colors, typography, accent, isDark } = useVeyraTheme();

    const {
        userName,
        userEmail,
        userAvatar,
        setUserName,
        setUserEmail,
        setUserAvatar,
        session,
        isPremium: storeIsPremium,
        signOut,
        cloudSyncEnabled,
        isSyncing,
        lastSyncTime,
        triggerSync,
    } = useStore();
    const subscriptionIsPremium = useSubscriptionStore((s) => s.isPremium);
    const isPremium = subscriptionIsPremium || storeIsPremium;

    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [isEditingProfile, setIsEditingProfile] = useState(false);
    const [showAvatarModal, setShowAvatarModal] = useState(false);

    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [isDeletingAccount, setIsDeletingAccount] = useState(false);

    const handleDeleteAccount = async () => {
        if (deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR') {
            showToast('error', t('profile.delete_match_error_title', 'Confirmación requerida'), t('profile.delete_match_error_msg', 'Escribe ELIMINAR en mayúsculas para confirmar'));
            return;
        }

        try {
            setIsDeletingAccount(true);
            const result = await AccountDeletionService.deleteAccountAndData();
            if (result.success) {
                setShowDeleteModal(false);
                setDeleteConfirmText('');
                Alert.alert(
                    t('profile.account_deleted_title', 'Cuenta eliminada'),
                    t('profile.account_deleted_msg', 'Tu cuenta, recordatorios, notas y eventos han sido eliminados de forma definitiva.'),
                    [
                        {
                            text: 'OK',
                            onPress: () => router.replace('/login'),
                        },
                    ]
                );
            } else {
                showToast('error', t('profile.delete_error_title', 'Error al eliminar'), result.error || t('profile.delete_error_msg', 'No se pudieron eliminar todos los datos'));
            }
        } catch (err: any) {
            showToast('error', t('profile.delete_error_title', 'Error al eliminar'), err?.message || 'Error inesperado');
        } finally {
            setIsDeletingAccount(false);
        }
    };

    useEffect(() => {
        const defaultName = userName || session?.user?.user_metadata?.full_name || session?.user?.email?.split('@')[0] || '';
        const defaultEmail = userEmail || session?.user?.email || '';
        setName(defaultName);
        setEmail(defaultEmail);
    }, [userName, userEmail, session]);

    const handleCancelEdit = () => {
        const defaultName = userName || session?.user?.user_metadata?.full_name || session?.user?.email?.split('@')[0] || '';
        const defaultEmail = userEmail || session?.user?.email || '';
        setName(defaultName);
        setEmail(defaultEmail);
        setIsEditingProfile(false);
    };

    const showToast = (type: 'success' | 'info' | 'error', title: string, message: string) => {
        if (type === 'success') {
            toast.success(title, { description: message });
        } else if (type === 'error') {
            toast.error(title, { description: message });
        } else {
            toast.info(title, { description: message });
        }
    };

    const handleSave = async () => {
        if (!name.trim()) {
            showToast('error', t('profile.toasts.name_required_title', 'Nombre requerido'), t('profile.toasts.name_required_msg', 'Ingresa tu nombre para guardar'));
            return;
        }
        if (email && !email.includes('@')) {
            showToast('error', t('profile.toasts.email_invalid_title', 'Correo inválido'), t('profile.toasts.email_invalid_msg', 'Ingresa un correo electrónico válido'));
            return;
        }

        setUserName(name.trim());
        if (email) setUserEmail(email.trim());

        if (session?.user?.id) {
            try {
                await supabase.auth.updateUser({
                    data: { full_name: name.trim(), name: name.trim() }
                });
                if (name.trim()) {
                    await supabase
                        .from('collaboration_activity')
                        .update({ actor_name: name.trim() })
                        .eq('actor_id', session.user.id);
                }
            } catch (err) {
                console.warn('[Profile] Supabase metadata update note:', err);
            }
        }

        showToast('success', t('profile.toasts.profile_updated_title', 'Perfil guardado'), t('profile.toasts.profile_updated_msg', 'Tu información se ha actualizado'));
        setIsEditingProfile(false);
    };

    const handleLogout = () => {
        Alert.alert(
            t('profile.logout_confirm_title', 'Cerrar sesión'),
            t('profile.logout_confirm_desc', '¿Deseas cerrar tu sesión? Tus datos locales se conservarán en este dispositivo.'),
            [
                { text: t('common.cancel', 'Cancelar'), style: 'cancel' },
                {
                    text: t('profile.logout_button', 'Cerrar sesión'),
                    style: 'destructive',
                    onPress: async () => {
                        await signOut();
                        showToast('info', t('profile.logged_out_title', 'Sesión cerrada'), t('profile.logged_out_msg', 'Has salido de tu cuenta de Kuraly'));
                    },
                },
            ]
        );
    };

    const displayName = name || userName || (session?.user?.email?.split('@')[0]) || t('profile.new_user', 'Usuario');
    const isLogged = Boolean(session?.user);

    return (
        <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top', 'right', 'left']}>
            {/* Header */}
            <View style={[styles.header, { borderBottomColor: colors.borderSubtle }]}>
                <VeyraIconButton
                    variant="ghost"
                    size="sm"
                    icon={<ChevronLeft size={24} color={colors.textPrimary} />}
                    onPress={() => router.back()}
                />
                <Text style={[styles.headerTitle, { color: colors.textPrimary, fontSize: 18 }]}>
                    {t('menu.profile', 'Mi Perfil')}
                </Text>
                <VeyraIconButton
                    variant="ghost"
                    size="sm"
                    icon={<Settings size={20} color={colors.textSecondary} />}
                    onPress={() => router.push('/settings')}
                />
            </View>

            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 90 }]}
            >
                {/* ─── Hero Avatar & Identity Card ────────────────────── */}
                <VeyraSurface level={1} radius="xl" style={styles.heroCard}>
                    {!isEditingProfile && (
                        <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => setIsEditingProfile(true)}
                            style={[
                                styles.heroEditBtn,
                                {
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
                                },
                            ]}
                            accessibilityLabel="Editar nombre y correo"
                        >
                            <Edit3 size={14} color={colors.textSecondary as any} />
                            <Text style={[styles.heroEditBtnText, { color: colors.textSecondary }]}>
                                {t('common.edit', 'Editar')}
                            </Text>
                        </TouchableOpacity>
                    )}

                    {/* Avatar with Customizer Button */}
                    <View style={styles.avatarWrapper}>
                        <TouchableOpacity
                            onPress={() => setShowAvatarModal(true)}
                            activeOpacity={0.8}
                            style={[
                                styles.avatarCircle,
                                {
                                    backgroundColor: userAvatar ? colors.surfaceElevated : accent.primary,
                                    borderColor: `${accent.primary}50`,
                                }
                            ]}
                        >
                            {userAvatar ? (
                                <Text style={styles.avatarEmoji}>{userAvatar}</Text>
                            ) : (
                                <Text style={styles.avatarInitial}>
                                    {displayName.charAt(0).toUpperCase()}
                                </Text>
                            )}

                            {/* Badge flotante para editar avatar */}
                            <View style={[styles.avatarEditBadge, { backgroundColor: accent.primary }]}>
                                <Edit3 size={12} color="#FFFFFF" />
                            </View>
                        </TouchableOpacity>
                    </View>

                    {isEditingProfile ? (
                        <View style={styles.inlineEditWrap}>
                            <View style={styles.inlineInputBox}>
                                <User size={15} color={colors.textMuted as any} />
                                <TextInput
                                    value={name}
                                    onChangeText={setName}
                                    placeholder={t('profile.full_name_placeholder', 'Tu nombre')}
                                    placeholderTextColor={colors.textMuted}
                                    style={[
                                        styles.inlineInput,
                                        { color: colors.textPrimary, fontSize: typography.body.fontSize },
                                    ]}
                                    selectionColor={accent.primary}
                                />
                            </View>

                            <View style={styles.inlineInputBox}>
                                <Mail size={15} color={colors.textMuted as any} />
                                <TextInput
                                    value={email}
                                    onChangeText={setEmail}
                                    placeholder={t('profile.email_placeholder', 'tu@email.com')}
                                    placeholderTextColor={colors.textMuted}
                                    keyboardType="email-address"
                                    autoCapitalize="none"
                                    style={[
                                        styles.inlineInput,
                                        { color: colors.textPrimary, fontSize: typography.body.fontSize },
                                    ]}
                                    selectionColor={accent.primary}
                                />
                            </View>

                            <View style={styles.inlineEditActions}>
                                <TouchableOpacity
                                    activeOpacity={0.75}
                                    onPress={handleCancelEdit}
                                    style={[
                                        styles.inlineCancelBtn,
                                        { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' },
                                    ]}
                                >
                                    <Text style={[styles.inlineCancelText, { color: colors.textSecondary }]}>
                                        {t('common.cancel', 'Cancelar')}
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={handleSave}
                                    style={[styles.inlineSaveBtn, { backgroundColor: accent.primary }]}
                                >
                                    <Check size={14} color="#FFFFFF" />
                                    <Text style={styles.inlineSaveText}>
                                        {t('common.save', 'Guardar')}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    ) : (
                        /* Nombre y Correo Principal */
                        <View style={styles.heroInfo}>
                            <Text style={[styles.heroName, { color: colors.textPrimary, fontSize: typography.h2.fontSize }]}>
                                {displayName}
                            </Text>
                            <Text style={[styles.heroEmail, { color: colors.textSecondary, fontSize: typography.body.fontSize }]}>
                                {session?.user?.email || userEmail || t('profile.local_account', 'Cuenta Local')}
                            </Text>
                        </View>
                    )}
                </VeyraSurface>

                {/* ─── Plan y Consumo Visual ──────────────────────────── */}
                <VeyraSectionHeader title={t('profile.plan_and_usage', 'Plan y consumo')} />
                <View style={{ marginBottom: 18 }}>
                    <PlanUsageSection />
                </View>

                {/* ─── Estado de la Cuenta & Sincronización en la Nube ── */}
                <VeyraSectionHeader title={t('profile.account_cloud', 'Cuenta & Nube')} />

                {isLogged ? (
                    <VeyraSurface level={1} radius="lg" style={styles.cloudCard}>
                        {/* Indicador de conexión */}
                        <View style={styles.cloudStatusRow}>
                            <View style={styles.cloudStatusLeft}>
                                <View style={styles.onlineDot} />
                                <View style={{ gap: 2 }}>
                                    <Text style={[styles.cloudStatusTitle, { color: colors.textPrimary, fontSize: typography.bodyMedium.fontSize }]}>
                                        {t('profile.connected_cloud', 'Kuraly Cloud Conectado')}
                                    </Text>
                                    <Text style={[styles.cloudStatusSub, { color: colors.textMuted, fontSize: typography.caption.fontSize }]}>
                                        {isSyncing
                                            ? t('settings.syncing', 'Sincronizando datos...')
                                            : lastSyncTime
                                            ? `${t('profile.last_sync', 'Última sincr.')} ${new Date(lastSyncTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                            : t('profile.auto_sync_active', 'Sincronización automática')}
                                    </Text>
                                </View>
                            </View>

                            <TouchableOpacity
                                onPress={() => triggerSync()}
                                disabled={isSyncing}
                                activeOpacity={0.7}
                                style={[styles.syncButton, { backgroundColor: colors.surfaceElevated, borderColor: colors.borderSubtle }]}
                            >
                                <RefreshCw size={14} color={(isSyncing ? colors.textMuted : accent.primary) as any} />
                                <Text style={[styles.syncButtonText, { color: isSyncing ? colors.textMuted : accent.primary, fontSize: typography.caption.fontSize }]}>
                                    {isSyncing ? t('settings.syncing', 'Sincronizando') : t('settings.sync_now', 'Sincronizar')}
                                </Text>
                            </TouchableOpacity>
                        </View>

                        <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

                        {/* Opciones de la cuenta logueada */}
                        <View style={styles.accountActionsRow}>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => router.push('/forgot-password')}
                                style={styles.accountActionBtn}
                            >
                                <Lock size={15} color={colors.textSecondary as any} />
                                <Text style={[styles.accountActionText, { color: colors.textSecondary, fontSize: typography.caption.fontSize }]}>
                                    {t('profile.change_password', 'Cambiar contraseña')}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={handleLogout}
                                style={styles.accountActionBtn}
                            >
                                <LogOut size={15} color="#EF4444" />
                                <Text style={[styles.accountActionText, { color: '#EF4444', fontSize: typography.caption.fontSize }]}>
                                    {t('profile.logout_button', 'Cerrar sesión')}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </VeyraSurface>
                ) : (
                    <VeyraSurface level={1} radius="lg" style={styles.cloudGuestCard}>
                        <View style={styles.cloudGuestHeader}>
                            <View style={[styles.cloudGuestIconCircle, { backgroundColor: `${accent.primary}18` }]}>
                                <Cloud size={24} color={accent.primary as any} />
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={[styles.cloudGuestTitle, { color: colors.textPrimary, fontSize: typography.bodyMedium.fontSize }]}>
                                    {t('profile.guest_mode_title', 'Modo Local (Sin cuenta)')}
                                </Text>
                                <Text style={[styles.cloudGuestDesc, { color: colors.textSecondary, fontSize: typography.caption.fontSize }]}>
                                    {t('profile.guest_mode_desc', 'Tus notas, recordatorios y eventos están guardados solo en este teléfono. Conecta tu cuenta para respaldarlos en la nube.')}
                                </Text>
                            </View>
                        </View>

                        <View style={styles.guestButtonsRow}>
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push('/login')}
                                style={[styles.guestBtnPrimary, { backgroundColor: accent.primary }]}
                            >
                                <Text style={styles.guestBtnPrimaryText}>{t('auth.login', 'Iniciar Sesión')}</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push('/register')}
                                style={[styles.guestBtnSecondary, { borderColor: colors.borderSubtle, backgroundColor: colors.surfaceElevated }]}
                            >
                                <Text style={[styles.guestBtnSecondaryText, { color: colors.textPrimary }]}>{t('auth.register', 'Registrarse')}</Text>
                            </TouchableOpacity>
                        </View>
                    </VeyraSurface>
                )}

                {/* ─── Zona de Riesgo / Eliminación de Cuenta ─────────── */}
                {isLogged && (
                    <>
                        <VeyraSectionHeader title={t('profile.danger_zone', 'Zona de Riesgo')} />

                        <VeyraSurface
                            level={1}
                            radius="lg"
                            style={[
                                styles.dangerCard,
                                {
                                    borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : 'rgba(239, 68, 68, 0.25)',
                                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.06)' : 'rgba(239, 68, 68, 0.03)',
                                },
                            ]}
                        >
                            <View style={styles.dangerHeaderRow}>
                                <View style={styles.dangerIconCircle}>
                                    <Trash2 size={18} color="#EF4444" />
                                </View>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={[styles.dangerTitle, { color: isDark ? '#F87171' : '#DC2626', fontSize: typography.bodyMedium.fontSize }]}>
                                        {t('profile.delete_account_title', 'Eliminar cuenta y todos los datos')}
                                    </Text>
                                    <Text style={[styles.dangerDesc, { color: colors.textSecondary, fontSize: typography.caption.fontSize }]}>
                                        {t('profile.delete_account_desc', 'Borra de forma irreversible tu cuenta en la nube, notas, eventos, recordatorios y alarmas. Esta acción no se puede deshacer.')}
                                    </Text>
                                </View>
                            </View>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => {
                                    setDeleteConfirmText('');
                                    setShowDeleteModal(true);
                                }}
                                style={[styles.deleteAccountButton, { borderColor: isDark ? '#EF444455' : '#EF444433', backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : 'rgba(239, 68, 68, 0.08)' }]}
                            >
                                <Trash2 size={16} color="#EF4444" />
                                <Text style={[styles.deleteAccountButtonText, { fontSize: typography.bodyMedium.fontSize }]}>
                                    {t('profile.delete_account_btn', 'Eliminar mi cuenta definitivamente')}
                                </Text>
                            </TouchableOpacity>
                        </VeyraSurface>
                    </>
                )}
            </ScrollView>

            {/* ─── Modal de Selección de Avatar ───────────────────────── */}
            <Modal
                visible={showAvatarModal}
                transparent
                animationType="fade"
                onRequestClose={() => setShowAvatarModal(false)}
            >
                <TouchableOpacity
                    style={styles.modalBackdrop}
                    activeOpacity={1}
                    onPress={() => setShowAvatarModal(false)}
                >
                    <TouchableOpacity
                        activeOpacity={1}
                        style={[
                            styles.modalSheet,
                            {
                                backgroundColor: colors.surfaceCard,
                                borderColor: colors.borderSubtle,
                            }
                        ]}
                    >
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: colors.textPrimary, fontSize: typography.h3.fontSize }]}>
                                {t('profile.choose_avatar', 'Personaliza tu Avatar')}
                            </Text>
                            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontSize: typography.caption.fontSize }]}>
                                {t('profile.choose_avatar_desc', 'Elige un icono que te represente o usa tus iniciales')}
                            </Text>
                        </View>

                        {/* Opción Iniciales */}
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => {
                                setUserAvatar(null);
                                setShowAvatarModal(false);
                            }}
                            style={[
                                styles.initialsOptionBtn,
                                {
                                    backgroundColor: !userAvatar ? `${accent.primary}20` : colors.surfaceElevated,
                                    borderColor: !userAvatar ? accent.primary : colors.borderSubtle,
                                }
                            ]}
                        >
                            <View style={[styles.initialsSmallCircle, { backgroundColor: accent.primary }]}>
                                <Text style={styles.initialsSmallText}>{displayName.charAt(0).toUpperCase()}</Text>
                            </View>
                            <Text style={[styles.initialsOptionLabel, { color: colors.textPrimary, fontSize: typography.bodyMedium.fontSize }]}>
                                {t('profile.use_initials', 'Usar mis iniciales')}
                            </Text>
                            {!userAvatar && <Check size={18} color={accent.primary as any} style={{ marginLeft: 'auto' }} />}
                        </TouchableOpacity>

                        {/* Grid de Emojis */}
                        <ScrollView style={{ maxHeight: 240 }} showsVerticalScrollIndicator={false}>
                            <View style={styles.avatarGrid}>
                                {AVATAR_PRESETS.map(preset => {
                                    const isSelected = userAvatar === preset.emoji;
                                    return (
                                        <TouchableOpacity
                                            key={preset.id}
                                            onPress={() => {
                                                setUserAvatar(preset.emoji);
                                                setShowAvatarModal(false);
                                            }}
                                            activeOpacity={0.7}
                                            style={[
                                                styles.avatarGridItem,
                                                {
                                                    backgroundColor: isSelected ? `${accent.primary}20` : colors.surfaceElevated,
                                                    borderColor: isSelected ? accent.primary : colors.borderSubtle,
                                                }
                                            ]}
                                        >
                                            <Text style={styles.avatarGridEmoji}>{preset.emoji}</Text>
                                            <Text style={[styles.avatarGridLabel, { color: colors.textMuted, fontSize: 10 }]}>
                                                {preset.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </ScrollView>
                    </TouchableOpacity>
                </TouchableOpacity>
            </Modal>

            {/* ─── Modal de Confirmación de Eliminación de Cuenta ─────── */}
            <Modal
                visible={isLogged && showDeleteModal}
                transparent
                animationType="fade"
                onRequestClose={() => {
                    if (!isDeletingAccount) setShowDeleteModal(false);
                }}
            >
                <TouchableOpacity
                    style={styles.modalBackdrop}
                    activeOpacity={1}
                    onPress={() => {
                        if (!isDeletingAccount) setShowDeleteModal(false);
                    }}
                >
                    <TouchableOpacity
                        activeOpacity={1}
                        style={[
                            styles.modalSheet,
                            {
                                backgroundColor: colors.surfaceCard,
                                borderColor: colors.borderSubtle,
                            }
                        ]}
                    >
                        <View style={styles.modalHeader}>
                            <View style={[styles.dangerIconCircle, { alignSelf: 'flex-start', marginBottom: 6 }]}>
                                <AlertTriangle size={22} color="#EF4444" />
                            </View>
                            <Text style={[styles.modalTitle, { color: isDark ? '#F87171' : '#DC2626', fontSize: typography.h3.fontSize }]}>
                                {t('profile.confirm_delete_title', '¿Eliminar cuenta definitivamente?')}
                            </Text>
                            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontSize: typography.caption.fontSize, lineHeight: 20 }]}>
                                {t('profile.confirm_delete_warning', 'Esta acción es permanente y no se puede deshacer. Se borrarán tus datos en la nube (Supabase), todas tus notas, eventos, recordatorios locales y alarmas programadas.')}
                            </Text>
                        </View>

                        <View style={{ gap: 8, marginTop: 4 }}>
                            <Text style={[styles.confirmInputLabel, { color: colors.textPrimary, fontSize: typography.caption.fontSize }]}>
                                {t('profile.type_confirm_label', 'Escribe "ELIMINAR" para confirmar:')}
                            </Text>
                            <TextInput
                                value={deleteConfirmText}
                                onChangeText={setDeleteConfirmText}
                                placeholder="ELIMINAR"
                                placeholderTextColor={colors.textMuted}
                                autoCapitalize="characters"
                                editable={!isDeletingAccount}
                                style={[
                                    styles.inputField,
                                    {
                                        backgroundColor: colors.surfaceElevated,
                                        borderColor: deleteConfirmText.trim().toUpperCase() === 'ELIMINAR' ? '#EF4444' : colors.borderSubtle,
                                        color: colors.textPrimary,
                                        fontSize: typography.body.fontSize,
                                        letterSpacing: 2,
                                        fontWeight: '800',
                                        textAlign: 'center',
                                    },
                                ]}
                            />
                        </View>

                        <View style={styles.modalActionsRow}>
                            <TouchableOpacity
                                activeOpacity={0.8}
                                disabled={isDeletingAccount}
                                onPress={() => setShowDeleteModal(false)}
                                style={[styles.cancelModalBtn, { borderColor: colors.borderSubtle, backgroundColor: colors.surfaceElevated }]}
                            >
                                <Text style={[styles.cancelModalBtnText, { color: colors.textPrimary }]}>
                                    {t('common.cancel', 'Cancelar')}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                disabled={deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR' || isDeletingAccount}
                                onPress={handleDeleteAccount}
                                style={[
                                    styles.confirmDeleteModalBtn,
                                    {
                                        backgroundColor: deleteConfirmText.trim().toUpperCase() === 'ELIMINAR' && !isDeletingAccount ? '#EF4444' : 'rgba(239, 68, 68, 0.35)',
                                    },
                                ]}
                            >
                                <Text style={styles.confirmDeleteModalBtnText}>
                                    {isDeletingAccount ? t('profile.deleting', 'Eliminando...') : t('profile.confirm_delete_button', 'Borrar todo')}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </TouchableOpacity>
                </TouchableOpacity>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: 1,
    },
    headerTitle: {
        fontWeight: '800',
        letterSpacing: -0.3,
    },
    scrollContent: {
        paddingHorizontal: 20,
        paddingTop: 16,
        gap: 14,
    },

    // Hero
    heroCard: {
        alignItems: 'center',
        paddingVertical: 22,
        paddingHorizontal: 16,
        gap: 12,
        position: 'relative',
    },
    heroEditBtn: {
        position: 'absolute',
        top: 14,
        right: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        zIndex: 2,
    },
    heroEditBtnText: {
        fontSize: 12,
        fontWeight: '600',
    },
    inlineEditWrap: {
        width: '100%',
        gap: 8,
        marginTop: 4,
    },
    inlineInputBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 12,
        backgroundColor: 'rgba(128, 128, 128, 0.08)',
    },
    inlineInput: {
        flex: 1,
        padding: 0,
    },
    inlineEditActions: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 2,
    },
    inlineCancelBtn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        borderRadius: 11,
    },
    inlineCancelText: {
        fontSize: 13,
        fontWeight: '600',
    },
    inlineSaveBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        borderRadius: 11,
    },
    inlineSaveText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
    },
    customEmojiRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
    },
    customEmojiInput: {
        flex: 1,
        height: 40,
        borderRadius: 11,
        borderWidth: 1,
        paddingHorizontal: 12,
        fontSize: 15,
    },
    customEmojiBtn: {
        height: 40,
        paddingHorizontal: 14,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
    },
    customEmojiBtnText: {
        fontSize: 13,
        fontWeight: '700',
    },
    avatarWrapper: {
        position: 'relative',
    },
    avatarCircle: {
        width: 86,
        height: 86,
        borderRadius: 43,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 3,
    },
    avatarInitial: {
        color: '#FFFFFF',
        fontSize: 34,
        fontWeight: '900',
    },
    avatarEmoji: {
        fontSize: 42,
    },
    avatarEditBadge: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: '#FFFFFF',
    },
    heroInfo: {
        alignItems: 'center',
        gap: 4,
    },
    heroName: {
        fontWeight: '800',
        letterSpacing: -0.4,
    },
    heroEmail: {
        fontWeight: '500',
    },
    membershipPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 6,
        paddingHorizontal: 14,
        borderRadius: 20,
        borderWidth: 1,
    },
    membershipText: {
        fontWeight: '700',
    },
    upgradeChip: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 10,
        marginLeft: 2,
    },
    upgradeChipText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '800',
        textTransform: 'uppercase',
    },

    // Cloud Card (Logged)
    cloudCard: {
        padding: 16,
        gap: 12,
    },
    cloudStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    cloudStatusLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flex: 1,
    },
    onlineDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#10B981',
    },
    cloudStatusTitle: {
        fontWeight: '700',
    },
    cloudStatusSub: {
        fontWeight: '500',
    },
    syncButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 8,
        borderWidth: 1,
    },
    syncButtonText: {
        fontWeight: '700',
    },
    accountActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 2,
    },
    accountActionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 4,
    },
    accountActionText: {
        fontWeight: '600',
    },

    // Cloud Guest Card
    cloudGuestCard: {
        padding: 16,
        gap: 14,
    },
    cloudGuestHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
    },
    cloudGuestIconCircle: {
        width: 42,
        height: 42,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cloudGuestTitle: {
        fontWeight: '700',
    },
    cloudGuestDesc: {
        fontWeight: '500',
        lineHeight: 18,
    },
    guestButtonsRow: {
        flexDirection: 'row',
        gap: 10,
    },
    guestBtnPrimary: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    guestBtnPrimaryText: {
        color: '#FFFFFF',
        fontWeight: '700',
        fontSize: 14,
    },
    guestBtnSecondary: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
    },
    guestBtnSecondaryText: {
        fontWeight: '700',
        fontSize: 14,
    },

    // Summary Card
    summaryCard: {
        padding: 16,
    },
    summaryMetricsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
    },
    summaryMetricItem: {
        alignItems: 'center',
        gap: 4,
        flex: 1,
    },
    summaryMetricValue: {
        fontSize: 22,
        fontWeight: '900',
    },
    summaryMetricLabel: {
        fontWeight: '700',
        textTransform: 'uppercase',
    },
    verticalDivider: {
        width: 1,
        height: 28,
    },

    // Form
    formCard: {
        padding: 16,
        gap: 14,
    },
    inputGroup: {
        gap: 6,
    },
    inputLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    inputLabelText: {
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    inputField: {
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontWeight: '600',
    },
    divider: {
        height: 1,
        width: '100%',
    },

    // Sticky Footer
    stickyFooter: {
        paddingHorizontal: 20,
        paddingTop: 12,
        borderTopWidth: 1,
    },

    // Avatar Modal
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'flex-end',
    },
    modalSheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderWidth: 1,
        borderBottomWidth: 0,
        padding: 24,
        gap: 16,
    },
    modalHeader: {
        gap: 4,
    },
    modalTitle: {
        fontWeight: '800',
        letterSpacing: -0.3,
    },
    modalSubtitle: {
        fontWeight: '500',
    },
    initialsOptionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    initialsSmallCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
    },
    initialsSmallText: {
        color: '#FFFFFF',
        fontWeight: '800',
        fontSize: 16,
    },
    initialsOptionLabel: {
        fontWeight: '700',
    },
    avatarGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 10,
        justifyContent: 'space-between',
        paddingTop: 4,
    },
    avatarGridItem: {
        width: '22%',
        aspectRatio: 1,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
    },
    avatarGridEmoji: {
        fontSize: 24,
    },
    avatarGridLabel: {
        fontWeight: '700',
    },

    // Toast
    toastContainer: {
        position: 'absolute',
        bottom: 30,
        left: 20,
        right: 20,
        borderRadius: 14,
        borderWidth: 1,
        padding: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        elevation: 10,
        zIndex: 10000,
    },
    toastTitle: {
        fontWeight: '800',
    },
    toastMsg: {
        fontWeight: '500',
    },

    // Danger Zone & Delete Modal
    dangerCard: {
        padding: 16,
        borderWidth: 1,
        gap: 14,
    },
    dangerHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    dangerIconCircle: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(239, 68, 68, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    dangerTitle: {
        fontWeight: '800',
    },
    dangerDesc: {
        lineHeight: 18,
    },
    deleteAccountButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 12,
        borderWidth: 1,
    },
    deleteAccountButtonText: {
        color: '#EF4444',
        fontWeight: '700',
    },
    confirmInputLabel: {
        fontWeight: '700',
    },
    modalActionsRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 10,
    },
    cancelModalBtn: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelModalBtnText: {
        fontWeight: '700',
    },
    confirmDeleteModalBtn: {
        flex: 1.2,
        paddingVertical: 12,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    confirmDeleteModalBtnText: {
        color: '#FFFFFF',
        fontWeight: '800',
    },
});
