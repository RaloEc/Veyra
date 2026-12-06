import React from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
} from 'react-native';
import { format, isSameDay } from 'date-fns';
import { es, enUS } from 'date-fns/locale';
import { CalendarEvent } from '../../types/db';
import { isEventOccurringOnDate } from '../../services/eventService';
import { useVeyraTheme } from '../../theme/useVeyraTheme';
import { useStore } from '../../store/useStore';
import { hexWithAlpha, formatEventLocationLabel } from '../../utils/colorUtils';
import {
    FileText,
    Calendar as CalendarIcon,
} from '@tamagui/lucide-icons';
import { useRouter } from 'expo-router';

interface EventItemRowProps {
    event: CalendarEvent;
    itemTime?: number;
    occurrenceDate?: Date;
    onPress?: () => void;
    onLongPress?: () => void;
    onPressNote?: (noteId?: string | null) => void;
    onCreateNoteForEvent?: (event: CalendarEvent) => void;
}

export function EventItemRow({
    event,
    itemTime,
    occurrenceDate,
    onPress,
    onLongPress,
    onPressNote,
    onCreateNoteForEvent,
}: EventItemRowProps) {
    const router = useRouter();
    const { colors } = useVeyraTheme();
    const language = useStore(s => s.language);
    const dateLocale = language === 'es' ? es : enUS;

    const startDate = new Date(event.start_time_ms);
    const endDate = new Date(event.end_time_ms);

    const startTimeFormatted = format(startDate, 'HH:mm');
    const endTimeFormatted = format(endDate, 'HH:mm');

    const nowMs = Date.now();
    const today = new Date(nowMs);
    const targetDate = itemTime ? new Date(itemTime) : (occurrenceDate || startDate);
    const isTargetToday = isSameDay(targetDate, today);
    const occursToday = isTargetToday && isEventOccurringOnDate(event, today);
    let isHappeningNow = false;
    if (occursToday) {
        const startToday = new Date(today);
        startToday.setHours(startDate.getHours(), startDate.getMinutes(), startDate.getSeconds(), startDate.getMilliseconds());
        const endToday = new Date(today);
        endToday.setHours(endDate.getHours(), endDate.getMinutes(), endDate.getSeconds(), endDate.getMilliseconds());
        isHappeningNow = nowMs >= startToday.getTime() && nowMs <= endToday.getTime();
    }

    const eventColor = event.color || '#3B82F6';
    const isRecurring = Boolean(event.repeat_rule && event.repeat_rule !== 'null');
    const locationLabel = formatEventLocationLabel(event.location);

    const datePrefix = !isTargetToday
        ? `${format(targetDate, 'd MMM', { locale: dateLocale }).toLowerCase()} · `
        : '';
    const timeText = Boolean(event.is_all_day)
        ? (language === 'es' ? 'Todo el día' : 'All day')
        : `${startTimeFormatted} - ${endTimeFormatted}`;
    const metaLine = `${datePrefix}${timeText}${locationLabel ? ` · ${locationLabel}` : ''}${isRecurring ? ' · ↻' : ''}`;

    const handleNotePress = (e: any) => {
        if (e && e.stopPropagation) e.stopPropagation();
        if (event.note_id) {
            if (onPressNote) {
                onPressNote(event.note_id);
            } else {
                router.push({
                    pathname: '/notes/[id]',
                    params: { id: event.note_id },
                });
            }
        } else if (onCreateNoteForEvent) {
            onCreateNoteForEvent(event);
        }
    };

    const eventTintBg = hexWithAlpha(eventColor, isHappeningNow ? 0.11 : 0.05);
    const eventBorderColor = hexWithAlpha(eventColor, isHappeningNow ? 0.38 : 0.19);

    return (
        <TouchableOpacity
            activeOpacity={0.78}
            onPress={onPress || (() => router.push({ pathname: '/events/[id]', params: { id: event.id } }))}
            onLongPress={onLongPress}
            style={[
                styles.cardContainer,
                {
                    backgroundColor: eventTintBg,
                    borderColor: eventBorderColor,
                },
            ]}
        >
            {/* Barra vertical izquierda de 3dp */}
            <View style={[styles.leftBar, { backgroundColor: eventColor }]} />

            {/* Contenido principal */}
            <View style={styles.contentCol}>
                {/* Fila 1: Icono en caja + Título + Badge EN CURSO */}
                <View style={styles.row1}>
                    <View
                        style={[
                            styles.eventIconBox,
                            {
                                backgroundColor: hexWithAlpha(eventColor, 0.13),
                                borderColor: hexWithAlpha(eventColor, 0.21),
                            },
                        ]}
                    >
                        <CalendarIcon size={10} color={eventColor as any} />
                    </View>

                    <Text
                        style={[styles.itemTitle, { color: colors.textPrimary }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                    >
                        {event.title}
                    </Text>

                    {isHappeningNow && (
                        <View style={[styles.liveBadge, { backgroundColor: hexWithAlpha(eventColor, 0.14) }]}>
                            <View style={[styles.liveDot, { backgroundColor: eventColor }]} />
                            <Text style={[styles.liveBadgeText, { color: eventColor }]}>
                                {language === 'es' ? 'EN CURSO' : 'LIVE'}
                            </Text>
                        </View>
                    )}
                </View>

                {/* Fila 2: Metadatos + icono discreto de nota */}
                <View style={styles.row2}>
                    <Text
                        style={[styles.metaText, { color: colors.textSecondary }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                    >
                        {metaLine}
                    </Text>

                    {Boolean(event.note_id) && (
                        <TouchableOpacity
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={handleNotePress}
                            activeOpacity={0.7}
                            style={styles.noteIconBtn}
                        >
                            <FileText size={12} color={colors.textMuted as any} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    cardContainer: {
        flexDirection: 'row',
        alignItems: 'stretch',
        borderRadius: 8,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderWidth: 1,
        marginBottom: 8,
    },
    leftBar: {
        width: 3,
        borderRadius: 999,
        marginRight: 10,
    },
    contentCol: {
        flex: 1,
        gap: 4,
    },
    row1: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    eventIconBox: {
        width: 20,
        height: 20,
        borderRadius: 5,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    itemTitle: {
        fontSize: 12.5,
        fontWeight: '700',
        letterSpacing: -0.15,
        flex: 1,
    },
    liveBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        gap: 4,
    },
    liveDot: {
        width: 4,
        height: 4,
        borderRadius: 2,
    },
    liveBadgeText: {
        fontSize: 8.5,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    row2: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    metaText: {
        fontSize: 11,
        fontWeight: '400',
        flex: 1,
    },
    noteIconBtn: {
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
