import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Image,
    Animated,
    BackHandler,
    Platform,
    ScrollView,
    Share,
    Easing,
    LayoutAnimation,
    TextInput,
    Modal,
    Alert,
    Linking,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { toast } from '../src/lib/toast';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withTiming,
    withDelay,
    runOnJS,
    interpolate,
    Extrapolation,
    Easing as ReanimatedEasing,
    LinearTransition,
    FadeIn,
    SharedTransition,
} from 'react-native-reanimated';

const reminderSharedTransition = SharedTransition.duration(320);

import ImageViewing from 'react-native-image-viewing';
import RenderHTML from 'react-native-render-html';
import { isToday, isPast, isTomorrow, differenceInMinutes, format, isSameDay, addDays } from 'date-fns';
import { es, enUS } from 'date-fns/locale';
import {
    Clock,
    Zap,
    History,
    Search,
    Check,
    Edit3,
    Trash2,
    X,
    Repeat,
    FileText,
    ChevronLeft,
    ChevronRight,
    Sparkles,
    ShieldAlert,
    Calendar as CalendarIcon,
    List as ListIcon,
    CheckSquare,
    Square,
    Share2,
    Image as ImageIcon,
    Paperclip,
    ChevronDown,
    Plus,
    MapPin,
    Layers,
    Users,
    MoreVertical,
    ExternalLink,
    CheckCircle2,
    AlertCircle,
} from '@tamagui/lucide-icons';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

import { useStore } from '../src/store/useStore';
import { useEventsStore } from '../src/store/useEventsStore';
import { useNotesStore } from '../src/store/useNotesStore';
import { hexWithAlpha, formatEventLocationLabel, extractEventMeetingUrl } from '../src/utils/colorUtils';
import { useSelectionStore } from '../src/store/useSelectionStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Reminder, CalendarEvent, Tag } from '../src/types/db';
import { TagService } from '../src/services/TagService';
import { looksLikeBirthday } from '../src/utils/birthdayDetector';
import { isEventOccurringOnDate } from '../src/services/eventService';
import { expandOccurrences } from '../src/services/recurrence/recurrenceEngine';
import { extractPlainTextFromPages } from '../src/utils/pageUtils';
import { useCardTransitionStore, CardRect } from '../src/store/cardTransitionStore';
import { useVeyraTheme } from '../src/theme/useVeyraTheme';
import { CollapsibleCalendarHeader } from '../src/components/calendar/CollapsibleCalendarHeader';
import {
    VeyraSurface,
    VeyraCard,
    VeyraGlass,
    VeyraButton,
    VeyraIconButton,
    VeyraBadge,
    VeyraIndicator,
    VeyraSectionHeader,
    VeyraDivider,
} from '../src/components/ui';
import NotesScreen from './notes/index';
import { TopBar } from '../src/components/TopBar';
import { BottomTabBar } from '../src/components/layout/BottomTabBar';
import { RecurringDeleteModal } from '../src/components/events/RecurringDeleteModal';
import { useShareEventsStore } from '../src/store/useShareEventsStore';
import { useFoldersStore } from '../src/store/useFoldersStore';

export type TimelineItem =
    | { type: 'event'; event: CalendarEvent; time_ms: number }
    | { type: 'reminder'; item: Reminder; time_ms: number };

export interface AgendaSection {
    key: string;
    title: string;
    count: number;
    isOverdue?: boolean;
    data: TimelineItem[];
    pastData?: Array<{ type: 'event'; event: CalendarEvent; time_ms: number }>;
}

function calculateRiskInfo(dueDate: number, now: number, isDark: boolean, textSecondaryColor: string, overdueText?: string, inTimeText?: string) {
    const diff = differenceInMinutes(dueDate, now);
    const absDiff = Math.abs(diff);

    let shortText = '';
    if (absDiff < 60) {
        shortText = `${absDiff}m`;
    } else if (absDiff < 1440) {
        const h = Math.floor(absDiff / 60);
        const m = absDiff % 60;
        shortText = m > 0 ? `${h}h ${m}m` : `${h}h`;
    } else {
        const d = Math.floor(absDiff / 1440);
        shortText = `${d}d`;
    }

    if (diff < 0) {
        return {
            text: shortText,
            color: isDark ? '#FB7185' : '#E11D48',
            full: overdueText ? overdueText.replace('{time}', shortText) : shortText,
            isOverdue: true,
        };
    }

    const color = diff <= 60 ? (isDark ? '#FBBF24' : '#F59E0B') : textSecondaryColor;
    return {
        text: shortText,
        color,
        full: inTimeText ? inTimeText.replace('{time}', shortText) : shortText,
        isOverdue: false,
    };
}

interface AgendaEventRowProps {
    event: CalendarEvent;
    tags?: Tag[];
    itemTime?: number;
    isLast: boolean;
    isSelected?: boolean;
    isSelectionMode?: boolean;
    isPast?: boolean;
    now: number;
    language: string;
    isDark: boolean;
    colors: any;
    accent: any;
    onPress: (id: string, itemTime?: number) => void;
    onLongPress?: (id: string) => void;
    onOpenMenu?: (event: CalendarEvent, itemTime?: number) => void;
    onPressNote: (noteId: string) => void;
    onEdit: (id: string, itemTime?: number) => void;
    onDeleteDismiss: (id: string) => void;
    onRequestRecurringDelete?: (event: CalendarEvent, itemTime?: number) => void;
}

