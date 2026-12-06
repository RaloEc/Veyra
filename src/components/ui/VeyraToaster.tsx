import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    AppState,
    AppStateStatus,
    ActivityIndicator,
    Vibration,
    Platform,
    LayoutChangeEvent,
} from 'react-native';
import Reanimated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withTiming,
    cancelAnimation,
    runOnJS,
    Easing as ReanimatedEasing,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    CheckCircle2,
    XCircle,
    AlertTriangle,
    Info,
    Bell,
    X,
} from '@tamagui/lucide-icons';
import { toastManager, ToastItem, ToastPosition, ToastType } from '../../lib/toast';
import { useVeyraTheme } from '../../theme/useVeyraTheme';

export interface VeyraToasterProps {
    position?: ToastPosition;
    hapticsEnabled?: boolean;
}

const STACK_GAP = 10;
const COLLAPSED_OFFSET = 10;
const SPRING_CONFIG = {
    damping: 20,
    stiffness: 240,
    mass: 0.85,
};

function triggerToastHaptic(type: ToastType, enabled: boolean) {
    if (!enabled || type === 'loading' || type === 'default') return;
    try {
        // Soporte opcional para expo-haptics si está instalado en el build
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const Haptics = require('expo-haptics');
        if (Haptics?.notificationAsync && Haptics?.NotificationFeedbackType) {
            const feedbackType =
                type === 'success'
                    ? Haptics.NotificationFeedbackType.Success
                    : type === 'warning'
                      ? Haptics.NotificationFeedbackType.Warning
                      : type === 'error'
                        ? Haptics.NotificationFeedbackType.Error
                        : null;
            if (feedbackType) {
                Haptics.notificationAsync(feedbackType).catch(() => {});
                return;
            }
        }
    } catch {
        // Fallback ligero nativo en Android cuando expo-haptics no está instalado
    }

    if (Platform.OS === 'android') {
        try {
            if (type === 'error') {
                Vibration.vibrate([0, 28, 40, 28]);
            } else if (type === 'warning') {
                Vibration.vibrate(24);
            } else if (type === 'success') {
                Vibration.vibrate(14);
            }
        } catch {}
    }
}

interface ToastCardProps {
    item: ToastItem;
    index: number;
    totalCount: number;
    isExpanded: boolean;
    position: ToastPosition;
    measuredOffset: number;
    isPausedGlobal: boolean;
    onHeightChange: (id: string, height: number) => void;
    onToggleExpand: () => void;
    onSwipeActiveChange: (active: boolean) => void;
    onDismiss: (id: string, reason: 'manual' | 'auto') => void;
}

