import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Lock, X } from '@tamagui/lucide-icons';
import { useRouter } from 'expo-router';
import { useVeyraTheme } from '../../theme/useVeyraTheme';

interface AuthRequiredModalProps {
    visible: boolean;
    onClose: () => void;
    title?: string;
    description?: string;
    actionLabel?: string;
}

export function AuthRequiredModal({
    visible,
    onClose,
    title = 'Inicia sesión para continuar',
    description = 'Esta función requiere una cuenta activa para sincronizar y proteger tus datos.',
    actionLabel = 'Iniciar sesión',
}: AuthRequiredModalProps) {
    const router = useRouter();
    const { colors, accent, isDark } = useVeyraTheme();

    const handleSignIn = () => {
        onClose();
        router.push('/login' as any);
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <TouchableOpacity
                activeOpacity={1}
                onPress={onClose}
                style={[styles.backdrop, { backgroundColor: colors.glassBackdrop }]}
            >
                <TouchableOpacity
                    activeOpacity={1}
                    onPress={(e) => e.stopPropagation()}
                    style={[
                        styles.card,
                        {
                            backgroundColor: colors.surface,
                            borderColor: colors.borderSubtle,
                        },
                    ]}
                >
                    <TouchableOpacity
                        onPress={onClose}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={styles.closeBtn}
                    >
                        <X size={18} color={colors.textMuted as any} />
                    </TouchableOpacity>

                    <View
                        style={[
                            styles.iconWrap,
                            {
                                backgroundColor: isDark
                                    ? 'rgba(255, 255, 255, 0.06)'
                                    : 'rgba(15, 23, 42, 0.05)',
                            },
                        ]}
                    >
                        <Lock size={22} color={accent.primary as any} />
                    </View>

                    <Text style={[styles.title, { color: colors.textPrimary }]}>
                        {title}
                    </Text>

                    <Text style={[styles.description, { color: colors.textSecondary }]}>
                        {description}
                    </Text>

                    <View style={styles.actions}>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={handleSignIn}
                            style={[styles.primaryBtn, { backgroundColor: accent.primary }]}
                        >
                            <Text style={styles.primaryBtnText}>{actionLabel}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={onClose}
                            style={[
                                styles.secondaryBtn,
                                { backgroundColor: colors.surfaceElevated },
                            ]}
                        >
                            <Text style={[styles.secondaryBtnText, { color: colors.textSecondary }]}>
                                Ahora no
                            </Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </TouchableOpacity>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    card: {
        width: '100%',
        maxWidth: 360,
        borderRadius: 20,
        borderWidth: 1,
        padding: 22,
        alignItems: 'center',
    },
    closeBtn: {
        position: 'absolute',
        top: 14,
        right: 14,
        padding: 4,
    },
    iconWrap: {
        width: 48,
        height: 48,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 14,
    },
    title: {
        fontSize: 17,
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: 6,
        letterSpacing: -0.2,
    },
    description: {
        fontSize: 13.5,
        lineHeight: 19,
        textAlign: 'center',
        marginBottom: 20,
    },
    actions: {
        width: '100%',
        gap: 8,
    },
    primaryBtn: {
        width: '100%',
        paddingVertical: 12,
        borderRadius: 12,
        alignItems: 'center',
    },
    primaryBtnText: {
        color: '#FFFFFF',
        fontSize: 14.5,
        fontWeight: '700',
    },
    secondaryBtn: {
        width: '100%',
        paddingVertical: 11,
        borderRadius: 12,
        alignItems: 'center',
    },
    secondaryBtnText: {
        fontSize: 14,
        fontWeight: '600',
    },
});
