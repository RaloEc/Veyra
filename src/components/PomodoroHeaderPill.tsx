import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    Modal,
    Pressable,
    StyleSheet,
} from 'react-native';
import { Timer, Play, Pause, RotateCcw, HelpCircle, X } from '@tamagui/lucide-icons';
import { useVeyraTheme } from '../theme/useVeyraTheme';
import {
    usePomodoroStore,
    POMODORO_DURATIONS,
    type PomodoroMode,
} from '../store/usePomodoroStore';

const MODE_OPTIONS: Array<{ id: PomodoroMode; label: string; microCopy: string }> = [
    {
        id: 'work',
        label: 'Enfoque',
        microCopy: 'Concéntrate en una sola tarea sin distracciones.',
    },
    {
        id: 'shortBreak',
        label: 'Pausa',
        microCopy: 'Descansa unos minutos y despeja la vista.',
    },
    {
        id: 'longBreak',
        label: 'Pausa larga',
        microCopy: 'Tómate un respiro largo para recargar energía.',
    },
];

export const PomodoroHeaderPill: React.FC = () => {
    const { colors, accent, isDark } = useVeyraTheme();
    const {
        mode,
        isRunning,
        endTimeMs,
        remainingSeconds,
        toggleRunning,
        switchMode,
        reset,
        completeCurrentBlock,
    } = usePomodoroStore();

    const [isOpen, setIsOpen] = useState(false);
    const [showHelp, setShowHelp] = useState(false);
    const [, setTick] = useState(0);

    // Tick visual en primer plano cuando el temporizador está corriendo
    useEffect(() => {
        if (!isRunning) return;
        const id = setInterval(() => {
            setTick((t) => (t + 1) % 1000000);
        }, 500);
        return () => clearInterval(id);
    }, [isRunning]);

    const timeLeft =
        isRunning && endTimeMs
            ? Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000))
            : remainingSeconds;

    useEffect(() => {
        if (isRunning && timeLeft <= 0) {
            void completeCurrentBlock();
        }
    }, [isRunning, timeLeft, completeCurrentBlock]);

    const totalDuration = POMODORO_DURATIONS[mode];
    const isActive = isRunning || timeLeft < totalDuration;
    const isWork = mode === 'work';

    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    const progressPercent = Math.min(
        100,
        Math.max(0, Math.round(((totalDuration - timeLeft) / totalDuration) * 100))
    );

    const currentModeOption = MODE_OPTIONS.find((opt) => opt.id === mode) ?? MODE_OPTIONS[0];
    const primaryIdleLabel = isWork ? 'Iniciar enfoque' : 'Tomar descanso';
    const activeAccent = isWork ? accent.primary : '#10b981';

    return (
        <>
            <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setIsOpen(true)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                style={[
                    styles.pillButton,
                    {
                        backgroundColor: isActive
                            ? isWork
                                ? `${accent.primary}1A`
                                : 'rgba(16, 185, 129, 0.14)'
                            : isDark
                              ? 'rgba(255, 255, 255, 0.06)'
                              : 'rgba(0, 0, 0, 0.04)',
                        borderColor: isActive
                            ? isWork
                                ? `${accent.primary}55`
                                : 'rgba(16, 185, 129, 0.45)'
                            : colors.borderSubtle,
                    },
                ]}
            >
                <Timer
                    size={14}
                    color={(isActive ? activeAccent : colors.textSecondary) as any}
                    strokeWidth={2.2}
                />
                {isActive && (
                    <Text
                        style={[
                            styles.pillTimeText,
                            { color: colors.textPrimary },
                        ]}
                    >
                        {formattedTime}
                    </Text>
                )}
            </TouchableOpacity>

            <Modal
                visible={isOpen}
                transparent
                animationType="fade"
                onRequestClose={() => {
                    setShowHelp(false);
                    setIsOpen(false);
                }}
            >
                <Pressable
                    style={styles.backdrop}
                    onPress={() => {
                        setShowHelp(false);
                        setIsOpen(false);
                    }}
                >
                    <Pressable
                        style={[
                            styles.card,
                            {
                                backgroundColor: colors.surfaceCard,
                                borderColor: colors.borderSubtle,
                            },
                        ]}
                        onPress={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <View style={styles.headerRow}>
                            <View style={styles.headerLeft}>
                                <Timer size={16} color={colors.textSecondary as any} />
                                <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
                                    Modo Enfoque
                                </Text>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={() => setShowHelp((prev) => !prev)}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                >
                                    <HelpCircle
                                        size={15}
                                        color={(showHelp ? accent.primary : colors.textMuted) as any}
                                    />
                                </TouchableOpacity>
                            </View>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => {
                                    setShowHelp(false);
                                    setIsOpen(false);
                                }}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <X size={17} color={colors.textMuted as any} />
                            </TouchableOpacity>
                        </View>

                        {/* Help Tooltip Box */}
                        {showHelp && (
                            <View
                                style={[
                                    styles.helpBox,
                                    {
                                        backgroundColor: colors.surfaceElevated,
                                        borderColor: colors.borderSubtle,
                                    },
                                ]}
                            >
                                <Text style={[styles.helpTitle, { color: colors.textPrimary }]}>
                                    Alterna bloques de concentración y descanso para rendir mejor:
                                </Text>
                                <Text style={[styles.helpBullet, { color: colors.textSecondary }]}>
                                    • Enfócate 25 min en una sola tarea.
                                </Text>
                                <Text style={[styles.helpBullet, { color: colors.textSecondary }]}>
                                    • Toma una pausa de 5 min al terminar.
                                </Text>
                                <Text style={[styles.helpBullet, { color: colors.textSecondary }]}>
                                    • Después de varias rondas, toma una pausa larga.
                                </Text>
                            </View>
                        )}

                        {/* Mode Selector */}
                        <View
                            style={[
                                styles.modeRow,
                                {
                                    backgroundColor: colors.surfaceElevated,
                                    borderColor: colors.borderSubtle,
                                },
                            ]}
                        >
                            {MODE_OPTIONS.map((opt) => {
                                const active = mode === opt.id;
                                return (
                                    <TouchableOpacity
                                        key={opt.id}
                                        activeOpacity={0.75}
                                        onPress={() => void switchMode(opt.id)}
                                        style={[
                                            styles.modeTab,
                                            active && {
                                                backgroundColor: colors.surfaceCard,
                                                borderColor: colors.borderSubtle,
                                                borderWidth: 1,
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.modeTabText,
                                                {
                                                    color: active
                                                        ? colors.textPrimary
                                                        : colors.textSecondary,
                                                    fontWeight: active ? '600' : '500',
                                                },
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {opt.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* Timer Display + Dynamic Micro-copy + Progress */}
                        <View style={styles.timerSection}>
                            <Text style={[styles.timerText, { color: colors.textPrimary }]}>
                                {formattedTime}
                            </Text>
                            <Text style={[styles.microCopy, { color: colors.textSecondary }]}>
                                {currentModeOption.microCopy}
                            </Text>
                            <View
                                style={[
                                    styles.progressTrack,
                                    { backgroundColor: colors.surfaceElevated },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.progressFill,
                                        {
                                            width: `${progressPercent}%`,
                                            backgroundColor: activeAccent,
                                        },
                                    ]}
                                />
                            </View>
                        </View>

                        {/* Actions */}
                        <View style={styles.actionsRow}>
                            <TouchableOpacity
                                activeOpacity={0.85}
                                onPress={() => void toggleRunning()}
                                style={[
                                    styles.primaryButton,
                                    isRunning
                                        ? {
                                              backgroundColor: colors.surfaceElevated,
                                              borderColor: colors.borderSubtle,
                                              borderWidth: 1,
                                          }
                                        : {
                                              backgroundColor: accent.primary,
                                          },
                                ]}
                            >
                                {isRunning ? (
                                    <>
                                        <Pause size={14} color={colors.textPrimary as any} />
                                        <Text
                                            style={[
                                                styles.primaryButtonText,
                                                { color: colors.textPrimary },
                                            ]}
                                        >
                                            Pausar
                                        </Text>
                                    </>
                                ) : (
                                    <>
                                        <Play size={14} color="#ffffff" />
                                        <Text
                                            style={[
                                                styles.primaryButtonText,
                                                { color: '#ffffff' },
                                            ]}
                                        >
                                            {primaryIdleLabel}
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.75}
                                onPress={() => void reset()}
                                style={[
                                    styles.resetButton,
                                    {
                                        backgroundColor: colors.surfaceElevated,
                                        borderColor: colors.borderSubtle,
                                    },
                                ]}
                            >
                                <RotateCcw size={15} color={colors.textSecondary as any} />
                            </TouchableOpacity>
                        </View>
                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
};

const styles = StyleSheet.create({
    pillButton: {
        height: 32,
        minWidth: 32,
        paddingHorizontal: 9,
        borderRadius: 16,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
    },
    pillTimeText: {
        fontFamily: 'JetBrains Mono',
        fontSize: 12,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    card: {
        width: '100%',
        maxWidth: 320,
        borderRadius: 20,
        borderWidth: 1,
        padding: 18,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 14,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
    },
    headerTitle: {
        fontSize: 14,
        fontWeight: '600',
    },
    helpBox: {
        borderRadius: 12,
        borderWidth: 1,
        padding: 11,
        marginBottom: 14,
        gap: 4,
    },
    helpTitle: {
        fontSize: 12,
        fontWeight: '600',
        marginBottom: 2,
    },
    helpBullet: {
        fontSize: 11.5,
        lineHeight: 16,
    },
    modeRow: {
        flexDirection: 'row',
        borderRadius: 12,
        borderWidth: 1,
        padding: 4,
        gap: 4,
        marginBottom: 18,
    },
    modeTab: {
        flex: 1,
        paddingVertical: 7,
        paddingHorizontal: 6,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modeTabText: {
        fontSize: 12,
    },
    timerSection: {
        alignItems: 'center',
        marginBottom: 18,
    },
    timerText: {
        fontFamily: 'JetBrains Mono',
        fontSize: 42,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
        letterSpacing: -0.5,
    },
    microCopy: {
        fontSize: 12,
        textAlign: 'center',
        marginTop: 6,
        lineHeight: 16,
    },
    progressTrack: {
        width: '100%',
        height: 4,
        borderRadius: 2,
        marginTop: 14,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 2,
    },
    actionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    primaryButton: {
        flex: 1,
        height: 40,
        borderRadius: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    primaryButtonText: {
        fontSize: 13,
        fontWeight: '600',
    },
    resetButton: {
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