const AgendaEventRow = React.memo(function AgendaEventRow({
    event,
    itemTime,
    isSelected = false,
    isSelectionMode = false,
    isPast = false,
    now,
    language,
    isDark,
    colors,
    accent,
    onPress,
    onLongPress,
    onOpenMenu,
    onPressNote,
    onEdit,
    onDeleteDismiss,
    onRequestRecurringDelete,
}: AgendaEventRowProps) {
    const isRecurring = Boolean(event.repeat_rule && event.repeat_rule !== 'null');
    const evColor = event.color || '#3B82F6';
    const dateLocale = language === 'es' ? es : enUS;
    const startDate = useMemo(() => new Date(event.start_time_ms), [event.start_time_ms]);
    const targetDate = useMemo(() => (itemTime ? new Date(itemTime) : startDate), [itemTime, startDate]);
    const startStr = useMemo(() => format(startDate, 'HH:mm'), [startDate]);
    const endStr = useMemo(() => format(new Date(event.end_time_ms), 'HH:mm'), [event.end_time_ms]);
    const isTargetToday = useMemo(() => isSameDay(targetDate, new Date(now)), [targetDate, now]);
    const locationLabel = useMemo(() => formatEventLocationLabel(event.location), [event.location]);

    const datePrefix = !isTargetToday
        ? `${format(targetDate, 'd MMM', { locale: dateLocale }).toLowerCase()} · `
        : '';
    const timeText = Boolean(event.is_all_day)
        ? (language === 'es' ? 'Todo el día' : 'All day')
        : `${startStr} - ${endStr}`;
    const metaLine = `${datePrefix}${timeText}${locationLabel ? ` · ${locationLabel}` : ''}${isRecurring ? ' · ↻' : ''}`;

    const isOngoing = useMemo(() => {
        const today = new Date(now);
        if (!isSameDay(targetDate, today)) {
            return false;
        }
        if (!isEventOccurringOnDate(event, today)) return false;
        const s = new Date(today);
        const origS = new Date(event.start_time_ms);
        s.setHours(origS.getHours(), origS.getMinutes(), origS.getSeconds(), origS.getMilliseconds());
        const e = new Date(today);
        const origE = new Date(event.end_time_ms);
        e.setHours(origE.getHours(), origE.getMinutes(), origE.getSeconds(), origE.getMilliseconds());
        return now >= s.getTime() && now <= e.getTime();
    }, [event, now, targetDate]);

    const measuredHeight = useRef(0);
    const translateX = useSharedValue(0);
    const rowOpacity = useSharedValue(1);
    const rowHeight = useSharedValue<number | null>(null);
    const isDismissingSV = useSharedValue(false);
    const isDismissing = useRef(false);
    const dismissTimer = useRef<any>(null);

    useEffect(() => {
        return () => {
            if (dismissTimer.current) {
                clearTimeout(dismissTimer.current);
            }
        };
    }, []);

    const triggerDismiss = useCallback(() => {
        if (isDismissing.current) return;
        isDismissing.current = true;
        isDismissingSV.value = true;
        const initialH = measuredHeight.current > 0 ? measuredHeight.current : 64;
        rowHeight.value = initialH;

        translateX.value = withTiming(
            -380,
            { duration: 200, easing: ReanimatedEasing.out(ReanimatedEasing.cubic) }
        );
        rowOpacity.value = withDelay(
            25,
            withTiming(0, { duration: 180, easing: ReanimatedEasing.out(ReanimatedEasing.quad) })
        );
        rowHeight.value = withDelay(
            35,
            withTiming(0, { duration: 240, easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1) })
        );

        dismissTimer.current = setTimeout(() => {
            onDeleteDismiss(event.id);
        }, 285);
    }, [event.id, onDeleteDismiss]);

    const triggerEdit = useCallback(() => {
        translateX.value = withTiming(0, {
            duration: 220,
            easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1),
        });
        onEdit(event.id, itemTime);
    }, [event.id, itemTime, onEdit]);

    const panGesture = Gesture.Pan()
        .activeOffsetX([-15, 15])
        .failOffsetY([-12, 12])
        .onUpdate((e) => {
            'worklet';
            if (isDismissingSV.value) return;
            translateX.value = e.translationX;
        })
        .onFinalize((e) => {
            'worklet';
            if (isDismissingSV.value) return;
            if (e.translationX < -105) {
                if (isRecurring && onRequestRecurringDelete) {
                    translateX.value = withTiming(0, {
                        duration: 220,
                        easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1),
                    });
                    runOnJS(onRequestRecurringDelete)(event, itemTime);
                } else {
                    isDismissingSV.value = true;
                    runOnJS(triggerDismiss)();
                }
            } else if (e.translationX > 105) {
                runOnJS(triggerEdit)();
            } else {
                translateX.value = withTiming(0, {
                    duration: 220,
                    easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1),
                });
            }
        });

    const collapseAnimatedStyle = useAnimatedStyle(() => {
        'worklet';
        if (rowHeight.value === null) {
            return {};
        }
        return {
            height: rowHeight.value,
            opacity: rowOpacity.value,
        };
    });

    const rowAnimatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: translateX.value }],
    }));

    const bgAnimatedStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        if (tx > 5) {
            const opacity = interpolate(tx, [5, 25, 75], [0, 0.6, 1], Extrapolation.CLAMP);
            return {
                backgroundColor: isDark ? '#1D4ED8' : '#2563EB',
                opacity,
            };
        } else if (tx < -5) {
            const opacity = interpolate(tx, [-75, -25, -5], [1, 0.6, 0], Extrapolation.CLAMP);
            return {
                backgroundColor: isDark ? '#DC2626' : '#EF4444',
                opacity,
            };
        }
        return { opacity: 0 };
    });

    const leftActionStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        const isVisible = tx > 5;
        const opacity = interpolate(tx, [5, 25, 70], [0, 0.45, 1], Extrapolation.CLAMP);
        const scale = interpolate(tx, [5, 30, 85], [0.85, 0.94, 1], Extrapolation.CLAMP);
        return {
            opacity: isVisible ? opacity : 0,
            transform: [{ scale }],
        };
    });

    const rightActionStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        const isVisible = tx < -5;
        const opacity = interpolate(tx, [-70, -25, -5], [1, 0.45, 0], Extrapolation.CLAMP);
        const scale = interpolate(tx, [-85, -30, -5], [1, 0.94, 0.85], Extrapolation.CLAMP);
        return {
            opacity: isVisible ? opacity : 0,
            transform: [{ scale }],
        };
    });

    return (
        <Reanimated.View
            pointerEvents={isDismissing.current ? 'none' : 'auto'}
            style={[styles.collapsibleWrapper, collapseAnimatedStyle]}
            onLayout={(e) => {
                const h = e.nativeEvent.layout.height;
                if (h > 0 && !isDismissing.current) {
                    measuredHeight.current = h;
                }
            }}
        >
            <View collapsable={false} style={styles.agendaRowWrapper}>
                <Reanimated.View style={[styles.swipeActionBg, bgAnimatedStyle]}>
                    <Reanimated.View style={[styles.swipeActionContentLeft, leftActionStyle]}>
                        <Edit3 size={18} color="#FFFFFF" strokeWidth={2.5} />
                        <Text style={styles.swipeActionLabel}>
                            {language === 'es' ? 'Editar' : 'Edit'}
                        </Text>
                    </Reanimated.View>
                    <Reanimated.View style={[styles.swipeActionContentRight, rightActionStyle]}>
                        <Text style={styles.swipeActionLabel}>
                            {language === 'es' ? 'Eliminar' : 'Delete'}
                        </Text>
                        <Trash2 size={18} color="#FFFFFF" strokeWidth={2.5} />
                    </Reanimated.View>
                </Reanimated.View>

                <GestureDetector gesture={panGesture}>
                    <Reanimated.View
                        style={[
                            styles.eventCardSurface,
                            {
                                backgroundColor: hexWithAlpha(evColor, isOngoing ? 0.11 : 0.05),
                                borderColor: isSelected
                                    ? accent.primary
                                    : hexWithAlpha(evColor, isOngoing ? 0.38 : 0.19),
                                opacity: isPast ? 0.65 : 1,
                            },
                            rowAnimatedStyle,
                        ]}
                    >
                        <TouchableOpacity
                            activeOpacity={0.78}
                            onPress={() => {
                                if (!isDismissing.current) {
                                    onPress(event.id, itemTime);
                                }
                            }}
                            onLongPress={() => {
                                if (isSelectionMode && onLongPress) {
                                    onLongPress(event.id);
                                } else if (onOpenMenu) {
                                    onOpenMenu(event, itemTime);
                                } else if (onLongPress) {
                                    onLongPress(event.id);
                                }
                            }}
                            style={styles.eventCardTouchable}
                        >
                            {isSelectionMode && (
                                <View
                                    style={[
                                        styles.selectionCheck,
                                        {
                                            marginRight: 8,
                                            backgroundColor: isSelected ? accent.primary : 'transparent',
                                            borderColor: isSelected ? accent.primary : colors.borderMedium,
                                        },
                                    ]}
                                >
                                    {isSelected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                                </View>
                            )}

                            {/* Barra vertical izquierda de 3dp */}
                            <View style={[styles.eventCardLeftBar, { backgroundColor: evColor }]} />

                            <View style={styles.eventCardCol}>
                                {/* Fila 1: Icono en caja + Título + Badge EN CURSO */}
                                <View style={styles.eventCardRow1}>
                                    <View
                                        style={[
                                            styles.eventCardIconBox,
                                            {
                                                backgroundColor: hexWithAlpha(evColor, 0.13),
                                                borderColor: hexWithAlpha(evColor, 0.21),
                                            },
                                        ]}
                                    >
                                        <CalendarIcon size={10} color={evColor as any} />
                                    </View>

                                    <Text
                                        style={[
                                            styles.eventCardTitle,
                                            { color: isPast ? colors.textMuted : colors.textPrimary },
                                        ]}
                                        numberOfLines={1}
                                        ellipsizeMode="tail"
                                    >
                                        {event.title}
                                    </Text>

                                    {isOngoing && !isPast && (
                                        <View style={[styles.liveBadge, { backgroundColor: hexWithAlpha(evColor, 0.14) }]}>
                                            <View style={[styles.liveDot, { backgroundColor: evColor }]} />
                                            <Text style={[styles.liveBadgeText, { color: evColor }]}>
                                                {language === 'es' ? 'EN CURSO' : 'LIVE'}
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                {/* Fila 2: Metadatos + icono discreto de nota */}
                                <View style={styles.eventCardRow2}>
                                    <Text
                                        style={[styles.eventCardMetaText, { color: colors.textSecondary }]}
                                        numberOfLines={1}
                                        ellipsizeMode="tail"
                                    >
                                        {metaLine}
                                    </Text>

                                    {event.note_id ? (
                                        <TouchableOpacity
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            activeOpacity={0.7}
                                            onPress={(e) => {
                                                if (e && e.stopPropagation) e.stopPropagation();
                                                onPressNote(event.note_id!);
                                            }}
                                            style={styles.eventCardNoteBtn}
                                        >
                                            <FileText size={12} color={colors.textMuted as any} />
                                        </TouchableOpacity>
                                    ) : null}
                                </View>
                            </View>
                        </TouchableOpacity>
                    </Reanimated.View>
                </GestureDetector>
            </View>
        </Reanimated.View>
    );
});

interface AgendaReminderRowProps {
    item: Reminder;
    tags?: Tag[];
    linkedNote?: { id: string; title: string } | null;
    linkedEvent?: { id: string; title: string; color?: string | null } | null;
    isLast: boolean;
    isSelected: boolean;
    isSelectionMode: boolean;
    isSubtasksExpanded: boolean;
    language: string;
    isDark: boolean;
    isAmoled: boolean;
    colors: any;
    accent: any;
    now: number;
    onPressRow: (id: string) => void;
    onLongPressRow: (id: string) => void;
    onOpenMenu: (item: Reminder) => void;
    onPressNote: (noteId: string) => void;
    onPressEvent: (eventId: string) => void;
    onToggleCardSubtasks: (id: string, e?: any) => void;
    onToggleSubtask: (reminderId: string, subtaskId: string) => void;
    onCompleteDismiss: (id: string) => void;
    onUncomplete?: (id: string) => void;
    onDeleteDismiss: (id: string) => void;
}

const AgendaReminderRow = React.memo(function AgendaReminderRow({
    item,
    tags,
    linkedNote,
    linkedEvent,
    isSelected,
    isSelectionMode,
    isSubtasksExpanded,
    language,
    isDark,
    isAmoled,
    colors,
    accent,
    now,
    onPressRow,
    onLongPressRow,
    onOpenMenu,
    onPressNote,
    onPressEvent,
    onToggleCardSubtasks,
    onToggleSubtask,
    onCompleteDismiss,
    onUncomplete,
    onDeleteDismiss,
}: AgendaReminderRowProps) {
    const isCompleted = item.status === 'completed';
    const isCritical = item.control_level === 'critical' || item.priority === 3;
    const isSnoozed = !isCompleted && (item.status === 'snoozed' || Boolean(item.snooze_until_ms && item.snooze_until_ms > now));
    const dateLocale = language === 'es' ? es : enUS;

    const { subtasksList, completedSubtasks } = useMemo(() => {
        if (!item.subtasks) return { subtasksList: [], completedSubtasks: 0 };
        try {
            const parsed = JSON.parse(item.subtasks);
            if (Array.isArray(parsed)) {
                return { subtasksList: parsed, completedSubtasks: parsed.filter((s: any) => s.completed).length };
            }
        } catch { }
        return { subtasksList: [], completedSubtasks: 0 };
    }, [item.subtasks]);

    const totalAttachments = useMemo(() => {
        if (!item.attachments) return 0;
        try {
            const parsed = JSON.parse(item.attachments);
            return Array.isArray(parsed) ? parsed.length : 0;
        } catch {
            return 0;
        }
    }, [item.attachments]);

    const hasRepeat = useMemo(() => {
        if (!item.repeat_rule) return false;
        try {
            const rule = JSON.parse(item.repeat_rule);
            return Boolean(rule.type && rule.type !== 'none');
        } catch {
            return false;
        }
    }, [item.repeat_rule]);

    const { formattedTime, statusLabel, statusColor } = useMemo(() => {
        const dueDate = new Date(item.due_date_ms);
        const hm = format(dueDate, 'HH:mm');
        const prefix = !isToday(dueDate) ? `${format(dueDate, 'd MMM', { locale: dateLocale }).toLowerCase()} • ` : '';

        if (isCompleted) {
            return {
                formattedTime: `${prefix}${hm}`,
                statusLabel: language === 'es' ? '• Hecho' : '• Done',
                statusColor: colors.textMuted,
            };
        }

        if (isSnoozed) {
            const snoozeTarget = item.snooze_until_ms && item.snooze_until_ms > now ? item.snooze_until_ms : item.due_date_ms;
            const mins = Math.max(1, differenceInMinutes(snoozeTarget, now));
            return {
                formattedTime: `${prefix}${hm}`,
                statusLabel: language === 'es' ? `• Pospuesto (${mins}m)` : `• Snoozed (${mins}m)`,
                statusColor: '#FBBF24',
            };
        }

        const diffMin = differenceInMinutes(item.due_date_ms, now);
        if (diffMin < 0) {
            return {
                formattedTime: `${prefix}${hm}`,
                statusLabel: language === 'es' ? '• Vencido' : '• Overdue',
                statusColor: '#FB7185',
            };
        }
        if (diffMin < 60) {
            const mins = Math.max(1, diffMin);
            return {
                formattedTime: `${prefix}${hm}`,
                statusLabel: language === 'es' ? `• En ${mins}m` : `• In ${mins}m`,
                statusColor: '#FBBF24',
            };
        }
        if (diffMin < 1440) {
            const hrs = Math.max(1, Math.floor(diffMin / 60));
            return {
                formattedTime: `${prefix}${hm}`,
                statusLabel: language === 'es' ? `• En ${hrs}h` : `• In ${hrs}h`,
                statusColor: colors.textSecondary,
            };
        }
        const days = Math.max(1, Math.floor(diffMin / 1440));
        return {
            formattedTime: `${prefix}${hm}`,
            statusLabel: language === 'es' ? `• En ${days}d` : `• In ${days}d`,
            statusColor: colors.textSecondary,
        };
    }, [item.due_date_ms, item.snooze_until_ms, isCompleted, isSnoozed, now, language, dateLocale, colors.textMuted, colors.textSecondary]);

    const measuredHeight = useRef(0);
    const translateX = useSharedValue(0);
    const rowOpacity = useSharedValue(1);
    const rowHeight = useSharedValue<number | null>(null);
    const isDismissingSV = useSharedValue(false);
    const isDismissing = useRef(false);
    const dismissTimer = useRef<any>(null);

    useEffect(() => {
        return () => {
            if (dismissTimer.current) {
                clearTimeout(dismissTimer.current);
            }
        };
    }, []);

    const triggerDismiss = useCallback((action: 'complete' | 'delete') => {
        if (isDismissing.current) return;
        isDismissing.current = true;
        isDismissingSV.value = true;
        const initialH = measuredHeight.current > 0 ? measuredHeight.current : 64;
        rowHeight.value = initialH;
        const targetX = action === 'complete' ? 380 : -380;

        translateX.value = withTiming(
            targetX,
            { duration: 200, easing: ReanimatedEasing.out(ReanimatedEasing.cubic) }
        );
        rowOpacity.value = withDelay(
            25,
            withTiming(0, { duration: 180, easing: ReanimatedEasing.out(ReanimatedEasing.quad) })
        );
        rowHeight.value = withDelay(
            35,
            withTiming(0, { duration: 240, easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1) })
        );

        dismissTimer.current = setTimeout(() => {
            if (action === 'complete') {
                onCompleteDismiss(item.id);
            } else {
                onDeleteDismiss(item.id);
            }
        }, 285);
    }, [item.id, onCompleteDismiss, onDeleteDismiss]);

    const panGesture = Gesture.Pan()
        .enabled(!isSelectionMode)
        .activeOffsetX([-15, 15])
        .failOffsetY([-12, 12])
        .onUpdate((event) => {
            'worklet';
            if (isDismissingSV.value) return;
            translateX.value = event.translationX;
        })
        .onFinalize((event) => {
            'worklet';
            if (isDismissingSV.value) return;
            if (event.translationX > 105) {
                isDismissingSV.value = true;
                runOnJS(triggerDismiss)('complete');
            } else if (event.translationX < -105) {
                isDismissingSV.value = true;
                runOnJS(triggerDismiss)('delete');
            } else {
                translateX.value = withTiming(0, {
                    duration: 220,
                    easing: ReanimatedEasing.bezier(0.25, 1, 0.5, 1),
                });
            }
        });

    const collapseAnimatedStyle = useAnimatedStyle(() => {
        'worklet';
        if (rowHeight.value === null) {
            return {};
        }
        return {
            height: rowHeight.value,
            opacity: rowOpacity.value,
        };
    });

    const rowAnimatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: translateX.value }],
    }));

    const bgAnimatedStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        if (tx > 5) {
            const opacity = interpolate(tx, [5, 25, 75], [0, 0.6, 1], Extrapolation.CLAMP);
            return {
                backgroundColor: isDark ? '#059669' : '#10B981',
                opacity,
            };
        } else if (tx < -5) {
            const opacity = interpolate(tx, [-75, -25, -5], [1, 0.6, 0], Extrapolation.CLAMP);
            return {
                backgroundColor: isDark ? '#DC2626' : '#EF4444',
                opacity,
            };
        }
        return {
            opacity: 0,
        };
    });

    const leftActionStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        const isVisible = tx > 5;
        const opacity = interpolate(tx, [5, 25, 70], [0, 0.45, 1], Extrapolation.CLAMP);
        const scale = interpolate(tx, [5, 30, 85], [0.85, 0.94, 1], Extrapolation.CLAMP);
        return {
            opacity: isVisible ? opacity : 0,
            transform: [{ scale }],
        };
    });

    const rightActionStyle = useAnimatedStyle(() => {
        'worklet';
        const tx = translateX.value;
        const isVisible = tx < -5;
        const opacity = interpolate(tx, [-70, -25, -5], [1, 0.45, 0], Extrapolation.CLAMP);
        const scale = interpolate(tx, [-85, -30, -5], [1, 0.94, 0.85], Extrapolation.CLAMP);
        return {
            opacity: isVisible ? opacity : 0,
            transform: [{ scale }],
        };
    });

    const hasChipsRow =
        subtasksList.length > 0 ||
        hasRepeat ||
        totalAttachments > 0 ||
        Boolean(linkedNote) ||
        Boolean(linkedEvent) ||
        Boolean(tags && tags.length > 0);

    const cardBg = isAmoled ? '#000000' : (isDark ? colors.surfaceCard : '#FFFFFF');
    const cardBorder = isSelected
        ? accent.primary
        : (isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0');
    const chipBg = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)';
    const chipBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';

    return (
        <Reanimated.View
            pointerEvents={isDismissing.current ? 'none' : 'auto'}
            style={[styles.collapsibleWrapper, collapseAnimatedStyle]}
            onLayout={(e) => {
                const h = e.nativeEvent.layout.height;
                if (h > 0 && !isDismissing.current) {
                    measuredHeight.current = h;
                }
            }}
        >
            <View collapsable={false} style={styles.agendaRowWrapper}>
                <Reanimated.View style={[styles.swipeActionBg, bgAnimatedStyle]}>
                    <Reanimated.View style={[styles.swipeActionContentLeft, leftActionStyle]}>
                        <Check size={18} color="#FFFFFF" strokeWidth={3} />
                        <Text style={styles.swipeActionLabel}>
                            {language === 'es' ? 'Completar' : 'Complete'}
                        </Text>
                    </Reanimated.View>
                    <Reanimated.View style={[styles.swipeActionContentRight, rightActionStyle]}>
                        <Text style={styles.swipeActionLabel}>
                            {language === 'es' ? 'Eliminar' : 'Delete'}
                        </Text>
                        <Trash2 size={18} color="#FFFFFF" strokeWidth={2.5} />
                    </Reanimated.View>
                </Reanimated.View>

                <GestureDetector gesture={panGesture}>
                    <Reanimated.View
                        sharedTransitionTag={`reminder-card-${item.id}`}
                        sharedTransitionStyle={reminderSharedTransition}
                        style={[
                            styles.reminderCardSurface,
                            {
                                backgroundColor: cardBg,
                                borderColor: cardBorder,
                                opacity: isCompleted ? 0.55 : 1,
                            },
                            rowAnimatedStyle,
                        ]}
                    >
                        <TouchableOpacity
                            activeOpacity={0.78}
                            onPress={() => {
                                if (!isDismissing.current) {
                                    onPressRow(item.id);
                                }
                            }}
                            onLongPress={() => onLongPressRow(item.id)}
                            style={styles.reminderCardCol}
                        >
                            {/* Fila 1: Checkbox circular (16dp) + Título + ALTA + Compartido + Menú 3 puntos */}
                            <View style={styles.reminderCardRow1}>
                                {isSelectionMode ? (
                                    <View
                                        style={[
                                            styles.reminderCheckboxCircle,
                                            {
                                                backgroundColor: isSelected ? accent.primary : 'transparent',
                                                borderColor: isSelected ? accent.primary : colors.borderMedium,
                                            },
                                        ]}
                                    >
                                        {isSelected && <Check size={10} color="#FFFFFF" strokeWidth={3} />}
                                    </View>
                                ) : (
                                    <TouchableOpacity
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        activeOpacity={0.7}
                                        onPress={(e) => {
                                            if (e && e.stopPropagation) e.stopPropagation();
                                            if (isCompleted) {
                                                onUncomplete?.(item.id);
                                            } else {
                                                triggerDismiss('complete');
                                            }
                                        }}
                                        style={[
                                            styles.reminderCheckboxCircle,
                                            isCompleted
                                                ? { backgroundColor: accent.primary, borderColor: accent.primary }
                                                : isCritical
                                                    ? { borderColor: '#FB7185', backgroundColor: 'rgba(251, 113, 133, 0.10)' }
                                                    : { borderColor: isDark ? 'rgba(255, 255, 255, 0.28)' : '#CBD5E1', backgroundColor: 'transparent' },
                                        ]}
                                    >
                                        {isCompleted && <Check size={10} color="#FFFFFF" strokeWidth={3} />}
                                    </TouchableOpacity>
                                )}

                                <Text
                                    style={[
                                        styles.reminderCardTitle,
                                        {
                                            color: isCompleted ? colors.textMuted : colors.textPrimary,
                                            textDecorationLine: isCompleted ? 'line-through' : 'none',
                                        },
                                    ]}
                                    numberOfLines={1}
                                    ellipsizeMode="tail"
                                >
                                    {item.title}
                                </Text>

                                {isCritical && !isCompleted && (
                                    <View style={styles.altaBadge}>
                                        <Text style={styles.altaBadgeText}>
                                            {language === 'es' ? 'ALTA' : 'HIGH'}
                                        </Text>
                                    </View>
                                )}

                                {(item.is_shared === 1 || item.shared_owner_id) && (
                                    <View style={styles.sharedOwnerWrap}>
                                        <Users size={10} color={accent.primary as any} strokeWidth={2.4} />
                                        {Boolean(item.shared_owner_name) && (
                                            <Text
                                                style={[styles.sharedOwnerText, { color: colors.textSecondary }]}
                                                numberOfLines={1}
                                                ellipsizeMode="tail"
                                            >
                                                {item.shared_owner_name}
                                            </Text>
                                        )}
                                    </View>
                                )}

                                {!isSelectionMode && (
                                    <TouchableOpacity
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        activeOpacity={0.7}
                                        onPress={(e) => {
                                            if (e && e.stopPropagation) e.stopPropagation();
                                            onOpenMenu(item);
                                        }}
                                        style={styles.cardMoreBtn}
                                    >
                                        <MoreVertical size={13} color={colors.textMuted as any} />
                                    </TouchableOpacity>
                                )}
                            </View>

                            {/* Fila 2: Reloj 10dp + Hora Monospace 10.5sp + Estado relativo 9.5sp */}
                            <View style={styles.reminderCardRow2}>
                                <Clock size={10} color={statusColor as any} />
                                <Text style={[styles.reminderMonoTime, { color: colors.textSecondary }]}>
                                    {formattedTime}
                                </Text>
                                <Text style={[styles.reminderStatusText, { color: statusColor }]} numberOfLines={1}>
                                    {statusLabel}
                                </Text>
                            </View>

                            {/* Fila 3: Chips con wrap (solo si hay datos) */}
                            {hasChipsRow && (
                                <View style={styles.reminderChipsWrap}>
                                    {subtasksList.length > 0 && (
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            onPress={(e) => onToggleCardSubtasks(item.id, e)}
                                            style={[
                                                styles.webMetaChip,
                                                {
                                                    backgroundColor: isSubtasksExpanded ? hexWithAlpha(accent.primary, 0.14) : chipBg,
                                                    borderColor: isSubtasksExpanded ? hexWithAlpha(accent.primary, 0.30) : chipBorder,
                                                },
                                            ]}
                                        >
                                            <CheckSquare size={10} color={accent.primary as any} />
                                            <Text style={[styles.webMetaChipText, { color: colors.textSecondary }]}>
                                                {completedSubtasks}/{subtasksList.length}
                                            </Text>
                                            <ChevronDown
                                                size={10}
                                                color={colors.textMuted as any}
                                                style={{ transform: [{ rotate: isSubtasksExpanded ? '180deg' : '0deg' }] }}
                                            />
                                        </TouchableOpacity>
                                    )}

                                    {hasRepeat && (
                                        <View style={[styles.webMetaChip, { backgroundColor: chipBg, borderColor: chipBorder }]}>
                                            <Repeat size={10} color={accent.primary as any} />
                                            <Text style={[styles.webMetaChipText, { color: colors.textSecondary }]}>
                                                {language === 'es' ? 'Repetir' : 'Repeat'}
                                            </Text>
                                        </View>
                                    )}

                                    {totalAttachments > 0 && (
                                        <View style={[styles.webMetaChip, { backgroundColor: chipBg, borderColor: chipBorder }]}>
                                            <Paperclip size={10} color={colors.textMuted as any} />
                                            <Text style={[styles.webMetaChipText, { color: colors.textSecondary }]}>
                                                {totalAttachments}
                                            </Text>
                                        </View>
                                    )}

                                    {linkedNote && (
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            onPress={(e) => {
                                                if (e && e.stopPropagation) e.stopPropagation();
                                                onPressNote(linkedNote.id);
                                            }}
                                            style={[styles.webMetaChip, { backgroundColor: chipBg, borderColor: chipBorder, maxWidth: 150 }]}
                                        >
                                            <FileText size={10} color={accent.primary as any} />
                                            <Text
                                                style={[styles.webMetaChipText, { color: colors.textSecondary, flexShrink: 1 }]}
                                                numberOfLines={1}
                                                ellipsizeMode="tail"
                                            >
                                                {linkedNote.title || (language === 'es' ? 'Nota' : 'Note')}
                                            </Text>
                                        </TouchableOpacity>
                                    )}

                                    {linkedEvent && (
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            onPress={(e) => {
                                                if (e && e.stopPropagation) e.stopPropagation();
                                                onPressEvent(linkedEvent.id);
                                            }}
                                            style={[styles.webMetaChip, { backgroundColor: chipBg, borderColor: chipBorder, maxWidth: 150 }]}
                                        >
                                            <View style={[styles.linkedEventDot, { backgroundColor: linkedEvent.color || '#3B82F6' }]} />
                                            <CalendarIcon size={10} color={accent.primary as any} />
                                            <Text
                                                style={[styles.webMetaChipText, { color: colors.textSecondary, flexShrink: 1 }]}
                                                numberOfLines={1}
                                                ellipsizeMode="tail"
                                            >
                                                {linkedEvent.title}
                                            </Text>
                                        </TouchableOpacity>
                                    )}

                                    {tags && tags.length > 0 && tags.slice(0, 2).map(tag => (
                                        <View
                                            key={tag.id}
                                            style={[
                                                styles.webMetaChip,
                                                {
                                                    backgroundColor: chipBg,
                                                    borderColor: tag.color ? `${tag.color}40` : chipBorder,
                                                },
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.webMetaChipText,
                                                    { color: tag.color || accent.primary },
                                                ]}
                                                numberOfLines={1}
                                            >
                                                #{tag.name}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </TouchableOpacity>

                        {/* Acordeón inline de subtareas */}
                        {isSubtasksExpanded && subtasksList.length > 0 && (
                            <View style={[styles.agendaRowSubtasksBox, { borderTopColor: colors.borderSubtle }]}>
                                {subtasksList.map((st: any) => (
                                    <TouchableOpacity
                                        key={st.id}
                                        activeOpacity={0.7}
                                        style={styles.agendaRowSubtaskItem}
                                        onPress={(e) => {
                                            if (e && e.stopPropagation) e.stopPropagation();
                                            onToggleSubtask(item.id, st.id);
                                        }}
                                    >
                                        <View
                                            style={[
                                                styles.cardSubtaskCheckbox,
                                                st.completed
                                                    ? { backgroundColor: isDark ? '#34D399' : '#10B981', borderColor: isDark ? '#34D399' : '#10B981' }
                                                    : { borderColor: colors.borderMedium },
                                            ]}
                                        >
                                            {st.completed && <Check size={8} color="#FFFFFF" strokeWidth={3} />}
                                        </View>
                                        <Text
                                            style={[
                                                styles.agendaRowSubtaskText,
                                                {
                                                    color: st.completed ? colors.textMuted : colors.textPrimary,
                                                    textDecorationLine: st.completed ? 'line-through' : 'none',
                                                },
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {st.title}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                    </Reanimated.View>
                </GestureDetector>
            </View>
        </Reanimated.View>
    );
});

export default function HomeScreen() {
    const router = useRouter();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const {
        reminders,
        loadReminders,
        markAsCompleted,
        markAsPending,
        markRemindersAsCompleted,
        snoozeReminder,
        snoozeRemindersBatch,
        deleteReminder,
        deleteReminders,
        history,
        loadHistory,
        onboardingCompleted,
        isHydrated,
        detailReminder,
        setDetailReminder,
        language,
        toggleSubtask,
        triggerSync,
        allTags,
        itemTagsMap,
        loadTags,
    } = useStore();

    const {
        events,
        eventsForSelectedDate,
        loadAllEvents,
        loadEventsForDate,
        deleteEvent,
        deleteEventOccurrence,
        updateEvent,
    } = useEventsStore();

    const notes = useNotesStore(state => state.notes);

    const { colors, typography, radii, spacing, accent, isDark, isAmoled, getControlLevelColor } = useVeyraTheme();

    const [agendaFilter, setAgendaFilter] = useState<'all' | 'reminders' | 'events' | 'birthdays'>('all');
    const [selectedTagSlugs, setSelectedTagSlugs] = useState<string[]>([]);
    const [now, setNow] = useState(Date.now());
    const [galleryImages, setGalleryImages] = useState<{ uri: string }[]>([]);
    const [galleryVisible, setGalleryVisible] = useState(false);
    const [galleryIndex, setGalleryIndex] = useState(0);
    const [showLeftArrow, setShowLeftArrow] = useState(false);
    const [showRightArrow, setShowRightArrow] = useState(false);
    const [selectedReminders, setSelectedReminders] = useState<string[]>([]);
    const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
    const totalSelectedCount = selectedReminders.length + selectedEvents.length;
    const isSelectionMode = totalSelectedCount > 0;
    const [isBulkDeleteConfirmVisible, setIsBulkDeleteConfirmVisible] = useState(false);
    const [recurringDeleteTarget, setRecurringDeleteTarget] = useState<{ event: CalendarEvent; itemTime?: number } | null>(null);
    const [isSnoozeModalVisible, setIsSnoozeModalVisible] = useState(false);
    const [selectedCalendarDate, setSelectedCalendarDate] = useState<Date | null>(null);
    const [expandedSubtaskCardIds, setExpandedSubtaskCardIds] = useState<Record<string, boolean>>({});
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [showPastTodayEvents, setShowPastTodayEvents] = useState(false);
    const [showCompletedSection, setShowCompletedSection] = useState(false);
    const [contextMenuTarget, setContextMenuTarget] = useState<
        | { type: 'reminder'; item: Reminder }
        | { type: 'event'; event: CalendarEvent; itemTime?: number }
        | null
    >(null);
    const [pendingDeleteIds, setPendingDeleteIds] = useState<Record<string, boolean>>({});
    const pendingDeleteRef = useRef<{ type: 'reminder' | 'event'; id: string; title: string } | null>(null);

    const notesById = useMemo(() => {
        const map: Record<string, { id: string; title: string }> = {};
        for (const n of notes) {
            if (!n.deleted) {
                map[n.id] = { id: n.id, title: n.title || '' };
            }
        }
        return map;
    }, [notes]);

    const eventsById = useMemo(() => {
        const map: Record<string, { id: string; title: string; color?: string | null }> = {};
        for (const ev of events) {
            if (!ev.deleted) {
                map[ev.id] = { id: ev.id, title: ev.title, color: ev.color };
            }
        }
        return map;
    }, [events]);

    const selectionAnim = useRef(new Animated.Value(0)).current;
    const completeButtonAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        LayoutAnimation.configureNext({
            duration: 180,
            create: {
                type: LayoutAnimation.Types.easeInEaseOut,
                property: LayoutAnimation.Properties.opacity,
            },
            update: {
                type: LayoutAnimation.Types.easeInEaseOut,
            },
            delete: {
                type: LayoutAnimation.Types.easeInEaseOut,
                property: LayoutAnimation.Properties.opacity,
            },
        });
        Animated.timing(selectionAnim, {
            toValue: isSelectionMode ? 1 : 0,
            duration: isSelectionMode ? 200 : 150,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [isSelectionMode]);

    const pillOpacity = selectionAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' });
    const pillTranslateY = selectionAnim.interpolate({ inputRange: [0, 1], outputRange: [20, 0], extrapolate: 'clamp' });
    const pillScale = selectionAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1], extrapolate: 'clamp' });

    // ─── Carga y persistencia de filtros y tags ───
    useEffect(() => {
        (async () => {
            try {
                const savedType =
                    (await AsyncStorage.getItem('@kuraly_home_type_filter')) ??
                    (await AsyncStorage.getItem('@veyra_home_type_filter'));
                if (savedType && ['all', 'reminders', 'events', 'birthdays'].includes(savedType)) {
                    setAgendaFilter(savedType as any);
                }
                const savedTags =
                    (await AsyncStorage.getItem('@kuraly_home_tag_filters')) ??
                    (await AsyncStorage.getItem('@veyra_home_tag_filters'));
                if (savedTags) {
                    const parsed = JSON.parse(savedTags);
                    if (Array.isArray(parsed)) setSelectedTagSlugs(parsed);
                }
            } catch (err) {
                console.warn('Error loading home filters from storage:', err);
            }
        })();
    }, []);

    const reloadTags = useCallback(async () => {
        await loadTags();
    }, [loadTags]);

    useFocusEffect(
        useCallback(() => {
            reloadTags();
        }, [reloadTags])
    );

    const handleSelectAgendaFilter = useCallback((filter: 'all' | 'reminders' | 'events' | 'birthdays') => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setAgendaFilter(filter);
        AsyncStorage.setItem('@kuraly_home_type_filter', filter).catch(() => { });
    }, []);

    const handleToggleTagFilter = useCallback((slug: string) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setSelectedTagSlugs(prev => {
            const next = prev.includes(slug) ? prev.filter(s => s !== slug) : [...prev, slug];
            AsyncStorage.setItem('@kuraly_home_tag_filters', JSON.stringify(next)).catch(() => { });
            return next;
        });
    }, []);

    const handleClearTagFilters = useCallback(() => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setSelectedTagSlugs([]);
        AsyncStorage.removeItem('@kuraly_home_tag_filters').catch(() => { });
        AsyncStorage.removeItem('@veyra_home_tag_filters').catch(() => { });
    }, []);


    const toggleCardSubtasks = (id: string, e?: any) => {
        if (e && e.stopPropagation) {
            e.stopPropagation();
        }
        setExpandedSubtaskCardIds(prev => ({
            ...prev,
            [id]: !prev[id],
        }));
    };

    const listAnimOpacity = useRef(new Animated.Value(1)).current;

    const mainActiveTab = useStore(state => state.mainActiveTab);
    const [hasOpenedNotes, setHasOpenedNotes] = useState(mainActiveTab === 'notes');

    useEffect(() => {
        if (mainActiveTab === 'notes' && !hasOpenedNotes) {
            setHasOpenedNotes(true);
        }
    }, [mainActiveTab, hasOpenedNotes]);

    const tabCrossfadeProgress = useSharedValue(mainActiveTab === 'notes' ? 1 : 0);

    useEffect(() => {
        tabCrossfadeProgress.value = withTiming(mainActiveTab === 'notes' ? 1 : 0, {
            duration: 220,
            easing: ReanimatedEasing.bezier(0.25, 0.1, 0.25, 1),
        });
    }, [mainActiveTab]);

    const remindersCrossfadeStyle = useAnimatedStyle(() => ({
        opacity: 1 - tabCrossfadeProgress.value,
    }));

    const notesCrossfadeStyle = useAnimatedStyle(() => ({
        opacity: tabCrossfadeProgress.value,
    }));

    useEffect(() => {
        // Transición suave de contenido sin destello brusco a negro/blanco
        listAnimOpacity.setValue(0.4);
        Animated.timing(listAnimOpacity, {
            toValue: 1,
            duration: 220,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [selectedCalendarDate]);

    useEffect(() => {
        if (isHydrated && !onboardingCompleted) {
            router.replace('/onboarding');
        }
    }, [isHydrated, onboardingCompleted]);

    useEffect(() => {
        if (!isHydrated) return;
        loadHistory();
        loadReminders();
        loadAllEvents();
        loadTags();
        loadEventsForDate(selectedCalendarDate || new Date());
        const interval = setInterval(() => {
            setNow(Date.now());
        }, 1000 * 60);
        return () => clearInterval(interval);
    }, [isHydrated]);

    useFocusEffect(
        useCallback(() => {
            if (!isHydrated) return;
            const { isRemindersDirty, reminders: currentReminders, loadReminders } = useStore.getState();
            const { isEventsDirty, events: currentEvents, loadAllEvents, loadEventsForDate } = useEventsStore.getState();

            // Caché inteligente: solo consultar SQLite si los datos están marcados como sucios o en la primera carga
            if (isRemindersDirty) {
                loadReminders();
            }
            if (isEventsDirty) {
                loadAllEvents();
                loadEventsForDate(selectedCalendarDate || new Date());
            }
        }, [selectedCalendarDate, isHydrated])
    );

    const sortedReminders = useMemo(() => {
        return [...reminders].sort((a, b) => a.due_date_ms - b.due_date_ms);
    }, [reminders]);

    const nextNowReminder = useMemo(() => {
        return sortedReminders.find(r => r.status === 'pending') || null;
    }, [sortedReminders]);

    const nowMs = now;

    // One UI Integrated Daily Briefing Context
    const locale = language === 'es' ? es : enUS;

    const listData = useMemo(() => {
        const sections: AgendaSection[] = [];

        const itemMatchesFilters = (
            itemType: 'event' | 'reminder',
            item: CalendarEvent | Reminder
        ) => {
            if (pendingDeleteIds[item.id]) return false;

            // 1. Filtro por tags (lógica OR)
            if (selectedTagSlugs.length > 0) {
                const itemTags = itemTagsMap[item.id] || [];
                const hasMatchingTag = itemTags.some(t => selectedTagSlugs.includes(t.slug));
                if (!hasMatchingTag) return false;
            }

            // 2. Filtro por tipo
            if (agendaFilter === 'all') return true;
            if (agendaFilter === 'reminders') return itemType === 'reminder';
            if (agendaFilter === 'events') return itemType === 'event';
            if (agendaFilter === 'birthdays') {
                if (itemType === 'event') {
                    const ev = item as CalendarEvent;
                    return Boolean(ev.is_birthday_like || looksLikeBirthday(ev.title));
                } else {
                    return looksLikeBirthday(item.title);
                }
            }
            return true;
        };

        // ─── Búsqueda en tiempo real ───
        if (searchQuery.trim().length > 0) {
            const query = searchQuery.trim().toLowerCase();
            const matchingReminders = sortedReminders.filter(r => {
                if (pendingDeleteIds[r.id]) return false;
                const titleMatch = r.title?.toLowerCase().includes(query);
                const descMatch = r.description?.toLowerCase().includes(query);
                return (titleMatch || descMatch) && r.status === 'pending';
            });
            const matchingEvents = events.filter(e => {
                if (pendingDeleteIds[e.id]) return false;
                const titleMatch = e.title?.toLowerCase().includes(query);
                const descMatch = e.description?.toLowerCase().includes(query);
                const locMatch = e.location?.toLowerCase().includes(query);
                return titleMatch || descMatch || locMatch;
            });

            const combined: TimelineItem[] = [
                ...matchingEvents.map(ev => ({ type: 'event' as const, event: ev, time_ms: ev.start_time_ms })),
                ...matchingReminders.map(r => ({ type: 'reminder' as const, item: r, time_ms: r.due_date_ms })),
            ].sort((a, b) => a.time_ms - b.time_ms);

            if (combined.length > 0) {
                sections.push({
                    key: 'search_results',
                    title: language === 'es' ? 'Resultados de búsqueda' : 'Search results',
                    count: combined.length,
                    data: combined,
                });
            }

            return {
                sections,
                stats: { completedToday: 0, overdueCount: 0 },
                overdueCount: 0,
                isFilteredByDate: false,
            };
        }

        const isEventOngoingNow = (ev: CalendarEvent, targetDate: Date) => {
            const s = new Date(targetDate);
            const origS = new Date(ev.start_time_ms);
            s.setHours(origS.getHours(), origS.getMinutes(), origS.getSeconds(), origS.getMilliseconds());
            const e = new Date(targetDate);
            const origE = new Date(ev.end_time_ms && ev.end_time_ms > ev.start_time_ms ? ev.end_time_ms : ev.start_time_ms + 60 * 60 * 1000);
            e.setHours(origE.getHours(), origE.getMinutes(), origE.getSeconds(), origE.getMilliseconds());
            return now >= s.getTime() && now <= e.getTime();
        };

        const isEventPastNow = (ev: CalendarEvent, targetDate: Date) => {
            const e = new Date(targetDate);
            const origE = new Date(ev.end_time_ms && ev.end_time_ms > ev.start_time_ms ? ev.end_time_ms : ev.start_time_ms + 60 * 60 * 1000);
            e.setHours(origE.getHours(), origE.getMinutes(), origE.getSeconds(), origE.getMilliseconds());
            return now > e.getTime();
        };

        if (selectedCalendarDate) {
            const targetDate = selectedCalendarDate;
            const isTargetToday = isToday(targetDate);
            const dateTitle = format(targetDate, language === 'es' ? "EEEE, d 'de' MMMM" : 'EEEE, MMMM d', { locale });

            const dayEvents: CalendarEvent[] = (agendaFilter !== 'reminders')
                ? events.filter(e => isEventOccurringOnDate(e, targetDate) && itemMatchesFilters('event', e))
                : [];

            const dayReminders: Reminder[] = (agendaFilter !== 'events')
                ? sortedReminders.filter(r => isSameDay(new Date(r.due_date_ms), targetDate) && r.status === 'pending' && itemMatchesFilters('reminder', r))
                : [];

            const toTimelineEvent = (ev: CalendarEvent) => {
                const d = new Date(targetDate);
                const orig = new Date(ev.start_time_ms);
                d.setHours(orig.getHours(), orig.getMinutes(), orig.getSeconds(), orig.getMilliseconds());
                return { type: 'event' as const, event: ev, time_ms: d.getTime() };
            };

            if (isTargetToday) {
                const ongoingEvents: CalendarEvent[] = [];
                const upcomingEvents: CalendarEvent[] = [];
                const pastEvents: CalendarEvent[] = [];

                for (const ev of dayEvents) {
                    if (isEventOngoingNow(ev, targetDate)) {
                        ongoingEvents.push(ev);
                    } else if (isEventPastNow(ev, targetDate)) {
                        pastEvents.push(ev);
                    } else {
                        upcomingEvents.push(ev);
                    }
                }

                const ongoingTimeline = ongoingEvents.map(toTimelineEvent).sort((a, b) => a.time_ms - b.time_ms);
                const upcomingTimeline = [
                    ...upcomingEvents.map(toTimelineEvent),
                    ...dayReminders.map(r => ({ type: 'reminder' as const, item: r, time_ms: r.due_date_ms })),
                ].sort((a, b) => a.time_ms - b.time_ms);

                const activeTimeline = [...ongoingTimeline, ...upcomingTimeline];
                const pastTimeline = pastEvents.map(toTimelineEvent).sort((a, b) => a.time_ms - b.time_ms);

                sections.push({
                    key: 'selected_date',
                    title: dateTitle,
                    count: activeTimeline.length,
                    data: activeTimeline,
                    pastData: pastTimeline,
                });
            } else {
                const combined: TimelineItem[] = [
                    ...dayEvents.map(toTimelineEvent),
                    ...dayReminders.map(r => ({ type: 'reminder' as const, item: r, time_ms: r.due_date_ms })),
                ].sort((a, b) => a.time_ms - b.time_ms);

                sections.push({
                    key: 'selected_date',
                    title: dateTitle,
                    count: combined.length,
                    data: combined,
                });
            }

            return {
                sections,
                stats: { completedToday: 0, overdueCount: 0 },
                overdueCount: 0,
                isFilteredByDate: true,
            };
        }

        // ─── Vista general (selectedCalendarDate === null) ───

        // 1. Tareas Vencidas ("Urgente")
        const overdue = (agendaFilter !== 'events')
            ? sortedReminders.filter(r => isPast(r.due_date_ms) && r.status === 'pending' && itemMatchesFilters('reminder', r))
            : [];

        if (overdue.length > 0) {
            sections.push({
                key: 'overdue',
                title: t('home.urgent'),
                count: overdue.length,
                isOverdue: true,
                data: overdue.map(r => ({ type: 'reminder' as const, item: r, time_ms: r.due_date_ms })),
            });
        }

        // 2. Hoy: Eventos y Tareas
        const todayDate = new Date();
        const allTodayEvents: CalendarEvent[] = (agendaFilter !== 'reminders')
            ? events.filter(e => isEventOccurringOnDate(e, todayDate) && itemMatchesFilters('event', e))
            : [];

        const todayReminders: Reminder[] = (agendaFilter !== 'events')
            ? sortedReminders.filter(r => isToday(r.due_date_ms) && !isPast(r.due_date_ms) && r.status === 'pending' && itemMatchesFilters('reminder', r))
            : [];

        // 2a. Sección "Todo el día" (All Day) al inicio si existen eventos all-day hoy
        const allDayTodayEvents = allTodayEvents.filter(e => Boolean(e.is_all_day));
        const timedTodayEvents = allTodayEvents.filter(e => !e.is_all_day);

        const ongoingEvents: CalendarEvent[] = [];
        const upcomingEvents: CalendarEvent[] = [];
        const pastEvents: CalendarEvent[] = [];

        for (const ev of timedTodayEvents) {
            if (isEventOngoingNow(ev, todayDate)) {
                ongoingEvents.push(ev);
            } else if (isEventPastNow(ev, todayDate)) {
                pastEvents.push(ev);
            } else {
                upcomingEvents.push(ev);
            }
        }

        const toTimelineEvent = (ev: CalendarEvent) => {
            const d = new Date(todayDate);
            const orig = new Date(ev.start_time_ms);
            d.setHours(orig.getHours(), orig.getMinutes(), orig.getSeconds(), orig.getMilliseconds());
            return { type: 'event' as const, event: ev, time_ms: d.getTime() };
        };

        const ongoingTimeline = ongoingEvents.map(toTimelineEvent).sort((a, b) => a.time_ms - b.time_ms);
        const upcomingTimeline = [
            ...upcomingEvents.map(toTimelineEvent),
            ...todayReminders.map(r => ({ type: 'reminder' as const, item: r, time_ms: r.due_date_ms })),
        ].sort((a, b) => a.time_ms - b.time_ms);

        const activeTodayTimeline = [...ongoingTimeline, ...upcomingTimeline];
        const pastTodayTimeline = pastEvents.map(toTimelineEvent).sort((a, b) => a.time_ms - b.time_ms);

        if (allDayTodayEvents.length > 0) {
            const allDayTimeline = allDayTodayEvents.map(toTimelineEvent);
            sections.push({
                key: 'all_day_today',
                title: language === 'es' ? 'Todo el día' : 'All day',
                count: allDayTimeline.length,
                data: allDayTimeline,
            });
        }

        sections.push({
            key: 'today',
            title: t('home.today'),
            count: activeTodayTimeline.length,
            data: activeTodayTimeline,
            pastData: pastTodayTimeline,
        });

        // 3. Días futuros agrupados cronológicamente
        const groupsByDay = new Map<string, { date: Date; items: TimelineItem[] }>();

        if (agendaFilter !== 'reminders') {
            // Eventos únicos futuros (que no sean hoy)
            const futureSingleEvents = events.filter(e => (!e.repeat_rule || e.repeat_rule === 'null') && !isToday(new Date(e.start_time_ms)) && !isPast(e.start_time_ms) && itemMatchesFilters('event', e));
            futureSingleEvents.forEach(ev => {
                const dateObj = new Date(ev.start_time_ms);
                const key = format(dateObj, 'yyyy-MM-dd');
                const group = groupsByDay.get(key) || { date: dateObj, items: [] };
                group.items.push({ type: 'event', event: ev, time_ms: ev.start_time_ms });
                groupsByDay.set(key, group);
            });

            // Eventos recurrentes: proyectar para los próximos 14 días (del día 1 al 14) en una sola pasada por evento
            const recurringEvents = events.filter(e => e.repeat_rule && e.repeat_rule !== 'null' && itemMatchesFilters('event', e));
            if (recurringEvents.length > 0) {
                const day1Start = addDays(todayDate, 1);
                day1Start.setHours(0, 0, 0, 0);
                const day14End = addDays(todayDate, 14);
                day14End.setHours(23, 59, 59, 999);
                const rangeStartMs = day1Start.getTime();
                const rangeEndMs = day14End.getTime();

                recurringEvents.forEach(ev => {
                    const occurrences = expandOccurrences(ev, rangeStartMs, rangeEndMs);
                    for (const occ of occurrences) {
                        const startMs = occ.startTimeMs;
                        if (!startMs || isNaN(startMs)) continue;
                        const occDate = new Date(startMs);
                        const dayDate = new Date(occDate.getFullYear(), occDate.getMonth(), occDate.getDate());
                        const key = format(dayDate, 'yyyy-MM-dd');
                        const group = groupsByDay.get(key) || { date: dayDate, items: [] };
                        if (!group.items.some(it => it.type === 'event' && it.event.id === ev.id)) {
                            group.items.push({ type: 'event', event: ev, time_ms: startMs });
                            groupsByDay.set(key, group);
                        }
                    }
                });
            }
        }

        const futureReminders: Reminder[] = (agendaFilter !== 'events')
            ? sortedReminders.filter(r => !isToday(r.due_date_ms) && !isPast(r.due_date_ms) && r.status === 'pending' && itemMatchesFilters('reminder', r))
            : [];

        futureReminders.forEach(r => {
            const dateObj = new Date(r.due_date_ms);
            const key = format(dateObj, 'yyyy-MM-dd');
            const group = groupsByDay.get(key) || { date: dateObj, items: [] };
            group.items.push({ type: 'reminder', item: r, time_ms: r.due_date_ms });
            groupsByDay.set(key, group);
        });

        const sortedDayKeys = Array.from(groupsByDay.keys()).sort();

        sortedDayKeys.forEach(key => {
            const group = groupsByDay.get(key)!;
            const dayDate = group.date;
            const sortedDayItems = group.items.sort((a, b) => a.time_ms - b.time_ms);

            let sectionTitle = '';
            const shortDayStr = format(dayDate, language === 'es' ? 'EEE, d MMM' : 'EEE, MMM d', { locale })
                .replace(/\./g, '')
                .toUpperCase();
            if (isTomorrow(dayDate)) {
                sectionTitle = `${language === 'es' ? 'MAÑANA' : 'TOMORROW'} · ${shortDayStr}`;
            } else {
                sectionTitle = shortDayStr;
            }

            sections.push({
                key,
                title: sectionTitle,
                count: sortedDayItems.length,
                data: sortedDayItems,
            });
        });

        const completedToday = history.filter(h => isToday(h.last_modified_ms) && h.status === 'completed').length;
        const overdueCount = overdue.length;

        return { sections, stats: { completedToday, overdueCount }, overdueCount, isFilteredByDate: false };
    }, [sortedReminders, events, agendaFilter, selectedTagSlugs, itemTagsMap, now, history, t, selectedCalendarDate, locale, language, searchQuery, pendingDeleteIds]);

    const todayPendingReminders = useMemo(() => {
        return reminders.filter(r => isToday(r.due_date_ms) && r.status === 'pending');
    }, [reminders]);

    const todayCompletedList = useMemo(() => {
        return history.filter(h => isToday(h.last_modified_ms) && h.status === 'completed');
    }, [history]);

    const completedRemindersList = useMemo(() => {
        return history.filter(h => h.status === 'completed' && !h.deleted && !pendingDeleteIds[h.id]);
    }, [history, pendingDeleteIds]);

    const totalTodayTasks = todayPendingReminders.length + todayCompletedList.length;
    const criticalTodayCount = todayPendingReminders.filter(r => r.control_level === 'critical').length;
    const progressTodayPercent = totalTodayTasks > 0 ? Math.round((todayCompletedList.length / totalTodayTasks) * 100) : 100;

    const tasksFilterCount = useMemo(() => {
        if (selectedCalendarDate) {
            return sortedReminders.filter(r => isSameDay(new Date(r.due_date_ms), selectedCalendarDate) && r.status === 'pending').length;
        }
        return sortedReminders.filter(r => r.status === 'pending').length;
    }, [selectedCalendarDate, sortedReminders]);

    const eventsFilterCount = useMemo(() => {
        if (selectedCalendarDate) {
            return events.filter(e => isEventOccurringOnDate(e, selectedCalendarDate)).length;
        }
        const todayDate = new Date();
        return events.filter(e => {
            if (isEventOccurringOnDate(e, todayDate)) return true;
            if (e.repeat_rule && e.repeat_rule !== 'null') return true;
            return !isPast(e.start_time_ms);
        }).length;
    }, [selectedCalendarDate, events]);

    const birthdaysFilterCount = useMemo(() => {
        const birthdayEvents = events.filter(e => {
            if (!(e.is_birthday_like || looksLikeBirthday(e.title))) return false;
            if (selectedCalendarDate) return isEventOccurringOnDate(e, selectedCalendarDate);
            const todayDate = new Date();
            if (isEventOccurringOnDate(e, todayDate)) return true;
            if (e.repeat_rule && e.repeat_rule !== 'null') return true;
            return !isPast(e.start_time_ms);
        });
        const birthdayReminders = sortedReminders.filter(r => {
            if (!looksLikeBirthday(r.title) || r.status !== 'pending') return false;
            if (selectedCalendarDate) return isSameDay(new Date(r.due_date_ms), selectedCalendarDate);
            return true;
        });
        return birthdayEvents.length + birthdayReminders.length;
    }, [selectedCalendarDate, events, sortedReminders]);

    const allFilterCount = tasksFilterCount + eventsFilterCount;

    const visibleTags = useMemo(() => {
        const countsBySlug = new Map<string, number>();
        const todayDate = new Date();

        if (agendaFilter !== 'events') {
            for (const r of sortedReminders) {
                if (r.status !== 'pending') continue;
                if (selectedCalendarDate && !isSameDay(new Date(r.due_date_ms), selectedCalendarDate)) continue;
                if (agendaFilter === 'birthdays' && !looksLikeBirthday(r.title)) continue;

                const tags = itemTagsMap[r.id];
                if (!tags || tags.length === 0) continue;
                const seen = new Set<string>();
                for (const tag of tags) {
                    if (seen.has(tag.slug)) continue;
                    seen.add(tag.slug);
                    countsBySlug.set(tag.slug, (countsBySlug.get(tag.slug) || 0) + 1);
                }
            }
        }

        if (agendaFilter !== 'reminders') {
            for (const e of events) {
                if (e.deleted) continue;
                if (selectedCalendarDate) {
                    if (!isEventOccurringOnDate(e, selectedCalendarDate)) continue;
                } else {
                    const isVisibleEvent =
                        isEventOccurringOnDate(e, todayDate) ||
                        Boolean(e.repeat_rule && e.repeat_rule !== 'null') ||
                        !isPast(e.start_time_ms);
                    if (!isVisibleEvent) continue;
                }
                if (agendaFilter === 'birthdays' && !(e.is_birthday_like || looksLikeBirthday(e.title))) continue;

                const tags = itemTagsMap[e.id];
                if (!tags || tags.length === 0) continue;
                const seen = new Set<string>();
                for (const tag of tags) {
                    if (seen.has(tag.slug)) continue;
                    seen.add(tag.slug);
                    countsBySlug.set(tag.slug, (countsBySlug.get(tag.slug) || 0) + 1);
                }
            }
        }

        return allTags
            .filter(tag => (countsBySlug.get(tag.slug) || 0) > 0 || selectedTagSlugs.includes(tag.slug))
            .map(tag => ({
                ...tag,
                visibleCount: countsBySlug.get(tag.slug) || 0,
            }));
    }, [allTags, sortedReminders, events, itemTagsMap, agendaFilter, selectedCalendarDate, selectedTagSlugs]);

    const handleShareAgenda = async () => {
        try {
            const dateStr = format(now, language === 'es' ? "EEEE, d 'de' MMMM" : 'EEEE, MMMM d', { locale });
            const allSorted = [...todayPendingReminders].sort((a, b) => a.due_date_ms - b.due_date_ms);

            let message = `${t('briefing.share_title', { defaultValue: 'Agenda del día' })} - ${dateStr}\n`;
            message += `----------------------------------------\n`;

            if (allSorted.length === 0) {
                message += `${t('briefing.no_pending_tasks', { defaultValue: 'No hay tareas pendientes para hoy.' })}\n`;
            } else {
                allSorted.forEach(r => {
                    const timeStr = format(new Date(r.due_date_ms), 'HH:mm');
                    const levelTag = (r.control_level || 'normal').toUpperCase();
                    message += `• ${timeStr} - ${r.title} [${levelTag}]\n`;

                    if (r.subtasks) {
                        try {
                            const subtasksList = JSON.parse(r.subtasks);
                            if (Array.isArray(subtasksList)) {
                                subtasksList.forEach((st: any) => {
                                    const check = st.completed ? '[x]' : '[ ]';
                                    message += `    ${check} ${st.title}\n`;
                                });
                            }
                        } catch { }
                    }
                });
            }

            message += `----------------------------------------\n`;
            message += `${t('briefing.share_summary', { count: allSorted.length, completed: todayCompletedList.length })}\n`;
            message += `Kuraly`;

            await Share.share({
                title: `${t('briefing.share_title', { defaultValue: 'Agenda del día' })} - ${dateStr}`,
                message,
            });
        } catch (error) {
            console.error('Error sharing agenda:', error);
        }
    };

    const handleHistoryPress = useCallback(() => {
        if (mainActiveTab === 'notes') {
            router.push('/notes-history');
        } else {
            router.push('/history');
        }
    }, [mainActiveTab, router]);

    const handleSharePress = useCallback(() => {
        if (mainActiveTab === 'notes') {
            const onShareNotes = useFoldersStore.getState().onShareNotesRequest;
            if (onShareNotes) {
                onShareNotes();
            } else {
                useFoldersStore.getState().setIsFolderMenuVisible(true);
            }
        } else {
            handleShareAgenda();
        }
    }, [mainActiveTab, handleShareAgenda]);

    const toggleSelection = (id: string) => {
        setSelectedReminders(prev => (prev.includes(id) ? prev.filter(rId => rId !== id) : [...prev, id]));
    };

    const toggleEventSelection = (id: string) => {
        setSelectedEvents(prev => (prev.includes(id) ? prev.filter(eId => eId !== id) : [...prev, id]));
    };

    const setCardOrigin = useCardTransitionStore(state => state.setOrigin);

    const handlePress = (id: string, rect?: CardRect) => {
        if (isSelectionMode) {
            toggleSelection(id);
        } else {
            if (rect && rect.width > 0 && rect.height > 0) {
                setCardOrigin(rect, 'reminder', id);
            }
            router.push({ pathname: '/reminder/[id]', params: { id } });
        }
    };

    const handleLongPress = (id: string) => {
        if (!isSelectionMode) {
            LayoutAnimation.configureNext({
                duration: 180,
                create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                update: { type: LayoutAnimation.Types.easeInEaseOut },
                delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
            });
            setSelectedReminders([id]);
        } else {
            toggleSelection(id);
        }
    };

    const pendingReminders = useMemo(() => reminders.filter(r => r.status === 'pending'), [reminders]);
    const isAllSelected = (pendingReminders.length > 0 || events.length > 0) &&
        selectedReminders.length === pendingReminders.length &&
        selectedEvents.length === events.length;

    const toggleSelectAll = () => {
        if (isAllSelected) {
            setSelectedReminders([]);
            setSelectedEvents([]);
        } else {
            setSelectedReminders(pendingReminders.map(r => r.id));
            setSelectedEvents(events.map(e => e.id));
        }
    };

    const handleCompleteSelected = async () => {
        Animated.sequence([
            Animated.timing(completeButtonAnim, { toValue: 0.72, duration: 90, useNativeDriver: true }),
            Animated.spring(completeButtonAnim, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        ]).start();

        const toComplete = [...selectedReminders];
        setSelectedReminders([]);
        LayoutAnimation.configureNext({
            duration: 350,
            create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
            update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
            delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        });
        await markRemindersAsCompleted(toComplete);
    };

    const handleSnoozeSelected = async (minutes: number) => {
        setIsSnoozeModalVisible(false);
        const toSnooze = [...selectedReminders];
        setSelectedReminders([]);
        LayoutAnimation.configureNext({
            duration: 350,
            create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
            update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
            delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        });
        await snoozeRemindersBatch(toSnooze, minutes);
    };

    // Sincronizar selección de recordatorios y eventos con el dock morpheado
    useEffect(() => {
        if (totalSelectedCount > 0 && mainActiveTab === 'reminders') {
            useSelectionStore.getState().setSelection({
                title: `${totalSelectedCount} ${language === 'es' ? (totalSelectedCount === 1 ? 'seleccionado' : 'seleccionados') : 'selected'}`,
                isAllSelected,
                selectAllText: isAllSelected
                    ? (language === 'es' ? 'Deseleccionar' : 'Deselect')
                    : (language === 'es' ? 'Todos' : 'All'),
                onToggleSelectAll: toggleSelectAll,
                onClose: () => {
                    setSelectedReminders([]);
                    setSelectedEvents([]);
                },
                actions: [
                    ...(selectedReminders.length > 0 ? [
                        {
                            id: 'complete',
                            label: language === 'es' ? 'Completar' : 'Complete',
                            icon: (color: string) => <Check size={16} color={color} strokeWidth={2.5} />,
                            onPress: handleCompleteSelected,
                            color: isDark ? '#34D399' : '#059669',
                            bg: isDark ? 'rgba(52, 211, 153, 0.15)' : 'rgba(5, 150, 105, 0.12)',
                        },
                        {
                            id: 'snooze',
                            label: language === 'es' ? 'Posponer' : 'Snooze',
                            icon: (color: string) => <Clock size={16} color={color} strokeWidth={2.4} />,
                            onPress: () => setIsSnoozeModalVisible(true),
                            color: isDark ? '#FBBF24' : '#F59E0B',
                            bg: isDark ? 'rgba(251, 191, 36, 0.15)' : 'rgba(245, 158, 11, 0.12)',
                        },
                    ] : []),
                    {
                        id: 'share',
                        label: language === 'es' ? 'Compartir' : 'Share',
                        icon: (color: string) => <Share2 size={16} color={accent.primary} strokeWidth={2.4} />,
                        onPress: () => {
                            const allReminders = [...useStore.getState().reminders, ...useStore.getState().history];
                            const allEvents = useEventsStore.getState().events;
                            const evs = allEvents.filter(e => selectedEvents.includes(e.id));
                            const rems = allReminders.filter(r => selectedReminders.includes(r.id));
                            if (evs.length > 0 || rems.length > 0) {
                                useShareEventsStore.getState().openShare(evs, rems, {
                                    onSuccess: () => {
                                        setSelectedEvents([]);
                                        setSelectedReminders([]);
                                        useSelectionStore.getState().clearSelection();
                                    },
                                });
                            }
                        },
                        color: accent.primary,
                        bg: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
                    },
                    {
                        id: 'delete',
                        label: language === 'es' ? 'Eliminar' : 'Delete',
                        icon: (color: string) => <Trash2 size={16} color={color} strokeWidth={2.4} />,
                        onPress: () => setIsBulkDeleteConfirmVisible(true),
                        color: isDark ? '#FB7185' : '#E11D48',
                        bg: isDark ? 'rgba(251, 113, 133, 0.15)' : 'rgba(225, 29, 72, 0.12)',
                    },
                ],
            });
        } else if (mainActiveTab === 'reminders') {
            useSelectionStore.getState().clearSelection();
        }
    }, [totalSelectedCount, selectedReminders.length, selectedEvents.length, isAllSelected, language, isDark, accent.primary, mainActiveTab, toggleSelectAll]);

    useEffect(() => {
        const backAction = () => {
            if (useShareEventsStore.getState().isOpen) {
                useShareEventsStore.getState().closeShare();
                return true;
            }
            if (isSearching) {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setIsSearching(false);
                setSearchQuery('');
                return true;
            }
            if (isSelectionMode) {
                setSelectedReminders([]);
                return true;
            }
            return false;
        };
        const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
        return () => backHandler.remove();
    }, [isSearching, isSelectionMode]);

    const getRiskInfo = (dueDate: number) => {
        const diff = differenceInMinutes(dueDate, now);
        const absDiff = Math.abs(diff);

        let shortText = '';
        if (absDiff < 60) {
            shortText = `${absDiff}m`;
        } else if (absDiff < 1440) {
            const h = Math.floor(absDiff / 60);
            const m = absDiff % 60;
            shortText = m > 0 ? `${h}h ${m}m` : `${h}h`;
        } else {
            const d = Math.floor(absDiff / 1440);
            shortText = `${d}d`;
        }

        if (diff < 0) {
            return {
                text: shortText,
                color: isDark ? '#FB7185' : '#E11D48',
                full: t('home.overdue_ago', { time: shortText }),
                isOverdue: true,
            };
        }

        const color = diff <= 60 ? (isDark ? '#FBBF24' : '#F59E0B') : colors.textSecondary;
        return {
            text: shortText,
            color,
            full: t('home.in_time', { time: shortText }),
            isOverdue: false,
        };
    };

    const getTimeRemainingParts = (dueDate: number) => {
        const diff = differenceInMinutes(dueDate, now);
        const absDiff = Math.abs(diff);
        const isEs = language === 'es';

        if (absDiff < 1) {
            if (diff < 0) {
                return {
                    number: isEs ? 'Recién' : 'Just',
                    suffix: isEs ? 'vencido' : 'overdue',
                    isOverdue: true,
                };
            }
            return {
                number: isEs ? 'Ahora' : 'Now',
                suffix: isEs ? 'vence' : 'due',
                isOverdue: false,
            };
        }

        let number = '';
        if (absDiff < 60) {
            number = `${absDiff}m`;
        } else if (absDiff < 1440) {
            const h = Math.floor(absDiff / 60);
            const m = absDiff % 60;
            number = m > 0 ? `${h}h ${m}m` : `${h}h`;
        } else {
            const d = Math.floor(absDiff / 1440);
            const h = Math.floor((absDiff % 1440) / 60);
            number = h > 0 ? `${d}d ${h}h` : `${d}d`;
        }

        if (diff < 0) {
            return {
                number,
                suffix: isEs ? 'vencido' : 'overdue',
                isOverdue: true,
            };
        }

        return {
            number,
            suffix: isEs ? 'restante' : 'remaining',
            isOverdue: false,
        };
    };

    const getSeverityConfig = (level?: string) => {
        switch (level?.toLowerCase()) {
            case 'critical':
                return {
                    label: language === 'es' ? 'Critical' : 'Critical',
                    color: '#FB7185',
                    bg: isDark ? '#4A1D24' : '#FFE4E6',
                    border: isDark ? 'rgba(251, 113, 133, 0.25)' : 'rgba(225, 29, 72, 0.4)',
                };
            case 'low':
                return {
                    label: language === 'es' ? 'Low' : 'Low',
                    color: '#34D399',
                    bg: isDark ? '#14382B' : '#D1FAE5',
                    border: isDark ? 'rgba(52, 211, 153, 0.25)' : 'rgba(5, 150, 105, 0.4)',
                };
            default: // normal
                return {
                    label: language === 'es' ? 'Normal' : 'Normal',
                    color: isDark ? '#A1A1AA' : '#64748B',
                    bg: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)',
                    border: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)',
                };
        }
    };

    const handlePressRow = useCallback((id: string) => {
        if (isSelectionMode) {
            toggleSelection(id);
        } else {
            router.push({ pathname: '/reminder/[id]', params: { id } });
        }
    }, [isSelectionMode, toggleSelection, router]);

    const handleLongPressRow = useCallback((id: string) => {
        handleLongPress(id);
    }, [handleLongPress]);

    const handleToggleCardSubtasks = useCallback((id: string, e?: any) => {
        toggleCardSubtasks(id, e);
    }, [toggleCardSubtasks]);

    const handleToggleSubtask = useCallback((reminderId: string, subtaskId: string) => {
        toggleSubtask(reminderId, subtaskId);
    }, [toggleSubtask]);

    const handleCompleteDismiss = useCallback((id: string) => {
        markAsCompleted(id);
    }, [markAsCompleted]);

    const commitPendingDelete = useCallback(async () => {
        const current = pendingDeleteRef.current;
        if (!current) return;
        pendingDeleteRef.current = null;

        try {
            if (current.type === 'reminder') {
                await deleteReminder(current.id);
            } else {
                await deleteEvent(current.id);
            }
        } finally {
            setPendingDeleteIds(prev => {
                if (!prev[current.id]) return prev;
                const next = { ...prev };
                delete next[current.id];
                return next;
            });
        }
    }, [deleteReminder, deleteEvent]);

    const handleUndoDelete = useCallback(() => {
        const current = pendingDeleteRef.current;
        pendingDeleteRef.current = null;
        if (current) {
            setPendingDeleteIds(prev => {
                if (!prev[current.id]) return prev;
                const next = { ...prev };
                delete next[current.id];
                return next;
            });
        }
    }, []);

    const schedulePendingDelete = useCallback((type: 'reminder' | 'event', id: string, title: string) => {
        if (pendingDeleteRef.current) {
            void commitPendingDelete();
        }
        setPendingDeleteIds(prev => ({ ...prev, [id]: true }));
        const payload = { type, id, title };
        pendingDeleteRef.current = payload;

        const baseLabel =
            type === 'event'
                ? (language === 'es' ? 'Evento eliminado' : 'Event deleted')
                : (language === 'es' ? 'Tarea eliminada' : 'Task deleted');
        const label = title ? `${baseLabel}: ${title}` : baseLabel;

        toast.undo(label, handleUndoDelete, {
            id: 'home_undo_delete',
            duration: 4500,
            onAutoClose: () => {
                void commitPendingDelete();
            },
            onDismiss: () => {
                void commitPendingDelete();
            },
        });
    }, [commitPendingDelete, handleUndoDelete, language]);

    useEffect(() => {
        return () => {
            if (pendingDeleteRef.current) {
                toast.dismiss('home_undo_delete', 'auto');
                void commitPendingDelete();
            }
        };
    }, [commitPendingDelete]);

    const handleDeleteDismiss = useCallback((id: string) => {
        const target =
            reminders.find(r => r.id === id) ||
            history.find(h => h.id === id);
        schedulePendingDelete('reminder', id, target?.title || '');
    }, [reminders, history, schedulePendingDelete]);

    const handlePressEvent = useCallback((id: string, itemTime?: number) => {
        if (totalSelectedCount > 0) {
            toggleEventSelection(id);
            return;
        }
        router.push({
            pathname: '/events/[id]',
            params: {
                id,
                occurrenceDate: itemTime ? new Date(itemTime).toISOString() : undefined,
            },
        });
    }, [router, totalSelectedCount]);

    const handleLongPressEvent = useCallback((id: string) => {
        toggleEventSelection(id);
    }, []);

    const handlePressNote = useCallback((noteId: string) => {
        useStore.getState().setMainActiveTab('notes');
        router.push({ pathname: '/notes', params: { openNoteId: noteId } });
    }, [router]);

    const handleEditEvent = useCallback((id: string, itemTime?: number) => {
        router.push({
            pathname: '/events/create',
            params: {
                id,
                occurrenceDate: itemTime ? new Date(itemTime).toISOString() : undefined,
            },
        });
    }, [router]);

    const handleDeleteEventDismiss = useCallback((id: string) => {
        const target = events.find(e => e.id === id);
        schedulePendingDelete('event', id, target?.title || '');
    }, [events, schedulePendingDelete]);

    const handleRequestRecurringDelete = useCallback((event: CalendarEvent, itemTime?: number) => {
        setRecurringDeleteTarget({ event, itemTime });
    }, []);

    const handleConfirmRecurringDelete = useCallback(async (mode: 'this' | 'following' | 'all') => {
        if (!recurringDeleteTarget) return;
        const { event, itemTime } = recurringDeleteTarget;
        const occurrenceDate = itemTime ? new Date(itemTime) : new Date(event.start_time_ms);
        setRecurringDeleteTarget(null);
        await deleteEventOccurrence(event.id, occurrenceDate, mode);
    }, [recurringDeleteTarget, deleteEventOccurrence]);


    // ─── Empty Calm State ───────────────────────────────────────────────────────
    const listEmptyElement = useMemo(() => {
        if (searchQuery.trim().length > 0) {
            return (
                <View style={styles.emptyDateCleanContainer}>
                    <View
                        style={[
                            styles.emptyIconCircle,
                            {
                                backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : 'rgba(59, 130, 246, 0.07)',
                            },
                        ]}
                    >
                        <Search size={20} color={colors.textMuted} />
                    </View>
                    <Text style={[styles.emptyDateCleanTitle, { color: colors.textPrimary }]}>
                        {language === 'es' ? 'No se encontraron resultados' : 'No results found'}
                    </Text>
                    <Text style={[styles.emptyDateCleanSubtitle, { color: colors.textMuted }]}>
                        {language === 'es' ? 'Prueba con otros términos de búsqueda' : 'Try searching with different keywords'}
                    </Text>
                </View>
            );
        }
        return (
            <View style={styles.emptyDateCleanContainer}>
                <View
                    style={[
                        styles.emptyIconCircle,
                        {
                            backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : 'rgba(59, 130, 246, 0.07)',
                        },
                    ]}
                >
                    <Sparkles size={20} color={accent.primary} />
                </View>
                <Text style={[styles.emptyDateCleanTitle, { color: colors.textPrimary }]}>
                    {t('home.in_calm')}
                </Text>
                <Text style={[styles.emptyDateCleanSubtitle, { color: colors.textMuted }]}>
                    {t('home.no_attention')}
                </Text>
            </View>
        );
    }, [colors, t, accent.primary, isDark, searchQuery, language]);

    // ─── Render Section Block (Web-aligned Chronological Cards) ─────────────────
    const renderSectionBlock = ({ item: section }: { item: AgendaSection }) => {
        const isTodaySection = section.key === 'today';
        const renderPastToggle = () => {
            if (!section.pastData || section.pastData.length === 0) return null;
            return (
                <View style={{ marginTop: 6 }}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                            setShowPastTodayEvents(prev => !prev);
                        }}
                        style={styles.pastEventsToggleRow}
                    >
                        <Clock size={12} color={colors.textMuted} />
                        <Text style={[styles.pastEventsToggleText, { color: colors.textMuted }]}>
                            {language === 'es'
                                ? `${section.pastData.length} evento${section.pastData.length > 1 ? 's' : ''} finalizado${section.pastData.length > 1 ? 's' : ''} hoy`
                                : `${section.pastData.length} finished event${section.pastData.length > 1 ? 's' : ''} today`}
                        </Text>
                        <ChevronDown
                            size={13}
                            color={colors.textMuted}
                            style={{ transform: [{ rotate: showPastTodayEvents ? '180deg' : '0deg' }] }}
                        />
                    </TouchableOpacity>
                    {showPastTodayEvents && (
                        <View style={{ gap: 8, marginTop: 6 }}>
                            {section.pastData.map((timelineItem, idx) => (
                                <AgendaEventRow
                                    key={`past-event-${timelineItem.event.id}-${timelineItem.time_ms}`}
                                    event={timelineItem.event}
                                    tags={itemTagsMap[timelineItem.event.id]}
                                    itemTime={timelineItem.time_ms}
                                    isLast={idx === section.pastData!.length - 1}
                                    isPast={true}
                                    isSelected={selectedEvents.includes(timelineItem.event.id)}
                                    isSelectionMode={isSelectionMode}
                                    now={now}
                                    language={language}
                                    isDark={isDark}
                                    colors={colors}
                                    accent={accent}
                                    onPress={handlePressEvent}
                                    onLongPress={handleLongPressEvent}
                                    onOpenMenu={(ev, tMs) => setContextMenuTarget({ type: 'event', event: ev, itemTime: tMs })}
                                    onPressNote={handlePressNote}
                                    onEdit={handleEditEvent}
                                    onDeleteDismiss={handleDeleteEventDismiss}
                                    onRequestRecurringDelete={handleRequestRecurringDelete}
                                />
                            ))}
                        </View>
                    )}
                </View>
            );
        };

        return (
            <Reanimated.View
                key={section.key}
                layout={LinearTransition.duration(260).easing(ReanimatedEasing.bezier(0.25, 1, 0.5, 1))}
                style={styles.agendaSectionBlock}
            >
                {/* Section Header Row */}
                {isTodaySection ? (
                    <View style={styles.agendaTodayHeaderRow}>
                        <Clock size={12} color={accent.primary as any} />
                        <Text style={[styles.agendaTodayHeaderText, { color: accent.primary }]}>
                            {language === 'es'
                                ? `HOY · ${section.count} ${section.count === 1 ? 'ACTIVIDAD' : 'ACTIVIDADES'}`
                                : `TODAY · ${section.count} ${section.count === 1 ? 'ACTIVITY' : 'ACTIVITIES'}`}
                        </Text>
                    </View>
                ) : (
                    <View style={styles.agendaDayHeaderRow}>
                        <CalendarIcon
                            size={12}
                            color={(section.isOverdue ? '#FB7185' : accent.primary) as any}
                        />
                        <Text
                            style={[
                                styles.agendaDayHeaderText,
                                {
                                    color: section.isOverdue ? '#FB7185' : colors.textSecondary,
                                },
                            ]}
                            numberOfLines={1}
                        >
                            {section.isOverdue ? section.title.toUpperCase() : section.title}
                        </Text>
                        <View
                            style={[
                                styles.agendaDayHeaderDivider,
                                { backgroundColor: colors.borderSubtle },
                            ]}
                        />
                        <Text
                            style={[
                                styles.agendaDayHeaderCount,
                                { color: section.isOverdue ? '#FB7185' : colors.textMuted },
                            ]}
                        >
                            {section.count}
                        </Text>
                    </View>
                )}

                {/* Individual cards with 8dp spacing or free-day view */}
                {section.data.length === 0 ? (
                    <View style={styles.emptyDateCleanContainer}>
                        <View
                            style={[
                                styles.emptyIconCircle,
                                {
                                    backgroundColor: hexWithAlpha(accent.primary, 0.10),
                                },
                            ]}
                        >
                            <Sparkles size={18} color={accent.primary} />
                        </View>
                        <Text style={[styles.emptyDateCleanTitle, { color: colors.textPrimary }]}>
                            {section.key === 'today'
                                ? (language === 'es' ? 'Todo despejado por hoy' : 'All clear for today')
                                : (language === 'es' ? 'Sin actividades programadas' : 'No activities scheduled')}
                        </Text>
                        <Text style={[styles.emptyDateCleanSubtitle, { color: colors.textMuted }]}>
                            {section.key === 'today'
                                ? (language === 'es' ? 'No tienes eventos ni recordatorios pendientes' : 'No pending events or reminders')
                                : (language === 'es' ? 'No hay eventos ni recordatorios para este día' : 'No events or reminders for this day')}
                        </Text>
                        <View style={styles.emptyDateCleanActionsRow}>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => router.push({ pathname: '/create', params: { initialDate: (selectedCalendarDate || new Date()).toISOString() } })}
                                style={[
                                    styles.emptyCleanPill,
                                    {
                                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.035)',
                                        borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
                                    },
                                ]}
                            >
                                <Plus size={12} color={accent.primary} strokeWidth={2.5} />
                                <Text style={[styles.emptyCleanPillText, { color: colors.textPrimary }]}>
                                    {language === 'es' ? 'Recordatorio' : 'Reminder'}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => router.push({ pathname: '/events/create', params: { initialDate: (selectedCalendarDate || new Date()).toISOString() } })}
                                style={[
                                    styles.emptyCleanPill,
                                    {
                                        backgroundColor: hexWithAlpha(accent.primary, 0.10),
                                        borderColor: hexWithAlpha(accent.primary, 0.22),
                                    },
                                ]}
                            >
                                <Plus size={12} color={accent.primary as any} strokeWidth={2.5} />
                                <Text style={[styles.emptyCleanPillText, { color: accent.primary }]}>
                                    {language === 'es' ? 'Evento' : 'Event'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                ) : (
                    <View style={styles.agendaCardsList}>
                        {section.data.map((timelineItem, idx) => {
                            if (timelineItem.type === 'event') {
                                return (
                                    <AgendaEventRow
                                        key={`event-${timelineItem.event.id}-${timelineItem.time_ms}`}
                                        event={timelineItem.event}
                                        tags={itemTagsMap[timelineItem.event.id]}
                                        itemTime={timelineItem.time_ms}
                                        isLast={idx === section.data.length - 1 && (!section.pastData || section.pastData.length === 0)}
                                        isSelected={selectedEvents.includes(timelineItem.event.id)}
                                        isSelectionMode={isSelectionMode}
                                        now={now}
                                        language={language}
                                        isDark={isDark}
                                        colors={colors}
                                        accent={accent}
                                        onPress={handlePressEvent}
                                        onLongPress={handleLongPressEvent}
                                        onOpenMenu={(ev, tMs) => setContextMenuTarget({ type: 'event', event: ev, itemTime: tMs })}
                                        onPressNote={handlePressNote}
                                        onEdit={handleEditEvent}
                                        onDeleteDismiss={handleDeleteEventDismiss}
                                        onRequestRecurringDelete={handleRequestRecurringDelete}
                                    />
                                );
                            } else {
                                const remNoteId = (timelineItem.item as any).note_id as string | undefined;
                                const linkedNote = remNoteId ? notesById[remNoteId] || null : null;
                                const linkedEvent = timelineItem.item.event_id ? eventsById[timelineItem.item.event_id] || null : null;
                                return (
                                    <AgendaReminderRow
                                        key={`reminder-${timelineItem.item.id}`}
                                        item={timelineItem.item}
                                        tags={itemTagsMap[timelineItem.item.id]}
                                        linkedNote={linkedNote}
                                        linkedEvent={linkedEvent}
                                        isLast={idx === section.data.length - 1 && (!section.pastData || section.pastData.length === 0)}
                                        isSelected={selectedReminders.includes(timelineItem.item.id)}
                                        isSelectionMode={isSelectionMode}
                                        isSubtasksExpanded={!!expandedSubtaskCardIds[timelineItem.item.id]}
                                        language={language}
                                        isDark={isDark}
                                        isAmoled={isAmoled}
                                        colors={colors}
                                        accent={accent}
                                        now={now}
                                        onPressRow={handlePressRow}
                                        onLongPressRow={handleLongPressRow}
                                        onOpenMenu={(rem) => setContextMenuTarget({ type: 'reminder', item: rem })}
                                        onPressNote={handlePressNote}
                                        onPressEvent={(evId) => handlePressEvent(evId)}
                                        onToggleCardSubtasks={handleToggleCardSubtasks}
                                        onToggleSubtask={handleToggleSubtask}
                                        onCompleteDismiss={handleCompleteDismiss}
                                        onUncomplete={(id) => markAsPending(id)}
                                        onDeleteDismiss={handleDeleteDismiss}
                                    />
                                );
                            }
                        })}
                        {renderPastToggle()}
                    </View>
                )}
                {section.data.length === 0 && renderPastToggle()}
            </Reanimated.View>
        );
    };

    return (
        <View style={[styles.screen, { backgroundColor: colors.bg }]}>
            <View style={{ paddingTop: insets.top, backgroundColor: colors.bg, zIndex: 1000 }}>
                <TopBar
                    onHistoryPress={handleHistoryPress}
                    onSharePress={handleSharePress}
                />
            </View>
            {/* Contenedor central persistente con Crossfade puro */}
            <View style={{ flex: 1, position: 'relative' }}>
                <Reanimated.View
                    style={[StyleSheet.absoluteFill, remindersCrossfadeStyle]}
                    pointerEvents={mainActiveTab === 'reminders' ? 'auto' : 'none'}
                >
                    {/* ─── HEADER / CALENDARIO DESPLEGABLE ─── */}
                    {isSelectionMode ? (
                        <View style={[styles.viewingAreaContainer, { borderBottomColor: colors.borderSubtle }]}>
                            <View style={styles.viewingAreaSelectionRow}>
                                <View>
                                    <Text style={[styles.compactTitle, { color: colors.textPrimary }]}>
                                        {selectedReminders.length} {t('home.selected', { defaultValue: 'seleccionados' })}
                                    </Text>
                                    <Text style={[styles.viewingAreaSubtitle, { color: colors.textSecondary }]}>
                                        {selectedReminders.length === reminders.filter(r => r.status === 'pending').length
                                            ? (language === 'es' ? 'Todos los recordatorios seleccionados' : 'All reminders selected')
                                            : (language === 'es' ? 'Toca para seleccionar o desmarcar' : 'Tap to select or deselect')}
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    onPress={() => setSelectedReminders([])}
                                    style={[
                                        styles.clearSelectionBtn,
                                        { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)' },
                                    ]}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                >
                                    <X size={16} color={colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                        </View>
                    ) : (
                        <CollapsibleCalendarHeader
                            selectedDate={selectedCalendarDate}
                            onSelectDate={setSelectedCalendarDate}
                            reminders={reminders}
                            events={events}
                            language={language}
                            hasTodayTasks={totalTodayTasks > 0}
                        />
                    )}

                    {/* ─── Selector segmentado superior (Todo / Tareas / Eventos) ─── */}
                    {!isSelectionMode && (
                        <View style={styles.filterPillsContainer}>
                            <View
                                style={[
                                    styles.segmentedContainer,
                                    {
                                        backgroundColor: isAmoled ? colors.surface : colors.surfaceElevated,
                                        borderColor: colors.borderSubtle,
                                    },
                                ]}
                            >
                                {([
                                    {
                                        key: 'all' as const,
                                        label: `${language === 'es' ? 'Todo' : 'All'} (${allFilterCount})`,
                                        Icon: Layers,
                                    },
                                    {
                                        key: 'reminders' as const,
                                        label: `${language === 'es' ? 'Tareas' : 'Tasks'} (${tasksFilterCount})`,
                                        Icon: CheckSquare,
                                    },
                                    {
                                        key: 'events' as const,
                                        label: `${language === 'es' ? 'Eventos' : 'Events'} (${eventsFilterCount})`,
                                        Icon: CalendarIcon,
                                    },
                                ]).map(tab => {
                                    const isActive = agendaFilter === tab.key || (tab.key === 'all' && agendaFilter === 'birthdays');
                                    const TabIcon = tab.Icon;
                                    return (
                                        <TouchableOpacity
                                            key={tab.key}
                                            activeOpacity={0.75}
                                            onPress={() => handleSelectAgendaFilter(tab.key)}
                                            style={[
                                                styles.segmentedTab,
                                                isActive
                                                    ? {
                                                          backgroundColor: hexWithAlpha(accent.primary, 0.20),
                                                          borderColor: hexWithAlpha(accent.primary, 0.30),
                                                      }
                                                    : {
                                                          backgroundColor: 'transparent',
                                                          borderColor: 'transparent',
                                                      },
                                            ]}
                                        >
                                            <TabIcon
                                                size={12}
                                                color={(isActive ? accent.primary : colors.textMuted) as any}
                                            />
                                            <Text
                                                style={[
                                                    styles.segmentedTabText,
                                                    {
                                                        color: isActive ? accent.primary : colors.textSecondary,
                                                        fontWeight: isActive ? '600' : '500',
                                                    },
                                                ]}
                                                numberOfLines={1}
                                            >
                                                {tab.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            {/* Tag Filter Chips Bar */}
                            {visibleTags.length > 0 && (
                                <View style={styles.tagFilterBarContainer}>
                                    <ScrollView
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.tagFilterScrollContent}
                                    >
                                        {selectedTagSlugs.length > 0 && (
                                            <TouchableOpacity
                                                activeOpacity={0.7}
                                                onPress={handleClearTagFilters}
                                                style={[
                                                    styles.tagFilterChip,
                                                    {
                                                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2',
                                                        borderColor: isDark ? 'rgba(239, 68, 68, 0.4)' : '#FCA5A5',
                                                    }
                                                ]}
                                            >
                                                <X size={11} color="#EF4444" />
                                                <Text style={[styles.tagFilterChipText, { color: '#EF4444', fontWeight: '600' }]}>
                                                    {language === 'es' ? 'Limpiar tags' : 'Clear tags'}
                                                </Text>
                                            </TouchableOpacity>
                                        )}
                                        {visibleTags.map(tag => {
                                            const isSelected = selectedTagSlugs.includes(tag.slug);
                                            return (
                                                <TouchableOpacity
                                                    key={tag.id}
                                                    activeOpacity={0.7}
                                                    onPress={() => handleToggleTagFilter(tag.slug)}
                                                    style={[
                                                        styles.tagFilterChip,
                                                        {
                                                            backgroundColor: isSelected
                                                                ? (tag.color ? `${tag.color}25` : (isDark ? 'rgba(59, 130, 246, 0.2)' : '#DBEAFE'))
                                                                : (isDark ? (colors.bg === '#000000' ? colors.surfaceCard : '#1C1F26') : '#FFFFFF'),
                                                            borderColor: isSelected
                                                                ? (tag.color || accent.primary)
                                                                : colors.borderSubtle,
                                                        }
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.tagFilterChipText,
                                                            {
                                                                color: isSelected
                                                                    ? (tag.color || accent.primary)
                                                                    : colors.textSecondary,
                                                                fontWeight: isSelected ? '700' : '500',
                                                            }
                                                        ]}
                                                    >
                                                        #{tag.name}
                                                    </Text>
                                                    {tag.visibleCount > 0 ? (
                                                        <Text
                                                            style={[
                                                                styles.tagFilterBadge,
                                                                {
                                                                    backgroundColor: isSelected
                                                                        ? (isDark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.7)')
                                                                        : (isDark ? '#262933' : '#F1F5F9'),
                                                                    color: isSelected ? (tag.color || accent.primary) : colors.textMuted,
                                                                }
                                                            ]}
                                                        >
                                                            {tag.visibleCount}
                                                        </Text>
                                                    ) : null}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}
                        </View>
                    )}

                    <Animated.View
                        style={[
                            styles.listWrapper,
                            { opacity: listAnimOpacity },
                        ]}
                    >
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            removeClippedSubviews={Platform.OS === 'android'}
                            scrollEventThrottle={16}
                            contentContainerStyle={{
                                paddingBottom: insets.bottom + (isSelectionMode ? 130 : 90),
                                paddingTop: 8,
                                paddingHorizontal: 12,
                            }}
                        >
                            {listData.sections.length === 0
                                ? listEmptyElement
                                : listData.sections.map((section) => renderSectionBlock({ item: section }))}

                            {/* Sección colapsable de Completados al final */}
                            {agendaFilter !== 'events' && completedRemindersList.length > 0 && (
                                <View style={[styles.completedSectionWrap, { borderTopColor: colors.borderSubtle }]}>
                                    <TouchableOpacity
                                        activeOpacity={0.75}
                                        onPress={() => {
                                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                                            setShowCompletedSection(prev => !prev);
                                        }}
                                        style={styles.completedToggleBtn}
                                    >
                                        <View style={styles.completedToggleLeft}>
                                            <CheckCircle2 size={14} color="#34D399" />
                                            <Text style={[styles.completedToggleText, { color: colors.textSecondary }]}>
                                                {language === 'es'
                                                    ? `Completados (${completedRemindersList.length})`
                                                    : `Completed (${completedRemindersList.length})`}
                                            </Text>
                                        </View>
                                        <ChevronDown
                                            size={14}
                                            color={colors.textMuted as any}
                                            style={{ transform: [{ rotate: showCompletedSection ? '180deg' : '0deg' }] }}
                                        />
                                    </TouchableOpacity>

                                    {showCompletedSection && (
                                        <View style={styles.completedListWrap}>
                                            {completedRemindersList.map((rem, idx) => {
                                                const remNoteId = (rem as any).note_id as string | undefined;
                                                const linkedNote = remNoteId ? notesById[remNoteId] || null : null;
                                                const linkedEvent = rem.event_id ? eventsById[rem.event_id] || null : null;
                                                return (
                                                    <AgendaReminderRow
                                                        key={`completed-${rem.id}`}
                                                        item={rem}
                                                        tags={itemTagsMap[rem.id]}
                                                        linkedNote={linkedNote}
                                                        linkedEvent={linkedEvent}
                                                        isLast={idx === completedRemindersList.length - 1}
                                                        isSelected={selectedReminders.includes(rem.id)}
                                                        isSelectionMode={isSelectionMode}
                                                        isSubtasksExpanded={!!expandedSubtaskCardIds[rem.id]}
                                                        language={language}
                                                        isDark={isDark}
                                                        isAmoled={isAmoled}
                                                        colors={colors}
                                                        accent={accent}
                                                        now={now}
                                                        onPressRow={handlePressRow}
                                                        onLongPressRow={handleLongPressRow}
                                                        onOpenMenu={(item) => setContextMenuTarget({ type: 'reminder', item })}
                                                        onPressNote={handlePressNote}
                                                        onPressEvent={(evId) => handlePressEvent(evId)}
                                                        onToggleCardSubtasks={handleToggleCardSubtasks}
                                                        onToggleSubtask={handleToggleSubtask}
                                                        onCompleteDismiss={handleCompleteDismiss}
                                                        onUncomplete={(id) => markAsPending(id)}
                                                        onDeleteDismiss={handleDeleteDismiss}
                                                    />
                                                );
                                            })}
                                        </View>
                                    )}
                                </View>
                            )}
                        </ScrollView>
                    </Animated.View>
                </Reanimated.View>

                {/* 2. VISTA DE NOTAS (Montado bajo demanda en GPU para máximo rendimiento de inicio) */}
                {hasOpenedNotes && (
                    <Reanimated.View
                        style={[StyleSheet.absoluteFill, notesCrossfadeStyle]}
                        pointerEvents={mainActiveTab === 'notes' ? 'auto' : 'none'}
                    >
                        <NotesScreen hideBars />
                    </Reanimated.View>
                )}
            </View>
            <BottomTabBar />

            {/* Modal para Posponer Recordatorios Seleccionados */}
            {isSnoozeModalVisible && (
                <View style={[StyleSheet.absoluteFill, styles.modalOverlay]}>
                    <TouchableOpacity
                        style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassBackdrop }]}
                        activeOpacity={1}
                        onPress={() => setIsSnoozeModalVisible(false)}
                    />
                    <VeyraSurface
                        level={2}
                        radius="lg"
                        style={styles.bulkDeleteCard}
                    >
                        <Text style={[styles.bulkDeleteTitle, { color: colors.textPrimary }]}>
                            {language === 'es' ? 'Posponer seleccionados' : 'Snooze selected'}
                        </Text>
                        <Text style={[styles.bulkDeleteSubtitle, { color: colors.textSecondary }]}>
                            {language === 'es'
                                ? `Elige cuánto tiempo deseas posponer ${selectedReminders.length} recordatorio${selectedReminders.length > 1 ? 's' : ''}`
                                : `Choose how long to snooze ${selectedReminders.length} reminder${selectedReminders.length > 1 ? 's' : ''}`}
                        </Text>
                        <View style={{ gap: 8, width: '100%', marginBottom: 12 }}>
                            <VeyraButton
                                variant="secondary"
                                size="md"
                                label={language === 'es' ? '+10 Minutos' : '+10 Minutes'}
                                iconLeft={<Clock size={16} color={accent.primary} />}
                                onPress={() => handleSnoozeSelected(10)}
                            />
                            <VeyraButton
                                variant="secondary"
                                size="md"
                                label={language === 'es' ? '+1 Hora' : '+1 Hour'}
                                iconLeft={<Clock size={16} color={accent.primary} />}
                                onPress={() => handleSnoozeSelected(60)}
                            />
                            <VeyraButton
                                variant="secondary"
                                size="md"
                                label={language === 'es' ? '+1 Día (Mañana)' : '+1 Day (Tomorrow)'}
                                iconLeft={<Clock size={16} color={accent.primary} />}
                                onPress={() => handleSnoozeSelected(1440)}
                            />
                        </View>
                        <VeyraButton
                            variant="ghost"
                            size="md"
                            label={t('common.cancel', { defaultValue: 'Cancelar' })}
                            onPress={() => setIsSnoozeModalVisible(false)}
                        />
                    </VeyraSurface>
                </View>
            )}

            {/* Menú contextual para Recordatorio / Evento (Posponer, Unirse, Eliminar) */}
            {contextMenuTarget && (
                <View style={[StyleSheet.absoluteFill, styles.modalOverlay]}>
                    <TouchableOpacity
                        style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassBackdrop }]}
                        activeOpacity={1}
                        onPress={() => setContextMenuTarget(null)}
                    />
                    <VeyraSurface level={2} radius="lg" style={styles.bulkDeleteCard}>
                        {contextMenuTarget.type === 'reminder' ? (
                            <>
                                <Text style={[styles.bulkDeleteTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                    {contextMenuTarget.item.title}
                                </Text>
                                <Text style={[styles.bulkDeleteSubtitle, { color: colors.textSecondary }]}>
                                    {language === 'es' ? 'Acciones rápidas del recordatorio' : 'Quick reminder actions'}
                                </Text>
                                <View style={{ gap: 8, width: '100%', marginBottom: 12 }}>
                                    {[
                                        { mins: 15, label: language === 'es' ? 'Posponer +15 min' : 'Snooze +15 min' },
                                        { mins: 60, label: language === 'es' ? 'Posponer +1 hora' : 'Snooze +1 hour' },
                                        { mins: 180, label: language === 'es' ? 'Posponer +3 horas' : 'Snooze +3 hours' },
                                        { mins: 1440, label: language === 'es' ? 'Mañana (+24h)' : 'Tomorrow (+24h)' },
                                    ].map(opt => (
                                        <VeyraButton
                                            key={opt.mins}
                                            variant="secondary"
                                            size="md"
                                            label={opt.label}
                                            iconLeft={<Clock size={15} color={accent.primary} />}
                                            onPress={async () => {
                                                const id = contextMenuTarget.item.id;
                                                setContextMenuTarget(null);
                                                await snoozeReminder(id, opt.mins);
                                            }}
                                        />
                                    ))}
                                    <VeyraButton
                                        variant="danger"
                                        size="md"
                                        label={language === 'es' ? 'Eliminar recordatorio' : 'Delete reminder'}
                                        iconLeft={<Trash2 size={15} color="#FFFFFF" />}
                                        onPress={() => {
                                            const target = contextMenuTarget.item;
                                            setContextMenuTarget(null);
                                            Alert.alert(
                                                language === 'es' ? 'Eliminar recordatorio' : 'Delete reminder',
                                                language === 'es' ? `¿Eliminar "${target.title}"?` : `Delete "${target.title}"?`,
                                                [
                                                    { text: language === 'es' ? 'Cancelar' : 'Cancel', style: 'cancel' },
                                                    { text: language === 'es' ? 'Eliminar' : 'Delete', style: 'destructive', onPress: () => deleteReminder(target.id) },
                                                ]
                                            );
                                        }}
                                    />
                                </View>
                            </>
                        ) : (
                            <>
                                <Text style={[styles.bulkDeleteTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                    {contextMenuTarget.event.title}
                                </Text>
                                <Text style={[styles.bulkDeleteSubtitle, { color: colors.textSecondary }]}>
                                    {language === 'es' ? 'Acciones del evento' : 'Event actions'}
                                </Text>
                                <View style={{ gap: 8, width: '100%', marginBottom: 12 }}>
                                    {(() => {
                                        const meetingUrl = extractEventMeetingUrl(contextMenuTarget.event.location);
                                        if (!meetingUrl) return null;
                                        return (
                                            <VeyraButton
                                                variant="primary"
                                                size="md"
                                                label={language === 'es' ? 'Unirse a reunión' : 'Join meeting'}
                                                iconLeft={<ExternalLink size={15} color="#FFFFFF" />}
                                                onPress={() => {
                                                    setContextMenuTarget(null);
                                                    Linking.openURL(meetingUrl).catch(() => {});
                                                }}
                                            />
                                        );
                                    })()}
                                    {(!contextMenuTarget.event.repeat_rule || contextMenuTarget.event.repeat_rule === 'null') && (
                                        <VeyraButton
                                            variant="secondary"
                                            size="md"
                                            label={language === 'es' ? 'Posponer +24h' : 'Snooze +24h'}
                                            iconLeft={<Clock size={15} color={accent.primary} />}
                                            onPress={async () => {
                                                const ev = contextMenuTarget.event;
                                                setContextMenuTarget(null);
                                                const dayMs = 24 * 60 * 60 * 1000;
                                                await updateEvent(ev.id, {
                                                    start_time_ms: ev.start_time_ms + dayMs,
                                                    end_time_ms: ev.end_time_ms + dayMs,
                                                });
                                            }}
                                        />
                                    )}
                                    <VeyraButton
                                        variant="danger"
                                        size="md"
                                        label={language === 'es' ? 'Eliminar evento' : 'Delete event'}
                                        iconLeft={<Trash2 size={15} color="#FFFFFF" />}
                                        onPress={() => {
                                            const ev = contextMenuTarget.event;
                                            const tMs = contextMenuTarget.itemTime;
                                            setContextMenuTarget(null);
                                            const isRec = Boolean(ev.repeat_rule && ev.repeat_rule !== 'null');
                                            if (isRec) {
                                                setRecurringDeleteTarget({ event: ev, itemTime: tMs });
                                            } else {
                                                Alert.alert(
                                                    language === 'es' ? 'Eliminar evento' : 'Delete event',
                                                    language === 'es' ? `¿Eliminar "${ev.title}"?` : `Delete "${ev.title}"?`,
                                                    [
                                                        { text: language === 'es' ? 'Cancelar' : 'Cancel', style: 'cancel' },
                                                        { text: language === 'es' ? 'Eliminar' : 'Delete', style: 'destructive', onPress: () => deleteEvent(ev.id) },
                                                    ]
                                                );
                                            }
                                        }}
                                    />
                                </View>
                            </>
                        )}
                        <VeyraButton
                            variant="ghost"
                            size="md"
                            label={t('common.cancel', { defaultValue: 'Cancelar' })}
                            onPress={() => setContextMenuTarget(null)}
                        />
                    </VeyraSurface>
                </View>
            )}

            {/* Bulk Delete Confirm Modal */}
            {isBulkDeleteConfirmVisible && (
                <View style={[StyleSheet.absoluteFill, styles.modalOverlay]}>
                    <TouchableOpacity
                        style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassBackdrop }]}
                        activeOpacity={1}
                        onPress={() => setIsBulkDeleteConfirmVisible(false)}
                    />
                    <VeyraSurface
                        level={2}
                        radius="lg"
                        style={styles.bulkDeleteCard}
                    >
                        <Text style={[styles.bulkDeleteTitle, { color: colors.textPrimary }]}>
                            {selectedReminders.length === 1
                                ? t('home.delete_confirm', { count: 1 })
                                : t('home.delete_confirm_plural', { count: selectedReminders.length })}
                        </Text>
                        <Text style={[styles.bulkDeleteSubtitle, { color: colors.textSecondary }]}>
                            {t('home.delete_desc')}
                        </Text>
                        <View style={styles.bulkDeleteButtonsRow}>
                            <VeyraButton
                                variant="secondary"
                                size="md"
                                style={{ flex: 1 }}
                                label={t('home.cancel')}
                                onPress={() => setIsBulkDeleteConfirmVisible(false)}
                            />
                            <VeyraButton
                                variant="danger"
                                size="md"
                                style={{ flex: 1 }}
                                label={t('home.delete')}
                                onPress={async () => {
                                    setIsBulkDeleteConfirmVisible(false);
                                    if (selectedReminders.length > 0) {
                                        await deleteReminders(selectedReminders);
                                    }
                                    if (selectedEvents.length > 0) {
                                        for (const evId of selectedEvents) {
                                            await deleteEvent(evId);
                                        }
                                    }
                                    setSelectedReminders([]);
                                    setSelectedEvents([]);
                                    useSelectionStore.getState().clearSelection();
                                }}
                            />
                        </View>
                    </VeyraSurface>
                </View>
            )}


            {/* Recurring Event Delete Confirm Modal */}
            <RecurringDeleteModal
                visible={Boolean(recurringDeleteTarget)}
                eventTitle={recurringDeleteTarget?.event.title}
                occurrenceDate={recurringDeleteTarget?.itemTime ? new Date(recurringDeleteTarget.itemTime) : undefined}
                onClose={() => setRecurringDeleteTarget(null)}
                onConfirm={handleConfirmRecurringDelete}
            />

            <ImageViewing
                images={galleryImages}
                imageIndex={galleryIndex}
                visible={galleryVisible}
                onRequestClose={() => setGalleryVisible(false)}
                swipeToCloseEnabled={true}
                doubleTapToZoomEnabled={true}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: {
        flex: 1,
    },
    viewingAreaContainer: {
        paddingHorizontal: 24,
        paddingTop: 2,
        paddingBottom: 0,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    viewingAreaSelectionRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
    },
    clearSelectionBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    compactTitle: {
        fontSize: 20,
        fontWeight: '800',
        letterSpacing: -0.4,
    },
    viewingAreaSubtitle: {
        fontSize: 12.5,
        fontWeight: '500',
    },
    compactTabsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 2,
    },
    tabsLeftGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 18,
    },
    compactTabItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 8,
        position: 'relative',
    },
    compactTabItemActive: {},
    compactTabText: {
        fontSize: 14.5,
        letterSpacing: -0.1,
    },
    countBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    countBadgeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    compactTabIndicator: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 2.5,
        borderTopLeftRadius: 2,
        borderTopRightRadius: 2,
    },
    headerActionsRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    headerActionBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    calendarViewWrapper: {
        flex: 1,
        paddingHorizontal: 24,
        paddingTop: 12,
    },
    listWrapper: {
        flex: 1,
    },
    listHeaderContainer: {
        marginBottom: 6,
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 14,
        paddingHorizontal: 2,
    },
    statsLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    statBadge: {
        fontSize: 12,
        fontWeight: '600',
    },
    historyBtn: {
        padding: 4,
    },
    selectionBar: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginBottom: 14,
    },
    selectionBarLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    selectionBarIconBtn: {
        padding: 4,
    },
    selectionCount: {
        fontSize: 13,
        fontWeight: '700',
    },
    selectionBarRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    selectionTopIndicator: {
        paddingVertical: 6,
        paddingHorizontal: 4,
        marginBottom: 8,
    },
    selectionTopText: {
        fontSize: 13,
        fontWeight: '600',
    },
    floatingSelectionPill: {
        position: 'absolute',
        left: 20,
        right: 20,
        borderRadius: 22,
        borderWidth: 1,
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.22,
        shadowRadius: 16,
        elevation: 20,
        zIndex: 1000,
    },
    pillHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
        paddingHorizontal: 2,
    },
    pillCounterContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    pillCloseBtn: {
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pillTitle: {
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    pillSelectAllBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 4,
        paddingHorizontal: 9,
        borderRadius: 12,
        borderWidth: 1,
    },
    pillSelectAllText: {
        fontSize: 11,
        fontWeight: '600',
    },
    pillDivider: {
        height: StyleSheet.hairlineWidth,
        marginHorizontal: 4,
        marginBottom: 8,
    },
    pillActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
    },
    pillActionBtn: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        paddingVertical: 2,
        paddingHorizontal: 8,
        minWidth: 56,
    },
    pillActionIconCircle: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pillActionLabel: {
        fontSize: 10,
        fontWeight: '600',
        letterSpacing: 0.1,
    },
    heroWrapper: {
        marginBottom: 10,
    },
    minimalHeroCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 6,
        elevation: 2,
    },
    heroSelectionBadge: {
        position: 'absolute',
        top: 12,
        right: 12,
        zIndex: 2,
    },
    heroTopRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 6,
    },
    heroTimeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    heroTimeNumber: {
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    heroTimeSuffix: {
        fontSize: 12,
        fontWeight: '500',
    },
    heroCleanTitle: {
        fontSize: 15.5,
        fontWeight: '700',
        lineHeight: 21,
        marginBottom: 4,
    },
    heroSeverityPill: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 1,
    },
    heroSeverityValue: {
        fontSize: 11,
        fontWeight: '700',
    },
    heroCleanDesc: {
        fontSize: 12.5,
        lineHeight: 17,
        marginBottom: 6,
    },
    heroFooterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 4,
    },
    heroSubtasksBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 2,
    },
    heroSubtasksText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    heroAttachmentsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    excelThumbnailBox: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(0, 0, 0, 0.08)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 1,
        overflow: 'hidden',
    },
    excelSheetGrid: {
        position: 'absolute',
        right: 4,
        top: 8,
        width: 16,
        height: 22,
        borderWidth: 1,
        borderColor: '#107C41',
        backgroundColor: '#F3FAF6',
        borderRadius: 2,
        justifyContent: 'space-evenly',
        paddingHorizontal: 1,
    },
    excelGridRow: {
        height: 1,
        backgroundColor: '#107C41',
        opacity: 0.6,
    },
    excelXBadge: {
        position: 'absolute',
        left: 4,
        width: 17,
        height: 18,
        backgroundColor: '#107C41',
        borderRadius: 3,
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 1,
    },
    excelXText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '900',
    },
    pdfThumbnailBox: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(0, 0, 0, 0.08)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 1,
    },
    pdfDocSheet: {
        width: 23,
        height: 26,
        backgroundColor: '#F1F5F9',
        borderRadius: 3,
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 2,
        borderWidth: 0.5,
        borderColor: '#CBD5E1',
        overflow: 'hidden',
    },
    pdfDocFold: {
        position: 'absolute',
        top: 0,
        right: 0,
        width: 6,
        height: 6,
        backgroundColor: '#CBD5E1',
        borderBottomLeftRadius: 3,
    },
    pdfRedTag: {
        backgroundColor: '#DC2626',
        borderRadius: 2,
        paddingHorizontal: 2.5,
        paddingVertical: 0.5,
        marginBottom: 2,
    },
    pdfTagText: {
        color: '#FFFFFF',
        fontSize: 7.5,
        fontWeight: '900',
        letterSpacing: 0.2,
    },
    imageThumbnailBox: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(0, 0, 0, 0.08)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 1,
    },
    imageThumbnailImg: {
        width: '100%',
        height: '100%',
    },
    calmStateContainer: {
        padding: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    calmTitle: {
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    calmSubtitle: {
        fontSize: 12,
        fontWeight: '400',
    },
    itemContainer: {
        marginBottom: 10,
    },
    itemContent: {
        paddingVertical: 14,
        paddingHorizontal: 16,
        gap: 10,
    },
    cardHeaderRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
    },
    cardHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        flex: 1,
    },
    selectionCheck: {
        width: 18,
        height: 18,
        borderRadius: 999,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 1,
    },
    itemTitle: {
        fontWeight: '600',
        fontSize: 15,
        lineHeight: 20,
        letterSpacing: -0.2,
        flex: 1,
    },
    itemEditBtn: {
        padding: 4,
        marginTop: -2,
    },
    cardFooterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingLeft: 18,
        gap: 8,
    },
    cardDateBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        flexShrink: 1,
    },
    itemExactDateText: {
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: -0.1,
    },
    itemRiskRelativeText: {
        fontSize: 11.5,
        fontWeight: '500',
    },
    cardChipsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        flexShrink: 0,
    },
    metaChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3.5,
        paddingHorizontal: 6,
        paddingVertical: 2.5,
        borderRadius: 6,
    },
    metaChipText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    cardSubtasksExpandedBox: {
        marginTop: 6,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(150, 150, 150, 0.18)',
        gap: 6,
    },
    cardSubtaskItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 3,
        paddingHorizontal: 2,
    },
    cardSubtaskCheckbox: {
        width: 17,
        height: 17,
        borderRadius: 4,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 9,
    },
    cardSubtaskItemText: {
        fontSize: 13,
        flex: 1,
        lineHeight: 18,
    },

    modalOverlay: {
        zIndex: 1000,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalCardContainer: {
        width: '100%',
        maxWidth: 360,
    },
    modalGlass: {
        width: '100%',
    },
    modalContent: {
        padding: 20,
    },
    modalHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    modalHeaderActions: {
        flexDirection: 'row',
        gap: 6,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '800',
        marginBottom: 8,
    },
    modalThumbnail: {
        width: 80,
        height: 80,
        borderWidth: 1,
    },
    modalTimeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 4,
    },
    modalTimeText: {
        fontSize: 13,
        fontWeight: '700',
    },
    modalActionButtonsRow: {
        flexDirection: 'row',
        gap: 10,
    },
    deleteConfirmContainer: {
        padding: 20,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        borderRadius: 14,
    },
    deleteConfirmIconWrapper: {
        padding: 12,
        borderRadius: 999,
        marginBottom: 12,
    },
    deleteConfirmTitle: {
        fontSize: 16,
        fontWeight: '800',
        marginBottom: 4,
        textAlign: 'center',
    },
    deleteConfirmSubtitle: {
        fontSize: 13,
        textAlign: 'center',
        marginBottom: 16,
    },
    deleteConfirmButtonsRow: {
        flexDirection: 'row',
        gap: 10,
        width: '100%',
    },
    bulkDeleteCard: {
        width: '100%',
        maxWidth: 340,
        padding: 20,
        zIndex: 1001,
    },
    bulkDeleteTitle: {
        fontSize: 17,
        fontWeight: '800',
        textAlign: 'center',
        marginBottom: 6,
    },
    bulkDeleteSubtitle: {
        fontSize: 13,
        textAlign: 'center',
        marginBottom: 18,
    },
    bulkDeleteButtonsRow: {
        flexDirection: 'row',
        gap: 10,
    },
    eventsHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 14,
        marginBottom: 8,
    },
    quickAddEventBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        gap: 4,
    },
    quickAddEventBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    // ─── Search Bar (Matching Notes Screen) ───
    searchBarWrapper: {
        paddingHorizontal: 20,
        paddingVertical: 6,
        borderBottomWidth: StyleSheet.hairlineWidth,
        minHeight: 52,
        justifyContent: 'center',
    },
    searchExpandedBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        height: 42,
    },
    searchExpandedInput: {
        flex: 1,
        height: 38,
        padding: 0,
        fontWeight: '500',
    },
    searchIconBtn: {
        padding: 4,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchCloseBtn: {
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // ─── Agenda Filter Pills (Matching Notes Screen Aesthetics) ───
    filterPillsContainer: {
        marginBottom: 8,
        marginTop: 2,
    },
    filterPillsScrollContent: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 24,
        paddingVertical: 2,
    },
    agendaChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 6,
        paddingLeft: 10,
        paddingRight: 8,
        borderRadius: 14,
        borderWidth: 1,
    },
    agendaChipText: {
        fontSize: 12,
    },
    agendaChipBadge: {
        fontSize: 10.5,
        fontWeight: '700',
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 8,
        overflow: 'hidden',
    },

    // ─── Hero Event Card Styles ───
    heroEventTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    heroLiveBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 8,
    },
    heroLiveDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#3B82F6',
    },
    heroLiveText: {
        color: '#3B82F6',
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.6,
    },
    heroUpcomingBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4.5,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 8,
    },
    heroUpcomingText: {
        fontSize: 11,
        fontWeight: '600',
    },
    heroEventTimeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    heroEventTimeText: {
        fontSize: 11.5,
        fontWeight: '700',
        color: '#3B82F6',
    },
    heroEventTitle: {
        fontSize: 16,
        fontWeight: '700',
        lineHeight: 22,
        letterSpacing: -0.2,
        marginBottom: 6,
    },
    heroEventMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginBottom: 10,
    },
    heroEventMetaText: {
        fontSize: 12,
        flex: 1,
    },
    heroEventFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 6,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(150, 150, 150, 0.15)',
    },
    heroEventNoteBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 4.5,
        borderRadius: 8,
    },
    heroEventNoteBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: '#3B82F6',
    },
    heroEventDetailsBtn: {
        paddingHorizontal: 10,
        paddingVertical: 4.5,
        borderRadius: 8,
    },
    heroEventDetailsBtnText: {
        fontSize: 11,
        fontWeight: '600',
    },

    // ─── Grouped Section Architecture (Calm, Unified UI) ───
    agendaSectionBlock: {
        marginBottom: 20,
    },
    agendaSectionHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
        paddingHorizontal: 4,
    },
    agendaSectionTitle: {
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.2,
        textTransform: 'capitalize',
    },
    agendaSectionBadge: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    agendaSectionBadgeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    agendaGroupedCard: {
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
    },
    agendaItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 14,
        gap: 12,
    },
    rowDivider: {
        marginHorizontal: 14,
        opacity: 0.45,
    },
    collapsibleWrapper: {
        width: '100%',
        overflow: 'hidden',
    },
    agendaRowWrapper: {
        position: 'relative',
        overflow: 'hidden',
    },
    swipeActionBg: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
    },
    swipeActionContentLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    swipeActionContentRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    swipeActionLabel: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    swipeFrontRow: {
        width: '100%',
    },
    reminderSidePill: {
        width: 4,
        height: 28,
        borderRadius: 2,
    },
    agendaRowContent: {
        flex: 1,
        justifyContent: 'center',
        gap: 3,
        minWidth: 0,
    },
    agendaRowTitleLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    agendaRowTitle: {
        fontSize: 14,
        fontWeight: '600',
        letterSpacing: -0.1,
        flexShrink: 1,
    },
    criticalDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    agendaRowMetaLine: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
    },
    agendaRowTimeWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    agendaRowTimeText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    agendaRowRiskText: {
        fontSize: 11,
        fontWeight: '500',
    },
    agendaRowLocationWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        maxWidth: 130,
    },
    agendaRowLocationText: {
        fontSize: 11,
    },
    agendaRowMiniChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3.5,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    agendaRowMiniChipText: {
        fontSize: 10,
        fontWeight: '600',
    },
    agendaRowActionBtn: {
        padding: 4,
        alignItems: 'center',
        justifyContent: 'center',
    },
    agendaRowSubtasksBox: {
        paddingLeft: 46,
        paddingRight: 14,
        paddingVertical: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        gap: 6,
    },
    agendaRowSubtaskItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 2,
    },
    agendaRowSubtaskText: {
        fontSize: 12,
        flex: 1,
    },
    liveBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
    },
    liveDot: {
        width: 5,
        height: 5,
        borderRadius: 2.5,
    },
    liveBadgeText: {
        fontSize: 10,
        fontWeight: '700',
    },
    liveEventBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 14,
        gap: 8,
    },
    liveEventPulseDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#3B82F6',
    },
    liveEventLabel: {
        fontSize: 10.5,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    liveEventTitle: {
        fontSize: 13,
        fontWeight: '600',
        flex: 1,
    },
    liveEventTime: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    pastEventsToggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 11,
    },
    pastEventsToggleText: {
        fontSize: 12,
        fontWeight: '600',
        flex: 1,
        marginLeft: 7,
    },
    emptyDateCleanContainer: {
        paddingVertical: 32,
        paddingHorizontal: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyIconCircle: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 10,
    },
    emptyDateCleanTitle: {
        fontSize: 15,
        fontWeight: '700',
        letterSpacing: -0.2,
        textAlign: 'center',
    },
    emptyDateCleanSubtitle: {
        fontSize: 12.5,
        marginTop: 4,
        textAlign: 'center',
        letterSpacing: 0.1,
    },
    emptyDateCleanActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 18,
    },
    emptyCleanPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 20,
        borderWidth: 1,
    },
    emptyCleanPillText: {
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.1,
    },
    tagFilterBarContainer: {
        marginTop: 6,
        marginBottom: 2,
    },
    tagFilterScrollContent: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 24,
        paddingVertical: 2,
    },
    tagFilterChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 4.5,
        paddingLeft: 9,
        paddingRight: 8,
        borderRadius: 12,
        borderWidth: 1,
    },
    tagFilterChipText: {
        fontSize: 11.5,
    },
    tagFilterBadge: {
        fontSize: 10,
        fontWeight: '700',
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 7,
        overflow: 'hidden',
    },
    tagChipsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginLeft: 6,
    },
    itemTagChip: {
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        borderWidth: 1,
    },
    itemTagChipText: {
        fontSize: 10,
        fontWeight: '600',
    },
    itemTagChipMore: {
        paddingHorizontal: 4,
        paddingVertical: 1.5,
        borderRadius: 6,
    },
    itemTagChipMoreText: {
        fontSize: 9.5,
        fontWeight: '600',
    },
    // ─── Web-aligned Agenda & Cards Styles ───
    segmentedContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 2,
        borderRadius: 8,
        borderWidth: 1,
        marginHorizontal: 12,
        gap: 2,
    },
    segmentedTab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        paddingVertical: 6,
        paddingHorizontal: 6,
        borderRadius: 6,
        borderWidth: 1,
    },
    segmentedTabText: {
        fontSize: 11,
    },
    agendaTodayHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 8,
        paddingHorizontal: 2,
    },
    agendaTodayHeaderText: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.8,
        textTransform: 'uppercase',
    },
    agendaDayHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 8,
        paddingHorizontal: 2,
    },
    agendaDayHeaderText: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
    },
    agendaDayHeaderDivider: {
        flex: 1,
        height: 1,
        opacity: 0.6,
    },
    agendaDayHeaderCount: {
        fontSize: 10,
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        fontWeight: '600',
    },
    agendaCardsList: {
        gap: 8,
    },
    reminderCardSurface: {
        borderRadius: 8,
        borderWidth: 1,
        paddingVertical: 8,
        paddingHorizontal: 10,
    },
    reminderCardCol: {
        gap: 6,
    },
    reminderCardRow1: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    reminderCheckboxCircle: {
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reminderCardTitle: {
        fontSize: 12.5,
        fontWeight: '600',
        flex: 1,
        letterSpacing: -0.1,
    },
    altaBadge: {
        backgroundColor: 'rgba(251, 113, 133, 0.15)',
        borderColor: 'rgba(251, 113, 133, 0.25)',
        borderWidth: 1,
        paddingHorizontal: 4,
        paddingVertical: 1,
        borderRadius: 4,
    },
    altaBadgeText: {
        color: '#FB7185',
        fontSize: 8,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    sharedOwnerWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        maxWidth: 85,
    },
    sharedOwnerText: {
        fontSize: 9.5,
        fontWeight: '500',
        flexShrink: 1,
    },
    cardMoreBtn: {
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reminderCardRow2: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingLeft: 24,
    },
    reminderMonoTime: {
        fontSize: 10.5,
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        fontWeight: '500',
    },
    reminderStatusText: {
        fontSize: 9.5,
        fontWeight: '500',
        flexShrink: 1,
    },
    reminderChipsWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 24,
    },
    webMetaChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
    },
    webMetaChipText: {
        fontSize: 9.5,
        fontWeight: '500',
    },
    linkedEventDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    eventCardSurface: {
        borderRadius: 8,
        borderWidth: 1,
        paddingVertical: 8,
        paddingHorizontal: 10,
    },
    eventCardTouchable: {
        flexDirection: 'row',
        alignItems: 'stretch',
    },
    eventCardLeftBar: {
        width: 3,
        borderRadius: 999,
        marginRight: 10,
    },
    eventCardCol: {
        flex: 1,
        gap: 4,
    },
    eventCardRow1: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    eventCardIconBox: {
        width: 20,
        height: 20,
        borderRadius: 5,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    eventCardTitle: {
        fontSize: 12.5,
        fontWeight: '700',
        flex: 1,
        letterSpacing: -0.15,
    },
    eventCardRow2: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    eventCardMetaText: {
        fontSize: 11,
        fontWeight: '400',
        flex: 1,
    },
    eventCardNoteBtn: {
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    completedSectionWrap: {
        borderTopWidth: 1,
        marginTop: 8,
        paddingTop: 10,
    },
    completedToggleBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6,
        paddingHorizontal: 4,
    },
    completedToggleLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    completedToggleText: {
        fontSize: 11,
        fontWeight: '600',
    },
    completedListWrap: {
        gap: 8,
        marginTop: 8,
    },
});
