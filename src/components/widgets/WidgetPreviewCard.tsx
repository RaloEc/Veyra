import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
    Calendar,
    CheckCircle2,
    Clock,
    FileText,
    GraduationCap,
    Pin,
    Plus,
    Sparkles,
    Zap,
} from '@tamagui/lucide-icons';

export type WidgetPreviewType = 'today' | 'notes' | 'quick' | 'schedule';

export interface WidgetPreviewCardProps {
    type: WidgetPreviewType;
    isDark: boolean;
    isAmoled: boolean;
    accentColor: string;
    glassmorphic: boolean;
    frostedGlass: boolean;
    highContrast: boolean;
    textScale: number;
    language: string;
    compact?: boolean;
}

/**
 * Renderiza una vista previa fiel e interactiva de los widgets de Android
 * sobre un fondo tipo wallpaper para apreciar en vivo los acabados visuales
 * (Glassmorphic, Esmerilado, Alto Contraste) y la escala de texto.
 */
export function WidgetPreviewCard({
    type,
    isDark,
    isAmoled,
    accentColor,
    glassmorphic,
    frostedGlass,
    highContrast,
    textScale,
    language,
    compact = false,
}: WidgetPreviewCardProps) {
    const isEs = language === 'es';
    const scale = Math.max(0.8, Math.min(1.35, textScale || 1.0));
    const sp = (base: number) => Math.round(base * scale * 10) / 10;

    // Resolver colores y acabado según la configuración actual
    const bgColor = highContrast
        ? (isDark ? '#000000' : '#FFFFFF')
        : frostedGlass
        ? (isDark ? 'rgba(28, 32, 42, 0.72)' : 'rgba(255, 255, 255, 0.74)')
        : glassmorphic
        ? (isDark ? 'rgba(17, 20, 27, 0.62)' : 'rgba(255, 255, 255, 0.65)')
        : isAmoled && isDark
        ? '#000000'
        : isDark
        ? '#12151C'
        : '#FFFFFF';

    const cardSurface = highContrast
        ? (isDark ? '#11141A' : '#F3F4F6')
        : (frostedGlass || glassmorphic)
        ? (isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(255, 255, 255, 0.65)')
        : isDark
        ? '#1C2029'
        : '#F4F6F9';

    const borderColor = highContrast
        ? (isDark ? '#FFFFFF' : '#111827')
        : frostedGlass
        ? (isDark ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.90)')
        : glassmorphic
        ? (isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(15, 23, 42, 0.12)')
        : (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)');

    const textPrimary = isDark ? '#F9FAFB' : '#0F172A';
    const textSecondary = isDark ? '#CBD5E1' : '#475569';
    const textMuted = isDark ? '#94A3B8' : '#64748B';

    const wallpaperBg = isDark ? '#0B1220' : '#DCE7F7';

    return (
        <View
            style={[
                styles.wallpaperWrap,
                {
                    backgroundColor: wallpaperBg,
                    padding: compact ? 10 : 14,
                },
            ]}
        >
            {/* Orbes suaves simulando fondo de pantalla del launcher */}
            <View
                style={[
                    styles.orbTop,
                    { backgroundColor: accentColor, opacity: isDark ? 0.32 : 0.25 },
                ]}
            />
            <View
                style={[
                    styles.orbBottom,
                    { backgroundColor: isDark ? '#8B5CF6' : '#60A5FA', opacity: isDark ? 0.26 : 0.24 },
                ]}
            />

            {/* Contenedor del Widget */}
            <View
                style={[
                    styles.widgetFrame,
                    {
                        backgroundColor: bgColor,
                        borderColor,
                        borderWidth: highContrast ? 2 : frostedGlass ? 1.5 : 1,
                        padding: compact ? 11 : 14,
                    },
                ]}
            >
                {/* Bisel satinado superior cuando Frosted Glass está activo */}
                {frostedGlass && !highContrast && (
                    <View
                        pointerEvents="none"
                        style={[
                            styles.frostedHighlight,
                            {
                                borderTopColor: isDark
                                    ? 'rgba(255, 255, 255, 0.28)'
                                    : 'rgba(255, 255, 255, 0.95)',
                            },
                        ]}
                    />
                )}

                {type === 'today' && (
                    <View style={{ gap: compact ? 6 : 8 }}>
                        <View style={styles.widgetHeaderRow}>
                            <View style={styles.widgetHeaderLeft}>
                                <View style={[styles.badgeIcon, { backgroundColor: `${accentColor}22` }]}>
                                    <Sparkles size={13} color={accentColor as any} />
                                </View>
                                <Text style={[styles.headerTitle, { color: textPrimary, fontSize: sp(13) }]}>
                                    {isEs ? 'Hoy' : 'Today'}
                                </Text>
                            </View>
                            <View style={[styles.pillBadge, { backgroundColor: `${accentColor}22` }]}>
                                <Text style={{ color: accentColor, fontSize: sp(10), fontWeight: '700' }}>
                                    3 {isEs ? 'pendientes' : 'pending'}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.itemCard, { backgroundColor: cardSurface }]}>
                            <CheckCircle2 size={14} color={accentColor as any} />
                            <View style={{ flex: 1 }}>
                                <Text numberOfLines={1} style={{ color: textPrimary, fontSize: sp(12), fontWeight: '600' }}>
                                    {isEs ? 'Revisar presentación' : 'Review presentation'}
                                </Text>
                                <Text numberOfLines={1} style={{ color: textMuted, fontSize: sp(10) }}>
                                    10:30 AM · {isEs ? 'Hoy' : 'Today'}
                                </Text>
                            </View>
                        </View>

                        {!compact && (
                            <View style={[styles.itemCard, { backgroundColor: cardSurface }]}>
                                <Calendar size={14} color="#3B82F6" />
                                <View style={{ flex: 1 }}>
                                    <Text numberOfLines={1} style={{ color: textPrimary, fontSize: sp(12), fontWeight: '600' }}>
                                        {isEs ? 'Reunión de equipo' : 'Team sync'}
                                    </Text>
                                    <Text numberOfLines={1} style={{ color: textMuted, fontSize: sp(10) }}>
                                        04:00 PM · Sala 2
                                    </Text>
                                </View>
                            </View>
                        )}
                    </View>
                )}

                {type === 'notes' && (
                    <View style={{ gap: compact ? 6 : 8 }}>
                        <View style={styles.widgetHeaderRow}>
                            <View style={styles.widgetHeaderLeft}>
                                <View style={[styles.badgeIcon, { backgroundColor: 'rgba(139, 92, 246, 0.18)' }]}>
                                    <FileText size={13} color="#8B5CF6" />
                                </View>
                                <Text style={[styles.headerTitle, { color: textPrimary, fontSize: sp(13) }]}>
                                    {isEs ? 'Notas' : 'Notes'}
                                </Text>
                            </View>
                            <View style={[styles.pillBadge, { backgroundColor: 'rgba(139, 92, 246, 0.16)' }]}>
                                <Pin size={10} color="#8B5CF6" />
                                <Text style={{ color: '#8B5CF6', fontSize: sp(10), fontWeight: '700', marginLeft: 3 }}>
                                    {isEs ? 'Fijadas' : 'Pinned'}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.itemCard, { backgroundColor: cardSurface, alignItems: 'flex-start' }]}>
                            <View style={[styles.noteStripe, { backgroundColor: '#8B5CF6' }]} />
                            <View style={{ flex: 1 }}>
                                <Text numberOfLines={1} style={{ color: textPrimary, fontSize: sp(12), fontWeight: '700' }}>
                                    {isEs ? 'Ideas del proyecto' : 'Project ideas'}
                                </Text>
                                <Text numberOfLines={compact ? 1 : 2} style={{ color: textSecondary, fontSize: sp(10.5), marginTop: 1 }}>
                                    {isEs
                                        ? 'Definir arquitectura, ajustar diseño y validar con equipo...'
                                        : 'Define architecture, polish UI and validate with team...'}
                                </Text>
                            </View>
                        </View>
                    </View>
                )}

                {type === 'quick' && (
                    <View style={{ gap: compact ? 6 : 8 }}>
                        <View style={styles.widgetHeaderRow}>
                            <View style={styles.widgetHeaderLeft}>
                                <View style={[styles.badgeIcon, { backgroundColor: 'rgba(245, 158, 11, 0.18)' }]}>
                                    <Zap size={13} color="#F59E0B" />
                                </View>
                                <Text style={[styles.headerTitle, { color: textPrimary, fontSize: sp(13) }]}>
                                    {isEs ? 'Acciones Rápidas' : 'Quick Actions'}
                                </Text>
                            </View>
                        </View>

                        <View style={styles.quickRow}>
                            <View style={[styles.quickBtn, { backgroundColor: `${accentColor}20` }]}>
                                <Plus size={14} color={accentColor as any} />
                                <Text style={{ color: textPrimary, fontSize: sp(10.5), fontWeight: '600' }}>
                                    {isEs ? 'Tarea' : 'Task'}
                                </Text>
                            </View>
                            <View style={[styles.quickBtn, { backgroundColor: cardSurface }]}>
                                <FileText size={14} color="#8B5CF6" />
                                <Text style={{ color: textPrimary, fontSize: sp(10.5), fontWeight: '600' }}>
                                    {isEs ? 'Nota' : 'Note'}
                                </Text>
                            </View>
                            <View style={[styles.quickBtn, { backgroundColor: cardSurface }]}>
                                <Calendar size={14} color="#3B82F6" />
                                <Text style={{ color: textPrimary, fontSize: sp(10.5), fontWeight: '600' }}>
                                    {isEs ? 'Evento' : 'Event'}
                                </Text>
                            </View>
                        </View>
                    </View>
                )}

                {type === 'schedule' && (
                    <View style={{ gap: compact ? 6 : 8 }}>
                        <View style={styles.widgetHeaderRow}>
                            <View style={styles.widgetHeaderLeft}>
                                <View style={[styles.badgeIcon, { backgroundColor: 'rgba(59, 130, 246, 0.18)' }]}>
                                    <GraduationCap size={13} color="#3B82F6" />
                                </View>
                                <Text style={[styles.headerTitle, { color: textPrimary, fontSize: sp(13) }]}>
                                    {isEs ? 'Horario de Clases' : 'Class Schedule'}
                                </Text>
                            </View>
                            <View style={[styles.pillBadge, { backgroundColor: 'rgba(16, 185, 129, 0.16)' }]}>
                                <Text style={{ color: '#10B981', fontSize: sp(10), fontWeight: '700' }}>
                                    {isEs ? 'En curso' : 'Now'}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.itemCard, { backgroundColor: cardSurface }]}>
                            <Clock size={14} color="#3B82F6" />
                            <View style={{ flex: 1 }}>
                                <Text numberOfLines={1} style={{ color: textPrimary, fontSize: sp(12), fontWeight: '600' }}>
                                    {isEs ? 'Matemáticas Avanzadas' : 'Advanced Math'}
                                </Text>
                                <Text numberOfLines={1} style={{ color: textMuted, fontSize: sp(10) }}>
                                    08:00 - 09:30 · {isEs ? 'Aula B-204' : 'Room B-204'}
                                </Text>
                            </View>
                        </View>
                    </View>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wallpaperWrap: {
        borderRadius: 18,
        overflow: 'hidden',
        position: 'relative',
    },
    orbTop: {
        position: 'absolute',
        top: -28,
        right: -20,
        width: 110,
        height: 110,
        borderRadius: 55,
    },
    orbBottom: {
        position: 'absolute',
        bottom: -32,
        left: -18,
        width: 120,
        height: 120,
        borderRadius: 60,
    },
    widgetFrame: {
        borderRadius: 16,
        overflow: 'hidden',
        position: 'relative',
    },
    frostedHighlight: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        borderRadius: 16,
        borderTopWidth: 1.5,
    },
    widgetHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    widgetHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
    },
    badgeIcon: {
        width: 24,
        height: 24,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontWeight: '700',
    },
    pillBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
    },
    itemCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 11,
    },
    noteStripe: {
        width: 3,
        height: '100%',
        minHeight: 24,
        borderRadius: 2,
    },
    quickRow: {
        flexDirection: 'row',
        gap: 8,
    },
    quickBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        paddingVertical: 9,
        borderRadius: 11,
    },
});