const ToastCard = React.memo(function ToastCard({
    item,
    index,
    totalCount,
    isExpanded,
    position,
    measuredOffset,
    isPausedGlobal,
    onHeightChange,
    onToggleExpand,
    onSwipeActiveChange,
    onDismiss,
}: ToastCardProps) {
    const { colors, accent, isDark, isAmoled } = useVeyraTheme();

    const isVisibleInCollapsed = index < 3;
    const isVisible = isExpanded || isVisibleInCollapsed;

    const dragX = useSharedValue(0);
    const dragY = useSharedValue(0);
    const stackY = useSharedValue(0);
    const stackScale = useSharedValue(1);
    const cardOpacity = useSharedValue(0);
    const progress = useSharedValue(1);
    const isDismissingSV = useSharedValue(false);

    // Pausable timer refs
    const remainingMsRef = useRef<number>(item.duration);
    const timerStartAtRef = useRef<number>(Date.now());
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastUpdatedAtRef = useRef<number>(item.updatedAt);

    // Sincronizar animaciones de apilamiento / expansión
    useEffect(() => {
        const direction = position === 'top' ? 1 : -1;
        const targetY = isExpanded
            ? measuredOffset * direction
            : Math.min(index, 2) * COLLAPSED_OFFSET * direction;
        const targetScale = isExpanded ? 1 : Math.max(0.88, 1 - index * 0.045);
        const targetOpacity = !isVisible ? 0 : isExpanded ? 1 : Math.max(0.78, 1 - index * 0.08);

        stackY.value = withSpring(targetY, SPRING_CONFIG);
        stackScale.value = withSpring(targetScale, SPRING_CONFIG);
        cardOpacity.value = withTiming(targetOpacity, { duration: 180 });
    }, [index, isExpanded, isVisible, measuredOffset, position, stackY, stackScale, cardOpacity]);

    // Reiniciar duración cuando se actualiza el toast (e.g. repeatCount o promise resolve)
    useEffect(() => {
        if (lastUpdatedAtRef.current !== item.updatedAt) {
            lastUpdatedAtRef.current = item.updatedAt;
            remainingMsRef.current = item.duration;
            progress.value = 1;
        } else if (!Number.isFinite(remainingMsRef.current) && Number.isFinite(item.duration)) {
            remainingMsRef.current = item.duration;
            progress.value = 1;
        }
    }, [item.updatedAt, item.duration, progress]);

    // Temporizador y barra de progreso pausables
    useEffect(() => {
        if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
        }

        if (!Number.isFinite(item.duration)) {
            cancelAnimation(progress);
            progress.value = 1;
            return;
        }

        const shouldPause = isPausedGlobal || (!isExpanded && index > 0);
        if (shouldPause) {
            const elapsed = Date.now() - timerStartAtRef.current;
            if (elapsed > 0 && elapsed < remainingMsRef.current) {
                remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
            }
            cancelAnimation(progress);
            return;
        }

        const ms = Math.max(0, remainingMsRef.current);
        if (ms <= 0) {
            onDismiss(item.id, 'auto');
            return;
        }

        timerStartAtRef.current = Date.now();
        progress.value = ms / item.duration;
        progress.value = withTiming(0, {
            duration: ms,
            easing: ReanimatedEasing.linear,
        });

        timeoutRef.current = setTimeout(() => {
            onDismiss(item.id, 'auto');
        }, ms);

        return () => {
            if (timeoutRef.current) {
                clearTimeout(timeoutRef.current);
                timeoutRef.current = null;
            }
            const elapsed = Date.now() - timerStartAtRef.current;
            if (elapsed > 0) {
                remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
            }
            cancelAnimation(progress);
        };
    }, [item.id, item.duration, item.updatedAt, isPausedGlobal, isExpanded, index, onDismiss, progress]);

    const handleSwipeDismiss = useCallback(() => {
        onSwipeActiveChange(false);
        onDismiss(item.id, 'manual');
    }, [item.id, onDismiss, onSwipeActiveChange]);

    const panGesture = Gesture.Pan()
        .enabled(item.dismissible)
        .activeOffsetX([-14, 14])
        .activeOffsetY([-14, 14])
        .onStart(() => {
            runOnJS(onSwipeActiveChange)(true);
        })
        .onUpdate(e => {
            'worklet';
            if (isDismissingSV.value) return;
            dragX.value = e.translationX;
            if (position === 'top') {
                dragY.value = e.translationY < 0 ? e.translationY : e.translationY * 0.25;
            } else {
                dragY.value = e.translationY > 0 ? e.translationY : e.translationY * 0.25;
            }
        })
        .onFinalize(e => {
            'worklet';
            if (isDismissingSV.value) return;
            const dismissHorizontal = Math.abs(e.translationX) > 95 || Math.abs(e.velocityX) > 650;
            const dismissVertical =
                position === 'top'
                    ? e.translationY < -42 || e.velocityY < -500
                    : e.translationY > 42 || e.velocityY > 500;

            if (dismissHorizontal || dismissVertical) {
                isDismissingSV.value = true;
                const targetX = dismissHorizontal ? (e.translationX >= 0 ? 380 : -380) : dragX.value;
                const targetY = dismissVertical ? (position === 'top' ? -140 : 140) : dragY.value;
                dragX.value = withTiming(targetX, { duration: 160 });
                dragY.value = withTiming(targetY, { duration: 160 });
                cardOpacity.value = withTiming(0, { duration: 150 }, finished => {
                    if (finished) {
                        runOnJS(handleSwipeDismiss)();
                    }
                });
            } else {
                dragX.value = withSpring(0, SPRING_CONFIG);
                dragY.value = withSpring(0, SPRING_CONFIG);
                runOnJS(onSwipeActiveChange)(false);
            }
        });

    const cardAnimatedStyle = useAnimatedStyle(() => ({
        opacity: cardOpacity.value,
        zIndex: 100 - index,
        transform: [
            { translateY: stackY.value + dragY.value },
            { translateX: dragX.value },
            { scale: stackScale.value },
        ],
    }));

    const progressBarStyle = useAnimatedStyle(() => ({
        transform: [{ scaleX: progress.value }],
    }));

    const semantic = getSemanticStyle(item.type, accent.primary, isDark);

    const cardBg = isAmoled ? '#141414' : isDark ? '#1E2129' : '#FFFFFF';
    const borderCol = isAmoled
        ? 'rgba(255,255,255,0.16)'
        : isDark
          ? 'rgba(255,255,255,0.12)'
          : 'rgba(15,23,42,0.09)';

    const handleLayout = (e: LayoutChangeEvent) => {
        const h = Math.round(e.nativeEvent.layout.height);
        if (h > 0) {
            onHeightChange(item.id, h);
        }
    };

    const renderIcon = () => {
        if (item.type === 'loading') {
            return <ActivityIndicator size="small" color={semantic.color} />;
        }
        const IconComp = semantic.icon;
        return <IconComp size={18} color={semantic.color as any} strokeWidth={2.3} />;
    };

    return (
        <GestureDetector gesture={panGesture}>
            <Reanimated.View
                onLayout={handleLayout}
                pointerEvents={isVisible ? 'auto' : 'none'}
                accessibilityLiveRegion={item.type === 'error' ? 'assertive' : 'polite'}
                style={[
                    styles.cardOuter,
                    position === 'top' ? { top: 0 } : { bottom: 0 },
                    cardAnimatedStyle,
                ]}
            >
                <TouchableOpacity
                    activeOpacity={totalCount > 1 ? 0.92 : 1}
                    disabled={totalCount <= 1}
                    onPress={onToggleExpand}
                    style={[
                        styles.cardSurface,
                        {
                            backgroundColor: cardBg,
                            borderColor: borderCol,
                        },
                    ]}
                >
                    {item.customRender ? (
                        item.customRender(item.id, () => onDismiss(item.id, 'manual'))
                    ) : (
                        <>
                            <View style={styles.cardBodyRow}>
                                <View style={[styles.iconBadge, { backgroundColor: semantic.badgeBg }]}>
                                    {renderIcon()}
                                </View>

                                <View style={styles.textCol}>
                                    <View style={styles.titleRow}>
                                        <Text
                                            style={[styles.titleText, { color: colors.textPrimary }]}
                                            numberOfLines={2}
                                        >
                                            {item.title}
                                        </Text>
                                        {item.repeatCount > 1 && (
                                            <View
                                                style={[
                                                    styles.repeatChip,
                                                    { backgroundColor: semantic.badgeBg },
                                                ]}
                                            >
                                                <Text style={[styles.repeatChipText, { color: semantic.color }]}>
                                                    ×{item.repeatCount}
                                                </Text>
                                            </View>
                                        )}
                                    </View>

                                    {Boolean(item.description) && (
                                        <Text
                                            style={[styles.descText, { color: colors.textSecondary }]}
                                            numberOfLines={3}
                                        >
                                            {item.description}
                                        </Text>
                                    )}

                                    {(item.action || item.cancel) && (
                                        <View style={styles.actionsRow}>
                                            {item.action && (
                                                <TouchableOpacity
                                                    activeOpacity={0.75}
                                                    onPress={() => {
                                                        item.action?.onPress();
                                                        onDismiss(item.id, 'manual');
                                                    }}
                                                    style={[
                                                        styles.actionBtn,
                                                        { backgroundColor: `${semantic.color}1F` },
                                                    ]}
                                                >
                                                    <Text style={[styles.actionBtnText, { color: semantic.color }]}>
                                                        {item.action.label}
                                                    </Text>
                                                </TouchableOpacity>
                                            )}

                                            {item.cancel && (
                                                <TouchableOpacity
                                                    activeOpacity={0.75}
                                                    onPress={() => {
                                                        item.cancel?.onPress();
                                                        onDismiss(item.id, 'manual');
                                                    }}
                                                    style={[
                                                        styles.cancelBtn,
                                                        {
                                                            backgroundColor: isDark
                                                                ? 'rgba(255,255,255,0.07)'
                                                                : 'rgba(15,23,42,0.06)',
                                                        },
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.cancelBtnText,
                                                            { color: colors.textSecondary },
                                                        ]}
                                                    >
                                                        {item.cancel.label}
                                                    </Text>
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                    )}
                                </View>

                                {item.dismissible && item.type !== 'loading' && (
                                    <TouchableOpacity
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        activeOpacity={0.7}
                                        onPress={() => onDismiss(item.id, 'manual')}
                                        style={styles.closeBtn}
                                    >
                                        <X size={15} color={colors.textMuted as any} strokeWidth={2.2} />
                                    </TouchableOpacity>
                                )}
                            </View>

                            {Number.isFinite(item.duration) && (
                                <View style={styles.progressTrack}>
                                    <Reanimated.View
                                        style={[
                                            styles.progressFill,
                                            { backgroundColor: semantic.color },
                                            progressBarStyle,
                                        ]}
                                    />
                                </View>
                            )}
                        </>
                    )}
                </TouchableOpacity>
            </Reanimated.View>
        </GestureDetector>
    );
});

function getSemanticStyle(type: ToastType, accentColor: string, isDark: boolean) {
    switch (type) {
        case 'success':
            return {
                icon: CheckCircle2,
                color: isDark ? '#34D399' : '#059669',
                badgeBg: isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(5, 150, 105, 0.12)',
            };
        case 'error':
            return {
                icon: XCircle,
                color: isDark ? '#FB7185' : '#E11D48',
                badgeBg: isDark ? 'rgba(251, 113, 133, 0.16)' : 'rgba(225, 29, 72, 0.12)',
            };
        case 'warning':
            return {
                icon: AlertTriangle,
                color: isDark ? '#FBBF24' : '#D97706',
                badgeBg: isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(217, 119, 6, 0.12)',
            };
        case 'info':
            return {
                icon: Info,
                color: isDark ? '#38BDF8' : '#0284C7',
                badgeBg: isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(2, 132, 199, 0.12)',
            };
        case 'loading':
            return {
                icon: Bell,
                color: accentColor || '#0D9488',
                badgeBg: `${accentColor || '#0D9488'}1E`,
            };
        case 'default':
        default:
            return {
                icon: Bell,
                color: accentColor || '#0D9488',
                badgeBg: `${accentColor || '#0D9488'}1E`,
            };
    }
}

export function VeyraToaster({ position = 'top', hapticsEnabled = true }: VeyraToasterProps) {
    const insets = useSafeAreaInsets();
    const [toasts, setToasts] = useState<ToastItem[]>(() => toastManager.getToasts());
    const [isExpanded, setIsExpanded] = useState(false);
    const [isSwiping, setIsSwiping] = useState(false);
    const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
    const [heights, setHeights] = useState<Record<string, number>>({});
    const lastHapticKeyRef = useRef<string>('');

    useEffect(() => {
        return toastManager.subscribe(next => {
            setToasts(next);
            if (next.length <= 1) {
                setIsExpanded(false);
            }
            const newest = next[0];
            if (newest && hapticsEnabled && newest.haptic) {
                const hapticKey = `${newest.id}_${newest.updatedAt}_${newest.type}`;
                if (hapticKey !== lastHapticKeyRef.current) {
                    lastHapticKeyRef.current = hapticKey;
                    triggerToastHaptic(newest.type, true);
                }
            }
        });
    }, [hapticsEnabled]);

    useEffect(() => {
        const sub = AppState.addEventListener('change', nextState => {
            setAppState(nextState);
        });
        return () => sub.remove();
    }, []);

    const handleHeightChange = useCallback((id: string, height: number) => {
        setHeights(prev => (prev[id] === height ? prev : { ...prev, [id]: height }));
    }, []);

    const handleToggleExpand = useCallback(() => {
        setIsExpanded(prev => !prev);
    }, []);

    const handleDismiss = useCallback((id: string, reason: 'manual' | 'auto') => {
        toastManager.dismiss(id, reason);
    }, []);

    if (toasts.length === 0) {
        return null;
    }

    // Calcular offsets acumulados reales para la pila expandida
    const offsets: number[] = [];
    let running = 0;
    for (let i = 0; i < toasts.length; i++) {
        offsets.push(running);
        const h = heights[toasts[i].id] || 64;
        running += h + STACK_GAP;
    }

    const isPausedGlobal = isExpanded || isSwiping || appState !== 'active';

    return (
        <View
            pointerEvents="box-none"
            style={[
                StyleSheet.absoluteFill,
                styles.overlayRoot,
                position === 'top'
                    ? { paddingTop: insets.top + 8, justifyContent: 'flex-start' }
                    : { paddingBottom: insets.bottom + 16, justifyContent: 'flex-end' },
            ]}
        >
            <View pointerEvents="box-none" style={styles.stackContainer}>
                {toasts.map((item, index) => (
                    <ToastCard
                        key={item.id}
                        item={item}
                        index={index}
                        totalCount={toasts.length}
                        isExpanded={isExpanded}
                        position={position}
                        measuredOffset={offsets[index] ?? 0}
                        isPausedGlobal={isPausedGlobal}
                        onHeightChange={handleHeightChange}
                        onToggleExpand={handleToggleExpand}
                        onSwipeActiveChange={setIsSwiping}
                        onDismiss={handleDismiss}
                    />
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    overlayRoot: {
        zIndex: 9999,
        elevation: 9999,
        paddingHorizontal: 14,
    },
    stackContainer: {
        position: 'relative',
        width: '100%',
        alignItems: 'center',
    },
    cardOuter: {
        position: 'absolute',
        left: 0,
        right: 0,
        width: '100%',
        maxWidth: 460,
        alignSelf: 'center',
    },
    cardSurface: {
        borderRadius: 16,
        borderWidth: 1,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.16,
        shadowRadius: 14,
        elevation: 8,
    },
    cardBodyRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingHorizontal: 13,
        paddingVertical: 12,
        gap: 11,
    },
    iconBadge: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 1,
    },
    textCol: {
        flex: 1,
        gap: 3,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    titleText: {
        flex: 1,
        fontSize: 13.5,
        fontWeight: '700',
        lineHeight: 18,
    },
    repeatChip: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 8,
    },
    repeatChipText: {
        fontSize: 11,
        fontWeight: '800',
    },
    descText: {
        fontSize: 12.5,
        fontWeight: '400',
        lineHeight: 17,
    },
    actionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
    },
    actionBtn: {
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 9,
    },
    actionBtnText: {
        fontSize: 12.5,
        fontWeight: '700',
    },
    cancelBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 9,
    },
    cancelBtnText: {
        fontSize: 12.5,
        fontWeight: '600',
    },
    closeBtn: {
        padding: 4,
        marginTop: 1,
    },
    progressTrack: {
        height: 2.5,
        width: '100%',
        backgroundColor: 'rgba(148, 163, 184, 0.16)',
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        width: '100%',
        transformOrigin: 'left',
    },
});
