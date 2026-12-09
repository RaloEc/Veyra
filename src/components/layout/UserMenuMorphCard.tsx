import React, { useEffect, useRef, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Animated,
    Image,
    Easing,
} from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
    X,
    ChevronRight,
    Settings,
    LogIn,
    Crown,
    Cloud,
    RefreshCw,
    Users,
    User as UserIcon,
} from '@tamagui/lucide-icons';

import { useStore } from '../../store/useStore';
import { useVeyraTheme } from '../../theme/useVeyraTheme';

interface UserMenuMorphCardProps {
    onClose: () => void;
}

/**
 * UserMenuMorphCard — Menú de usuario flat y compacto para el dock flotante.
 * Reorganiza perfil, estado de sincronización y accesos rápidos sin bordes pesados.
 */
export function UserMenuMorphCard({ onClose }: UserMenuMorphCardProps) {
    const router = useRouter();
    const pathname = usePathname();
    const { t } = useTranslation();
    const { colors, accent, isDark } = useVeyraTheme();

    const session = useStore(state => state.session);
    const userName = useStore(state => state.userName);
    const userAvatar = useStore(state => state.userAvatar);
    const isPremium = useStore(state => state.isPremium);
    const isSyncing = useStore(state => state.isSyncing);
    const lastSyncTime = useStore(state => state.lastSyncTime);
    const syncError = useStore(state => state.syncError);
    const triggerSync = useStore(state => state.triggerSync);
    const language = useStore(state => state.language);

    const isEs = language === 'es';
    const spinAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        let loop: Animated.CompositeAnimation | null = null;
        if (isSyncing) {
            spinAnim.setValue(0);
            loop = Animated.loop(
                Animated.timing(spinAnim, {
                    toValue: 1,
                    duration: 900,
                    easing: Easing.linear,
                    useNativeDriver: true,
                })
            );
            loop.start();
        } else {
            spinAnim.setValue(0);
        }
        return () => {
            loop?.stop();
        };
    }, [isSyncing]);

    const spin = spinAnim.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg'],
    });

    const cleanUserName = useMemo(() => {
        const rawName = userName || session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name;
        if (!rawName) return null;
        const trimmed = rawName.trim();
        return trimmed ? trimmed.split(' ')[0] : null;
    }, [userName, session]);

    const displayName = cleanUserName
        ? (userName || session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name)
        : t('menu.profiles.default', { defaultValue: 'Usuario' });

    const avatarUrl = session?.user?.user_metadata?.avatar_url;
    const avatarEmoji = userAvatar || (session?.user?.user_metadata as any)?.avatar_emoji;

    const syncLabel = useMemo(() => {
        if (isSyncing) return isEs ? 'Sincronizando...' : 'Syncing...';
        if (syncError) return isEs ? 'Error al sincronizar' : 'Sync error';
        if (!lastSyncTime) return isEs ? 'Sincronizado' : 'Synced';

        const diffMin = Math.floor((Date.now() - lastSyncTime) / 60000);
        if (diffMin < 1) return isEs ? 'Sincronizado ahora' : 'Synced just now';
        if (diffMin < 60) return isEs ? `Sincronizado hace ${diffMin}m` : `Synced ${diffMin}m ago`;
        const diffHours = Math.floor(diffMin / 60);
        return isEs ? `Sincronizado hace ${diffHours}h` : `Synced ${diffHours}h ago`;
    }, [isSyncing, syncError, lastSyncTime, isEs]);

    const handleNavigate = (route: string) => {
        onClose();
        setTimeout(() => {
            if (pathname === route) return;
            if (pathname === '/') {
                router.push(route as any);
            } else {
                router.replace(route as any);
            }
        }, 180);
    };

    const flatSurface = isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(0, 0, 0, 0.038)';
    const flatSurfaceSubtle = isDark ? 'rgba(255, 255, 255, 0.035)' : 'rgba(0, 0, 0, 0.025)';

    const quickActions = useMemo(() => [
        {
            icon: Users,
            label: t('menu.join_code', { defaultValue: 'Unirse con código' }),
            route: '/join',
            color: '#8B5CF6',
            iconBg: isDark ? 'rgba(139, 92, 246, 0.18)' : 'rgba(139, 92, 246, 0.12)',
        },
        {
            icon: Settings,
            label: t('menu.settings', { defaultValue: 'Ajustes' }),
            route: '/settings',
            color: '#64748B',
            iconBg: isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.12)',
        },
    ], [t, isDark]);

    return (
        <View style={styles.cardContainer}>
            {/* 1. Cabecera mínima flat */}
            <View style={styles.headerRow}>
                <Text style={[styles.headerTitle, { color: colors.textMuted }]}>
                    {isEs ? 'MI CUENTA' : 'MY ACCOUNT'}
                </Text>

                <TouchableOpacity
                    onPress={onClose}
                    style={[styles.closeButton, { backgroundColor: flatSurface }]}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                    <X size={15} color={colors.textSecondary as any} strokeWidth={2.4} />
                </TouchableOpacity>
            </View>

            {/* 2. Identidad y acceso directo al perfil */}
            <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => handleNavigate('/profile')}
                style={[styles.profileRow, { backgroundColor: flatSurface }]}
            >
                <View style={[styles.avatarBox, { backgroundColor: avatarEmoji ? (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)') : accent.primary }]}>
                    {avatarEmoji ? (
                        <Text style={{ fontSize: 20 }}>{avatarEmoji}</Text>
                    ) : avatarUrl ? (
                        <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
                    ) : cleanUserName ? (
                        <Text style={styles.avatarInitial}>
                            {cleanUserName.charAt(0).toUpperCase()}
                        </Text>
                    ) : (
                        <UserIcon size={19} color="#FFFFFF" strokeWidth={2.4} />
                    )}
                </View>

                <View style={styles.profileTextCol}>
                    <View style={styles.nameRow}>
                        <Text
                            style={[styles.nameText, { color: colors.textPrimary }]}
                            numberOfLines={1}
                        >
                            {displayName}
                        </Text>
                        {isPremium && (
                            <View style={styles.proBadge}>
                                <Crown size={9} color="#F59E0B" />
                                <Text style={styles.proBadgeText}>PRO</Text>
                            </View>
                        )}
                    </View>

                    {session ? (
                        <Text
                            style={[styles.subtitleText, { color: colors.textSecondary }]}
                            numberOfLines={1}
                        >
                            {session.user?.email}
                        </Text>
                    ) : (
                        <View style={styles.localModeRow}>
                            <Cloud size={11} color={colors.textMuted as any} />
                            <Text style={[styles.subtitleText, { color: colors.textMuted }]}>
                                {t('menu.local_account', { defaultValue: 'Modo local' })}
                            </Text>
                        </View>
                    )}
                </View>

                <View style={styles.profileActionHint}>
                    <Text style={[styles.profileActionText, { color: colors.textMuted }]}>
                        {isEs ? 'Perfil' : 'Profile'}
                    </Text>
                    <ChevronRight size={14} color={colors.textMuted as any} />
                </View>
            </TouchableOpacity>

            {/* 3. Barra de estado de sincronización o acceso a iniciar sesión */}
            {session ? (
                <View style={[styles.syncStrip, { backgroundColor: flatSurfaceSubtle }]}>
                    <View style={styles.syncStatusLeft}>
                        <View
                            style={[
                                styles.syncDot,
                                {
                                    backgroundColor: isSyncing
                                        ? '#3B82F6'
                                        : syncError
                                        ? '#EF4444'
                                        : '#10B981',
                                },
                            ]}
                        />
                        <Text
                            style={[
                                styles.syncStatusText,
                                { color: syncError ? '#EF4444' : colors.textSecondary },
                            ]}
                            numberOfLines={1}
                        >
                            {syncLabel}
                        </Text>
                    </View>

                    <TouchableOpacity
                        disabled={isSyncing}
                        onPress={() => triggerSync()}
                        activeOpacity={0.7}
                        style={[styles.syncPillButton, { backgroundColor: flatSurface }]}
                    >
                        <Animated.View style={{ transform: [{ rotate: isSyncing ? spin : '0deg' }] }}>
                            <RefreshCw
                                size={12}
                                color={(isSyncing ? accent.primary : colors.textSecondary) as any}
                            />
                        </Animated.View>
                        <Text
                            style={[
                                styles.syncPillText,
                                { color: isSyncing ? accent.primary : colors.textPrimary },
                            ]}
                        >
                            {isEs ? 'Sincronizar' : 'Sync'}
                        </Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => handleNavigate('/login')}
                    style={[
                        styles.loginStrip,
                        { backgroundColor: `${accent.primary}15` },
                    ]}
                >
                    <View style={styles.syncStatusLeft}>
                        <LogIn size={14} color={accent.primary as any} />
                        <Text style={[styles.loginText, { color: accent.primary }]}>
                            {t('menu.login', { defaultValue: 'Iniciar sesión' })}
                        </Text>
                    </View>
                    <ChevronRight size={14} color={accent.primary as any} />
                </TouchableOpacity>
            )}

            {/* 4. Accesos rápidos en grilla flat de 2 columnas */}
            <View style={styles.actionsGrid}>
                {quickActions.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname === item.route;

                    return (
                        <TouchableOpacity
                            key={item.route}
                            activeOpacity={0.7}
                            onPress={() => handleNavigate(item.route)}
                            style={[
                                styles.actionTile,
                                {
                                    backgroundColor: isActive
                                        ? `${accent.primary}18`
                                        : flatSurface,
                                },
                            ]}
                        >
                            <View
                                style={[
                                    styles.tileIconBadge,
                                    {
                                        backgroundColor: isActive
                                            ? `${accent.primary}22`
                                            : item.iconBg,
                                    },
                                ]}
                            >
                                <Icon
                                    size={16}
                                    color={(isActive ? accent.primary : item.color) as any}
                                />
                            </View>
                            <Text
                                style={[
                                    styles.tileLabel,
                                    {
                                        color: isActive ? accent.primary : colors.textPrimary,
                                        fontWeight: isActive ? '700' : '600',
                                    },
                                ]}
                                numberOfLines={1}
                            >
                                {item.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    cardContainer: {
        flex: 1,
        paddingHorizontal: 14,
        paddingTop: 12,
        paddingBottom: 12,
        gap: 8,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 2,
    },
    headerTitle: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.7,
    },
    closeButton: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    profileRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 14,
        gap: 11,
    },
    avatarBox: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    avatarImg: {
        width: '100%',
        height: '100%',
    },
    avatarInitial: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '800',
    },
    profileTextCol: {
        flex: 1,
        gap: 2,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    nameText: {
        fontSize: 15,
        fontWeight: '700',
        letterSpacing: -0.25,
    },
    proBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        backgroundColor: 'rgba(245, 158, 11, 0.16)',
        paddingHorizontal: 5,
        paddingVertical: 1.5,
        borderRadius: 5,
    },
    proBadgeText: {
        color: '#F59E0B',
        fontSize: 8.5,
        fontWeight: '900',
    },
    subtitleText: {
        fontSize: 11.5,
        fontWeight: '500',
    },
    localModeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    profileActionHint: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    profileActionText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    syncStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 7,
        paddingLeft: 12,
        paddingRight: 7,
        borderRadius: 12,
        gap: 8,
    },
    syncStatusLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        flex: 1,
    },
    syncDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    syncStatusText: {
        fontSize: 12,
        fontWeight: '500',
    },
    syncPillButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 5,
        paddingHorizontal: 10,
        borderRadius: 8,
    },
    syncPillText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    loginStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
    },
    loginText: {
        fontSize: 12.5,
        fontWeight: '700',
        letterSpacing: -0.1,
    },
    actionsGrid: {
        flexDirection: 'row',
        gap: 8,
    },
    actionTile: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        paddingVertical: 11,
        paddingHorizontal: 11,
        borderRadius: 13,
    },
    tileIconBadge: {
        width: 28,
        height: 28,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    tileLabel: {
        flex: 1,
        fontSize: 12.5,
        letterSpacing: -0.2,
    },
});
