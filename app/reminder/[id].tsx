import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Image,
    Platform,
    Alert,
    Animated,
    BackHandler,
    TextInput,
    Share,
    useWindowDimensions,
    ActivityIndicator,
    Keyboard,
    Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { format, isPast, isToday, differenceInMinutes, addHours, addDays, setHours, setMinutes } from 'date-fns';
import { es, enUS } from 'date-fns/locale';
import RenderHTML, { HTMLElementModel, HTMLContentModel } from 'react-native-render-html';

const customHtmlElementModels = {
    bold: HTMLElementModel.fromCustomModel({
        tagName: 'bold',
        mixedUAStyles: { fontWeight: 'bold' },
        contentModel: HTMLContentModel.textual,
    }),
    italic: HTMLElementModel.fromCustomModel({
        tagName: 'italic',
        mixedUAStyles: { fontStyle: 'italic' },
        contentModel: HTMLContentModel.textual,
    }),
};
import ImageViewing from 'react-native-image-viewing';
import { Image as ExpoImage } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import {
    ChevronLeft,
    Edit3,
    Trash2,
    Check,
    Clock,
    Zap,
    Repeat,
    FileText,
    AlertTriangle,
    CheckSquare,
    Square,
    MoreVertical,
    X,
    Calendar,
    Share2,
    Plus,
    RotateCcw,
    Shield,
    Copy,
    ChevronRight,
    ChevronDown,
    Paperclip,
    Users,
    Eye,
    ExternalLink,
    Link2,
} from '@tamagui/lucide-icons';

import { Subtask, Reminder, CalendarEvent } from '../../src/types/db';
import { parseNotePages, extractPlainTextFromPages } from '../../src/utils/pageUtils';
import { useStore } from '../../src/store/useStore';
import { useEventsStore } from '../../src/store/useEventsStore';
import { EventService } from '../../src/services/eventService';
import {
    isVeyraAttachmentUri,
    resolveAttachmentUri,
    useResolvedAttachmentSrc,
} from '../../src/services/attachmentUriResolver';
import { useVeyraTheme } from '../../src/theme/useVeyraTheme';
import {
    VeyraSurface,
    VeyraButton,
    VeyraIconButton,
    VeyraBadge,
    VeyraDivider,
} from '../../src/components/ui';
import { ShareModal } from '../../src/components/collaboration/ShareModal';
import { CollaboratorsAvatars } from '../../src/components/collaboration/CollaboratorsAvatars';
import Reanimated, {
    SharedTransition,
} from 'react-native-reanimated';

const reminderSharedTransition = SharedTransition.duration(320);


function HtmlImageRenderer({ tnode }: any) {
    const { src, 'data-size': dataSize, 'data-align': dataAlign, 'data-rotate': dataRotate, 'data-flip': dataFlip } = tnode.attributes || {};
    const { resolvedSrc } = useResolvedAttachmentSrc(src);
    if (!src) return null;

    const { width: windowWidth } = useWindowDimensions();
    const contentWidth = windowWidth - 48;

    let targetWidth = contentWidth;
    if (dataSize) {
        if (dataSize.endsWith('%')) {
            const pct = parseFloat(dataSize) / 100;
            if (!isNaN(pct) && pct > 0) targetWidth = contentWidth * pct;
        } else if (dataSize.endsWith('px')) {
            const px = parseFloat(dataSize);
            if (!isNaN(px) && px > 0) targetWidth = Math.min(contentWidth, px);
        }
    } else {
        const inlineWidth = tnode.styles?.nativeBlockRet?.width || tnode.styles?.nativeTextFlow?.width;
        if (typeof inlineWidth === 'string' && inlineWidth.endsWith('%')) {
            const pct = parseFloat(inlineWidth) / 100;
            if (!isNaN(pct) && pct > 0) targetWidth = contentWidth * pct;
        } else if (typeof inlineWidth === 'number' && inlineWidth > 0) {
            targetWidth = Math.min(contentWidth, inlineWidth);
        }
    }

    const isLeft = dataAlign === 'left' || tnode.classes?.includes('img-align-left');
    const isRight = dataAlign === 'right' || tnode.classes?.includes('img-align-right');
    const alignContainer = isLeft ? 'flex-start' : isRight ? 'flex-end' : 'center';

    const rotate = parseInt(dataRotate || '0', 10) || 0;
    const flip = parseInt(dataFlip || '1', 10) || 1;

    const [aspectRatio, setAspectRatio] = useState<number>(4 / 3);
    const effectiveUri = resolvedSrc || src;

    useEffect(() => {
        if (effectiveUri && !isVeyraAttachmentUri(effectiveUri)) {
            Image.getSize(
                effectiveUri,
                (imgW, imgH) => {
                    if (imgW > 0 && imgH > 0) {
                        setAspectRatio(imgW / imgH);
                    }
                },
                () => { }
            );
        }
    }, [effectiveUri]);

    if (isVeyraAttachmentUri(effectiveUri)) {
        return (
            <View style={{ width: '100%', alignItems: alignContainer, marginVertical: 12 }}>
                <View style={{ width: targetWidth, height: 140, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(150,150,150,0.08)' }}>
                    <ActivityIndicator size="small" />
                </View>
            </View>
        );
    }

    return (
        <View style={{ width: '100%', alignItems: alignContainer, marginVertical: 12 }}>
            <ExpoImage
                source={{ uri: effectiveUri }}
                style={{
                    width: targetWidth,
                    aspectRatio: aspectRatio,
                    borderRadius: 14,
                    transform: [{ scaleX: flip }, { rotate: `${rotate}deg` }],
                }}
                contentFit="contain"
            />
        </View>
    );
}

const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|bmp)(\?.*)?$/i;
const HTTP_URL_RE = /^https?:\/\//i;

function isImageAttachment(uri?: string, name?: string): boolean {
    if (!uri || typeof uri !== 'string') return false;
    const lowerUri = uri.toLowerCase();
    const lowerName = (name || '').toLowerCase();
    return (
        lowerUri.includes('imagepicker') ||
        IMAGE_EXT_RE.test(lowerUri) ||
        IMAGE_EXT_RE.test(lowerName) ||
        lowerUri.startsWith('data:image')
    );
}

function normalizeExternalUrl(raw: string): string {
    const trimmed = raw.trim();
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) {
        return trimmed;
    }
    return `https://${trimmed}`;
}

function ResolvedAttachmentImage({
    uri,
    style,
    indicatorColor,
}: {
    uri: string;
    style: any;
    indicatorColor: string;
}) {
    const { resolvedSrc, isLoading, error } = useResolvedAttachmentSrc(uri);

    if (isLoading || (isVeyraAttachmentUri(uri) && !resolvedSrc && !error)) {
        return (
            <View style={[style, { alignItems: 'center', justifyContent: 'center' }]}>
                <ActivityIndicator size="small" color={indicatorColor} />
            </View>
        );
    }

    if (error || !resolvedSrc) {
        return (
            <View style={[style, { alignItems: 'center', justifyContent: 'center', padding: 6 }]}>
                <AlertTriangle size={18} color={indicatorColor} />
            </View>
        );
    }

    return <ExpoImage source={{ uri: resolvedSrc }} style={style} contentFit="cover" />;
}

const htmlRenderers = {
    img: HtmlImageRenderer,
};

export default function ReminderDetailScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const windowWidth = width;
    const windowHeight = height;
    const { colors, typography, radii, accent, isDark, getControlLevelColor } = useVeyraTheme();

    const reminders = useStore(state => state.reminders);
    const history = useStore(state => state.history);
    const itemTagsMap = useStore(state => state.itemTagsMap);
    const loadTags = useStore(state => state.loadTags);
    const markAsCompleted = useStore(state => state.markAsCompleted);
    const markAsPending = useStore(state => state.markAsPending);
    const snoozeReminder = useStore(state => state.snoozeReminder);
    const deleteReminder = useStore(state => state.deleteReminder);
    const toggleSubtask = useStore(state => state.toggleSubtask);
    const updateReminder = useStore(state => state.updateReminder);
    const addReminder = useStore(state => state.addReminder);
    const language = useStore(state => state.language);
    const locale = language === 'es' ? es : enUS;

    const reminderFromStore = useMemo(() => {
        return reminders.find(r => r.id === id) || history.find(h => h.id === id) || null;
    }, [id, reminders, history]);

    const lastReminderRef = useRef<Reminder | null>(null);
    if (reminderFromStore) {
        lastReminderRef.current = reminderFromStore;
    }
    const reminder = reminderFromStore || lastReminderRef.current;

    const session = useStore(state => state.session);
    const isShared = reminder?.is_shared === 1 || Boolean(reminder?.shared_owner_id);
    const isOwner = !isShared || !reminder?.shared_owner_id || reminder.shared_owner_id === session?.user?.id;
    const isReadOnly = isShared && !isOwner && reminder?.shared_role !== 'editor';

    const [galleryImages, setGalleryImages] = useState<{ uri: string }[]>([]);
    const [galleryIndex, setGalleryIndex] = useState(0);
    const [galleryVisible, setGalleryVisible] = useState(false);
    const [openingAttachmentKey, setOpeningAttachmentKey] = useState<string | null>(null);
    const [isLoadingFallback, setIsLoadingFallback] = useState(!reminder);

    const events = useEventsStore(state => state.events);
    const [fetchedLinkedEvent, setFetchedLinkedEvent] = useState<CalendarEvent | null>(null);

    const linkedEvent = useMemo(() => {
        if (!reminder?.event_id) return null;
        const fromStore = events.find(e => e.id === reminder.event_id && e.deleted !== 1);
        if (fromStore) return fromStore;
        if (fetchedLinkedEvent && fetchedLinkedEvent.id === reminder.event_id && fetchedLinkedEvent.deleted !== 1) {
            return fetchedLinkedEvent;
        }
        return null;
    }, [reminder?.event_id, events, fetchedLinkedEvent]);

    useEffect(() => {
        let cancelled = false;
        const eventId = reminder?.event_id;
        if (!eventId) {
            setFetchedLinkedEvent(null);
            return;
        }
        const fromStore = events.find(e => e.id === eventId && e.deleted !== 1);
        if (fromStore) {
            setFetchedLinkedEvent(fromStore);
            return;
        }
        EventService.getEventById(eventId)
            .then(ev => {
                if (!cancelled) {
                    setFetchedLinkedEvent(ev && ev.deleted !== 1 ? ev : null);
                }
            })
            .catch(() => {
                if (!cancelled) setFetchedLinkedEvent(null);
            });
        return () => {
            cancelled = true;
        };
    }, [reminder?.event_id, events]);

    useEffect(() => {
        if (!reminder && id) {
            let isCancelled = false;
            setIsLoadingFallback(true);
            (async () => {
                try {
                    const { getDB } = await import('../../src/db');
                    const db = await getDB();
                    const local = await db.getFirstAsync<Reminder>('SELECT * FROM reminders WHERE id = ?', [id]);
                    if (local && !isCancelled) {
                        await useStore.getState().loadReminders();
                        return;
                    }
                    const session = useStore.getState().session;
                    if (session?.user?.id) {
                        const { supabase } = await import('../../src/lib/supabase');
                        const { data: remote } = await supabase.from('reminders').select('*').eq('id', id).maybeSingle();
                        if (remote && !isCancelled) {
                            const { SyncService } = await import('../../src/services/syncService');
                            await SyncService.upsertLocalReminder(db, remote, session.user.id);
                            await useStore.getState().loadReminders();
                        }
                    }
                } catch (e) {
                    console.warn('[ReminderDetail] Error al intentar cargar recordatorio:', e);
                } finally {
                    if (!isCancelled) {
                        setIsLoadingFallback(false);
                    }
                }
            })();
            return () => {
                isCancelled = true;
            };
        }
    }, [id, reminder]);

    // Modals
    const [isOptionsModalVisible, setIsOptionsModalVisible] = useState(false);
    const [isSnoozeModalVisible, setIsSnoozeModalVisible] = useState(false);
    const [isRescheduleModalVisible, setIsRescheduleModalVisible] = useState(false);
    const [isShareModalVisible, setIsShareModalVisible] = useState(false);

    const handleShareReminder = () => {
        setIsShareModalVisible(true);
    };

    // Quick Add Subtask State
    const [isAddingSubtask, setIsAddingSubtask] = useState(false);
    const [newSubtaskTitle, setNewSubtaskTitle] = useState('');

    // Collapsible Subtasks State
    const [isSubtasksExpanded, setIsSubtasksExpanded] = useState(true);
    const subtasksAnim = useRef(new Animated.Value(1)).current;

    const toggleSubtasksExpand = () => {
        const next = !isSubtasksExpanded;
        setIsSubtasksExpanded(next);
        Animated.spring(subtasksAnim, {
            toValue: next ? 1 : 0,
            tension: 70,
            friction: 8,
            useNativeDriver: true,
        }).start();
    };

    // Animaciones
    const headerAnim = useRef(new Animated.Value(0)).current;
    const contentAnim = useRef(new Animated.Value(0)).current;
    const bottomBarAnim = useRef(new Animated.Value(0)).current;

    // Animaciones de completado suave
    const [isCompleting, setIsCompleting] = useState(false);
    const completeScaleAnim = useRef(new Animated.Value(1)).current;
    const completeCheckScaleAnim = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        Animated.stagger(40, [
            Animated.timing(headerAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
            Animated.spring(contentAnim, { toValue: 1, tension: 70, friction: 8, useNativeDriver: true }),
            Animated.spring(bottomBarAnim, { toValue: 1, tension: 65, friction: 8, useNativeDriver: true }),
        ]).start();
    }, []);

    const isExiting = useRef(false);

    useFocusEffect(
        React.useCallback(() => {
            isExiting.current = false;
            headerAnim.setValue(1);
            contentAnim.setValue(1);
            bottomBarAnim.setValue(1);
            loadTags().catch(() => { });

            const onHardwareBack = () => {
                handleBack();
                return true;
            };
            const subscription = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
            return () => subscription.remove();
        }, [loadTags])
    );

    const navigateBack = () => {
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace('/');
        }
    };

    const handleBack = () => {
        if (isExiting.current) return;
        isExiting.current = true;
        Keyboard.dismiss();
        navigateBack();
    };

    const handleComplete = async () => {
        if (isReadOnly || isCompleting || isExiting.current || !reminder) return;
        setIsCompleting(true);

        Animated.parallel([
            Animated.sequence([
                Animated.timing(completeScaleAnim, { toValue: 0.94, duration: 80, useNativeDriver: true }),
                Animated.spring(completeScaleAnim, { toValue: 1.05, friction: 3, tension: 160, useNativeDriver: true }),
                Animated.timing(completeScaleAnim, { toValue: 1, duration: 90, useNativeDriver: true }),
            ]),
            Animated.sequence([
                Animated.timing(completeCheckScaleAnim, { toValue: 0.3, duration: 60, useNativeDriver: true }),
                Animated.spring(completeCheckScaleAnim, { toValue: 1.25, friction: 4, tension: 180, useNativeDriver: true }),
                Animated.timing(completeCheckScaleAnim, { toValue: 1, duration: 80, useNativeDriver: true }),
            ]),
        ]).start();

        setTimeout(async () => {
            handleBack();
            await markAsCompleted(reminder.id);
        }, 300);
    };

    // Attachments parser (Hook must be called unconditionally)
    const parsedAttachments = useMemo(() => {
        if (!reminder?.attachments) return [];
        try {
            const parsed = JSON.parse(reminder.attachments);
            return Array.isArray(parsed) ? parsed.map((att: any, idx: number) => {
                const uri = typeof att === 'string' ? att : att.uri;
                const name = typeof att === 'string' ? (att.split('/').pop() || `Archivo ${idx + 1}`) : (att.name || `Archivo ${idx + 1}`);
                return { uri, name };
            }) : [];
        } catch {
            return [];
        }
    }, [reminder?.attachments]);

    const imageAttachments = parsedAttachments.filter(item => {
        const rawUri = item?.uri || (typeof item === 'string' ? item : '');
        return isImageAttachment(rawUri, item?.name);
    });

    const otherAttachments = parsedAttachments.filter(item => {
        if (!item) return false;
        const rawUri = item?.uri || (typeof item === 'string' ? item : '');
        if (!rawUri) return false;
        return !imageAttachments.includes(item);
    });

    const parsedLinks = useMemo(() => {
        if (!reminder?.links) return [];
        try {
            const parsed = JSON.parse(reminder.links);
            if (!Array.isArray(parsed)) return [];
            return parsed
                .map((item: any, idx: number) => {
                    const url = typeof item === 'string' ? item : (item?.url || item?.uri || '');
                    const label = typeof item === 'string' ? '' : (item?.title || item?.name || '');
                    return { url: String(url || '').trim(), label: String(label || '').trim(), key: `link_${idx}` };
                })
                .filter(item => Boolean(item.url));
        } catch {
            return [];
        }
    }, [reminder?.links]);

    // Subtasks parser (Hook must be called unconditionally)
    const parsedSubtasks: Subtask[] = useMemo(() => {
        if (!reminder?.subtasks) return [];
        try {
            const list = JSON.parse(reminder.subtasks);
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    }, [reminder?.subtasks]);

    const completedSubtasksCount = parsedSubtasks.filter(s => s.completed).length;
    const progressPercent = parsedSubtasks.length > 0 ? (completedSubtasksCount / parsedSubtasks.length) * 100 : 0;

    if (!reminder) {
        return (
            <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top', 'left', 'right']}>
                <View style={styles.header}>
                    <VeyraIconButton
                        variant="ghost"
                        size="sm"
                        icon={<ChevronLeft size={24} color={colors.textPrimary} />}
                        onPress={() => {
                            if (router.canGoBack()) {
                                router.back();
                            } else {
                                router.replace('/');
                            }
                        }}
                    />
                </View>
                <View style={styles.emptyContainer}>
                    {isLoadingFallback ? (
                        <ActivityIndicator size="small" color={accent.primary} />
                    ) : (
                        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                            {t('home.no_tasks')}
                        </Text>
                    )}
                </View>
            </SafeAreaView>
        );
    }

    const dueDate = new Date(reminder.due_date_ms);
    const isOverdue = isPast(reminder.due_date_ms) && reminder.status === 'pending';
    const isCompleted = reminder.status === 'completed';

    // Time difference / countdown
    const diffMinutes = differenceInMinutes(reminder.due_date_ms, Date.now());
    const absDiff = Math.abs(diffMinutes);

    let relativeTimeText = '';
    if (absDiff < 60) {
        relativeTimeText = `${absDiff}m`;
    } else if (absDiff < 1440) {
        const h = Math.floor(absDiff / 60);
        const m = absDiff % 60;
        relativeTimeText = m > 0 ? `${h}h ${m}m` : `${h}h`;
    } else {
        const d = Math.floor(absDiff / 1440);
        relativeTimeText = `${d}d`;
    }

    let statusCountdownLabel = '';
    if (isCompleted) {
        statusCountdownLabel = language === 'es' ? 'Completado' : 'Completed';
    } else if (diffMinutes < 0) {
        statusCountdownLabel = language === 'es' ? `vencido hace ${relativeTimeText}` : `overdue by ${relativeTimeText}`;
    } else {
        statusCountdownLabel = language === 'es' ? `en ${relativeTimeText}` : `in ${relativeTimeText}`;
    }

    // Recurrence label
    let repeatLabel = null;
    if (reminder.repeat_rule) {
        try {
            const parsed = JSON.parse(reminder.repeat_rule);
            if (parsed.type && parsed.type !== 'none') {
                repeatLabel = t(`create.recurrence_${parsed.type}`, { defaultValue: parsed.type });
            }
        } catch { }
    }

    // Quick Add Subtask Handler
    const handleAddSubtask = async () => {
        if (!newSubtaskTitle.trim() || !reminder) return;
        const newSubtask: Subtask = {
            id: 'st_' + Date.now().toString(36),
            title: newSubtaskTitle.trim(),
            completed: false,
        };
        const updatedList = [...parsedSubtasks, newSubtask];
        await updateReminder(reminder.id, { subtasks: JSON.stringify(updatedList) });
        setNewSubtaskTitle('');
        setIsAddingSubtask(false);
    };

    // Quick Reschedule Handler
    const handleReschedule = async (targetDate: Date) => {
        if (!reminder) return;
        setIsRescheduleModalVisible(false);
        await updateReminder(reminder.id, {
            due_date_ms: targetDate.getTime(),
            status: 'pending',
        });
    };

    // Share Reminder as plain text
    const handleNativeShareReminder = async () => {
        if (!reminder) return;
        try {
            const dateStr = format(dueDate, language === 'es' ? "EEEE d 'de' MMMM, yyyy • HH:mm" : "EEEE, MMMM d, yyyy • HH:mm", { locale });
            const cleanDesc = extractPlainTextFromPages(reminder.description);

            let msg = `📌 ${reminder.title}\n`;
            msg += `⏰ ${dateStr}\n`;
            msg += `🛡️ Control: ${(reminder.control_level || 'normal').toUpperCase()}\n`;

            if (cleanDesc) {
                msg += `\n📝 Notas:\n${cleanDesc}\n`;
            }

            if (parsedSubtasks.length > 0) {
                msg += `\n☑️ Subtareas (${completedSubtasksCount}/${parsedSubtasks.length}):\n`;
                parsedSubtasks.forEach(s => {
                    msg += `  ${s.completed ? '[x]' : '[ ]'} ${s.title}\n`;
                });
            }

            msg += `\n— Veyra`;

            await Share.share({
                title: reminder.title,
                message: msg,
            });
        } catch (e) {
            console.error('Error sharing reminder', e);
        }
    };

    // Duplicate Reminder
    const handleDuplicate = async () => {
        if (!reminder) return;
        setIsOptionsModalVisible(false);
        const dupTitle = language === 'es' ? `${reminder.title} (Copia)` : `${reminder.title} (Copy)`;
        await addReminder(
            dupTitle,
            reminder.due_date_ms,
            reminder.control_level || 'normal',
            reminder.description,
            reminder.repeat_rule,
            reminder.attachments,
            reminder.links,
            reminder.subtasks
        );
        handleBack();
    };

    const handleLeaveCollab = () => {
        Alert.alert(
            language === 'es' ? 'Dejar de seguir recordatorio' : 'Leave reminder',
            language === 'es'
                ? 'Ya no verás este recordatorio en tus tareas ni recibirás sus actualizaciones en tiempo real.'
                : 'You will no longer see this reminder or receive its real-time updates.',
            [
                { text: t('home.cancel'), style: 'cancel' },
                {
                    text: language === 'es' ? 'Dejar de seguir' : 'Leave',
                    style: 'destructive',
                    onPress: async () => {
                        handleBack();
                        try {
                            const { CollaborationService } = await import('../../src/services/collaborationService');
                            await CollaborationService.leaveCollaboration('reminder', reminder.id);
                        } catch { }
                        await deleteReminder(reminder.id);
                    },
                },
            ]
        );
    };

    const handleDelete = () => {
        if (isReadOnly) {
            handleLeaveCollab();
            return;
        }
        Alert.alert(
            t('home.delete_reminder_q'),
            t('home.action_irreversible'),
            [
                { text: t('home.cancel'), style: 'cancel' },
                {
                    text: t('home.delete'),
                    style: 'destructive',
                    onPress: async () => {
                        handleBack();
                        await deleteReminder(reminder.id);
                    },
                },
            ]
        );
    };

    const openExternalLink = async (rawUrl: string) => {
        const targetUrl = normalizeExternalUrl(rawUrl);
        try {
            const supported = await Linking.canOpenURL(targetUrl);
            if (!supported) {
                await Linking.openURL(targetUrl);
                return;
            }
            await Linking.openURL(targetUrl);
        } catch (err) {
            console.warn('[ReminderDetail] Error opening external link:', err);
            Alert.alert(
                language === 'es' ? 'No se pudo abrir el enlace' : 'Could not open link',
                language === 'es'
                    ? 'Verifica que el enlace sea válido o que tengas un navegador instalado.'
                    : 'Please check that the link is valid or that you have a browser installed.'
            );
        }
    };

    const openImageGallery = async (startIndex: number) => {
        const resolved = await Promise.all(
            imageAttachments.map(async (img) => {
                try {
                    const uri = isVeyraAttachmentUri(img.uri)
                        ? await resolveAttachmentUri(img.uri)
                        : img.uri;
                    return { uri };
                } catch {
                    return { uri: img.uri };
                }
            })
        );
        setGalleryImages(resolved);
        setGalleryIndex(startIndex);
        setGalleryVisible(true);
    };

    const openLocalOrDataUri = async (targetUri: string, fileName?: string) => {
        let localUri = targetUri;

        if (targetUri.startsWith('data:')) {
            const commaIdx = targetUri.indexOf(',');
            if (commaIdx === -1) {
                throw new Error('Invalid data URI');
            }
            const header = targetUri.slice(5, commaIdx);
            const base64Data = targetUri.slice(commaIdx + 1);
            const mime = header.split(';')[0] || 'application/octet-stream';
            const extFromMime = mime.split('/')[1]?.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
            const safeName = (fileName || `attachment_${Date.now()}.${extFromMime}`).replace(/[^a-zA-Z0-9._-]/g, '_');
            const cacheBase = FileSystem.cacheDirectory || FileSystem.documentDirectory;
            if (!cacheBase) {
                throw new Error('No cache directory available');
            }
            localUri = `${cacheBase}veyra_open_${Date.now()}_${safeName}`;
            await FileSystem.writeAsStringAsync(localUri, base64Data, {
                encoding: FileSystem.EncodingType.Base64,
            });
        }

        if (Platform.OS === 'android') {
            if (localUri.startsWith('content://')) {
                await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                    data: localUri,
                    flags: 1,
                });
                return;
            }
            if (localUri.startsWith('file://')) {
                const info = await FileSystem.getInfoAsync(localUri);
                if (!info.exists) {
                    throw new Error(language === 'es' ? 'El archivo ya no existe en el dispositivo.' : 'The file no longer exists on this device.');
                }
            }
            const cUri = await FileSystem.getContentUriAsync(localUri);
            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                data: cUri,
                flags: 1,
            });
        } else if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(localUri);
        } else {
            await Linking.openURL(localUri);
        }
    };

    const openAttachment = async (rawUri: string, fileName?: string, itemKey?: string) => {
        if (!rawUri) return;
        const key = itemKey || rawUri;
        setOpeningAttachmentKey(key);
        try {
            let targetUri = rawUri.trim();

            if (isVeyraAttachmentUri(targetUri)) {
                targetUri = await resolveAttachmentUri(targetUri);
            }

            if (HTTP_URL_RE.test(targetUri) || /^www\./i.test(targetUri)) {
                await openExternalLink(targetUri);
                return;
            }

            await openLocalOrDataUri(targetUri, fileName);
        } catch (err: any) {
            console.warn('[ReminderDetail] Error opening attachment:', err);
            const fallbackMsg = err?.message || (
                language === 'es'
                    ? 'No se pudo abrir este archivo o enlace.'
                    : 'Could not open this file or link.'
            );
            Alert.alert(
                language === 'es' ? 'Error al abrir adjunto' : 'Error opening attachment',
                fallbackMsg
            );
        } finally {
            setOpeningAttachmentKey(prev => (prev === key ? null : prev));
        }
    };

    const linkedEventOffsetLabel = useMemo(() => {
        if (!linkedEvent || reminder?.offset_minutes === null || reminder?.offset_minutes === undefined) {
            return null;
        }
        const offset = reminder.offset_minutes;
        if (offset === 0) {
            return language === 'es' ? 'Al inicio del evento' : 'At event start';
        }
        const abs = Math.abs(offset);
        let amount = '';
        if (abs % 1440 === 0) {
            const d = abs / 1440;
            amount = language === 'es' ? `${d} ${d === 1 ? 'día' : 'días'}` : `${d} ${d === 1 ? 'day' : 'days'}`;
        } else if (abs % 60 === 0) {
            const h = abs / 60;
            amount = `${h}h`;
        } else {
            amount = `${abs} min`;
        }
        if (offset < 0) {
            return language === 'es' ? `${amount} antes` : `${amount} before`;
        }
        return language === 'es' ? `${amount} después` : `${amount} after`;
    }, [linkedEvent, reminder?.offset_minutes, language]);

    const controlColor = getControlLevelColor(reminder.control_level);

    return (
        <View
            style={[styles.screenContainer, { backgroundColor: colors.bg }]}
        >
            <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]} edges={['top', 'left', 'right']}>
                {/* ─── TOP BAR MINIMALISTA ─── */}
                <Animated.View
                    style={[
                        styles.header,
                        {
                            borderBottomColor: colors.borderSubtle,
                            opacity: headerAnim,
                        },
                    ]}
                >
                    <VeyraIconButton
                        variant="ghost"
                        size="sm"
                        icon={<ChevronLeft size={24} color={colors.textPrimary} />}
                        onPress={handleBack}
                    />

                    <View style={styles.headerRightActions}>
                        {reminder && (
                            <CollaboratorsAvatars
                                targetType="reminder"
                                targetId={reminder.id}
                                onPress={handleShareReminder}
                            />
                        )}

                        <VeyraIconButton
                            variant="ghost"
                            size="sm"
                            icon={<Share2 size={19} color={colors.textSecondary} />}
                            onPress={handleShareReminder}
                        />

                        {!isReadOnly && (
                            <VeyraIconButton
                                variant="ghost"
                                size="sm"
                                icon={<Edit3 size={19} color={colors.textSecondary} />}
                                onPress={() => router.push({ pathname: '/create', params: { id: reminder.id } })}
                            />
                        )}

                        <VeyraIconButton
                            variant="ghost"
                            size="sm"
                            icon={<MoreVertical size={20} color={colors.textSecondary} />}
                            onPress={() => setIsOptionsModalVisible(true)}
                        />
                    </View>
                </Animated.View>

                <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 110 }]}
                >
                    <Animated.View style={{ opacity: contentAnim, gap: 20 }}>
                        {/* ─── HERO HEADER SIN CAJAS (EDITORIAL & LIMPIO) ─── */}
                        <View style={styles.heroSection}>
                            {/* Meta Tags Row */}
                            <View style={styles.metaRow}>
                                {isShared && reminder.shared_owner_name && (
                                    <View style={[styles.controlPill, { backgroundColor: isDark ? 'rgba(139, 92, 246, 0.16)' : 'rgba(139, 92, 246, 0.1)' }]}>
                                        <Users size={12} color={accent.primary} />
                                        <Text style={[styles.controlPillText, { color: accent.primary, fontWeight: '600' }]}>
                                            {`De: ${reminder.shared_owner_name}`}
                                        </Text>
                                    </View>
                                )}

                                {isReadOnly && (
                                    <View style={[styles.controlPill, { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.15)' : 'rgba(2, 132, 199, 0.1)' }]}>
                                        <Eye size={12} color={isDark ? '#38BDF8' : '#0284C7'} />
                                        <Text style={[styles.controlPillText, { color: isDark ? '#38BDF8' : '#0284C7', fontWeight: '600' }]}>
                                            {language === 'es' ? 'Solo lectura' : 'View only'}
                                        </Text>
                                    </View>
                                )}

                                <View style={[styles.controlPill, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}>
                                    <View style={[styles.controlDot, { backgroundColor: controlColor.main }]} />
                                    <Text style={[styles.controlPillText, { color: colors.textSecondary }]}>
                                        {reminder.control_level === 'critical'
                                            ? (language === 'es' ? 'Crítico' : 'Critical')
                                            : (language === 'es' ? 'Normal' : 'Normal')}
                                    </Text>
                                </View>

                                {(isCompleted || isCompleting) && (
                                    <View style={[styles.statusBadge, { backgroundColor: isDark ? 'rgba(52, 211, 153, 0.15)' : 'rgba(16, 185, 129, 0.12)' }]}>
                                        <Check size={11} color={isDark ? '#34D399' : '#10B981'} strokeWidth={3} />
                                        <Text style={[styles.statusBadgeText, { color: isDark ? '#34D399' : '#10B981' }]}>
                                            {language === 'es' ? 'Completado' : 'Completed'}
                                        </Text>
                                    </View>
                                )}

                                {repeatLabel && (
                                    <View style={[styles.repeatPill, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}>
                                        <Repeat size={11} color={colors.textMuted} />
                                        <Text style={[styles.repeatPillText, { color: colors.textSecondary }]}>
                                            {repeatLabel}
                                        </Text>
                                    </View>
                                )}

                                {reminder?.id && (itemTagsMap[`reminder:${reminder.id}`] || []).map(tag => (
                                    <View
                                        key={tag.id}
                                        style={[
                                            styles.repeatPill,
                                            {
                                                backgroundColor: `${tag.color || accent.primary}1A`,
                                                borderWidth: 1,
                                                borderColor: `${tag.color || accent.primary}40`,
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.repeatPillText, { color: tag.color || accent.primary, fontWeight: '600' }]}>
                                            #{tag.name}
                                        </Text>
                                    </View>
                                ))}
                            </View>

                            {/* Title Large & Clean */}
                            <Text
                                style={[
                                    styles.title,
                                    { color: (isCompleted || isCompleting) ? (isDark ? '#34D399' : '#10B981') : colors.textPrimary },
                                    (isCompleted || isCompleting) && { textDecorationLine: 'line-through', opacity: 0.75 },
                                ]}
                            >
                                {reminder.title}
                            </Text>

                            {/* Interactive Schedule Bar */}
                            <TouchableOpacity
                                activeOpacity={isReadOnly ? 1 : 0.7}
                                disabled={isReadOnly}
                                onPress={() => {
                                    if (isReadOnly) return;
                                    setIsRescheduleModalVisible(true);
                                }}
                                style={[
                                    styles.dateButton,
                                    {
                                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                                        borderColor: isOverdue ? (isDark ? 'rgba(251, 113, 133, 0.3)' : 'rgba(225, 29, 72, 0.25)') : colors.borderSubtle,
                                    },
                                ]}
                            >
                                <View style={styles.dateButtonLeft}>
                                    <Clock
                                        size={15}
                                        color={isOverdue ? (isDark ? '#FB7185' : '#E11D48') : isCompleted ? (isDark ? '#34D399' : '#10B981') : accent.primary}
                                    />
                                    <Text style={[styles.dateButtonMainText, { color: colors.textPrimary }]}>
                                        {format(dueDate, language === 'es' ? "EEEE d 'de' MMMM, yyyy • HH:mm" : "EEEE, MMMM d, yyyy • HH:mm", { locale })}
                                    </Text>
                                    <Text
                                        style={[
                                            styles.dateButtonSubText,
                                            {
                                                color: isOverdue
                                                    ? (isDark ? '#FB7185' : '#E11D48')
                                                    : isCompleted
                                                        ? (isDark ? '#34D399' : '#10B981')
                                                        : colors.textMuted,
                                            },
                                        ]}
                                    >
                                        • {statusCountdownLabel}
                                    </Text>
                                </View>

                                {!isReadOnly && <ChevronRight size={15} color={colors.textMuted} />}
                            </TouchableOpacity>

                            {/* Linked Event Card */}
                            {linkedEvent && (
                                <TouchableOpacity
                                    activeOpacity={0.72}
                                    onPress={() => router.push({ pathname: '/events/[id]', params: { id: linkedEvent.id } } as any)}
                                    style={[
                                        styles.linkedEventCard,
                                        {
                                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                                            borderColor: colors.borderSubtle,
                                        },
                                    ]}
                                >
                                    <View
                                        style={[
                                            styles.linkedEventAccentBar,
                                            { backgroundColor: linkedEvent.color || accent.primary },
                                        ]}
                                    />
                                    <View style={[styles.linkedEventIconWrap, { backgroundColor: `${linkedEvent.color || accent.primary}1F` }]}>
                                        <Calendar size={15} color={linkedEvent.color || accent.primary} />
                                    </View>
                                    <View style={styles.linkedEventInfo}>
                                        <View style={styles.linkedEventTopRow}>
                                            <Text style={[styles.linkedEventKicker, { color: colors.textMuted }]}>
                                                {language === 'es' ? 'EVENTO ENLAZADO' : 'LINKED EVENT'}
                                            </Text>
                                            {linkedEventOffsetLabel && (
                                                <View style={[styles.linkedEventOffsetBadge, { backgroundColor: `${linkedEvent.color || accent.primary}1A` }]}>
                                                    <Text style={[styles.linkedEventOffsetText, { color: linkedEvent.color || accent.primary }]}>
                                                        {linkedEventOffsetLabel}
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                        <Text style={[styles.linkedEventTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                            {linkedEvent.title}
                                        </Text>
                                        <Text style={[styles.linkedEventMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                                            {linkedEvent.is_all_day
                                                ? `${format(new Date(linkedEvent.start_time_ms), language === 'es' ? "d 'de' MMM, yyyy" : 'MMM d, yyyy', { locale })} • ${language === 'es' ? 'Todo el día' : 'All day'}`
                                                : `${format(new Date(linkedEvent.start_time_ms), language === 'es' ? "d 'de' MMM • HH:mm" : 'MMM d • HH:mm', { locale })}${linkedEvent.end_time_ms > linkedEvent.start_time_ms ? ` - ${format(new Date(linkedEvent.end_time_ms), 'HH:mm', { locale })}` : ''}`}
                                        </Text>
                                    </View>
                                    <ChevronRight size={15} color={colors.textMuted} />
                                </TouchableOpacity>
                            )}
                        </View>

                        <VeyraDivider style={{ opacity: 0.7 }} />

                        {/* ─── DESCRIPCIÓN / NOTAS (DIRECTO EN EL LIENZO) ─── */}
                        {reminder.description ? (
                            <View style={styles.sectionBlock}>
                                <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
                                    {t('create.sections.notes', { defaultValue: 'Notas' })}
                                </Text>

                                <View style={styles.documentBody}>
                                    <RenderHTML
                                        contentWidth={width - 48}
                                        source={{
                                            html: parseNotePages(reminder.description).pages
                                                .map(p => p.content.replace(/<\s*bold\b[^>]*>/gi, '<strong>').replace(/<\s*\/\s*bold\s*>/gi, '</strong>'))
                                                .join('<hr style="border:none;height:16px;" />')
                                        }}
                                        renderers={htmlRenderers}
                                        renderersProps={{
                                            a: {
                                                onPress: (_event: any, href?: string) => {
                                                    if (href) {
                                                        openExternalLink(href);
                                                    }
                                                },
                                            },
                                        }}
                                        customHTMLElementModels={customHtmlElementModels}
                                        baseStyle={{
                                            color: colors.textPrimary,
                                            fontSize: 15.5,
                                            lineHeight: 25,
                                        }}
                                        classesStyles={{
                                            'img-align-left': { alignSelf: 'flex-start' },
                                            'img-align-center': { alignSelf: 'center' },
                                            'img-align-right': { alignSelf: 'flex-end' },
                                        }}
                                        tagsStyles={{
                                            p: { marginTop: 0, marginBottom: 12 },
                                            h1: { fontSize: 20, fontWeight: '800', marginTop: 12, marginBottom: 6, color: colors.textPrimary },
                                            h2: { fontSize: 17, fontWeight: '700', marginTop: 10, marginBottom: 4, color: colors.textPrimary },
                                            ul: { marginBottom: 12, paddingLeft: 18 },
                                            ol: { marginBottom: 12, paddingLeft: 18 },
                                            li: { marginBottom: 5 },
                                        }}
                                    />
                                </View>
                            </View>
                        ) : null}

                        {/* ─── SUBTAREAS / CHECKLIST (DESPLEGABLE & RESPIRABLE) ─── */}
                        {parsedSubtasks.length > 0 && (
                            <View style={styles.sectionBlock}>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={toggleSubtasksExpand}
                                    style={styles.subtasksHeaderRow}
                                >
                                    <View style={styles.subtasksHeaderLeft}>
                                        <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
                                            {t('create.sections.subtasks', { defaultValue: 'Subtareas' })}
                                        </Text>

                                        <Text style={[styles.subtasksCountText, { color: colors.textSecondary }]}>
                                            ({completedSubtasksCount}/{parsedSubtasks.length})
                                        </Text>
                                    </View>

                                    <Animated.View
                                        style={{
                                            transform: [
                                                {
                                                    rotate: subtasksAnim.interpolate({
                                                        inputRange: [0, 1],
                                                        outputRange: ['-90deg', '0deg'],
                                                    }),
                                                },
                                            ],
                                        }}
                                    >
                                        <ChevronDown size={16} color={colors.textMuted} />
                                    </Animated.View>
                                </TouchableOpacity>

                                {isSubtasksExpanded && (
                                    <View style={styles.subtasksCollapsibleContent}>
                                        {/* Progress line */}
                                        <View style={[styles.progressTrack, { backgroundColor: colors.borderSubtle }]}>
                                            <View
                                                style={[
                                                    styles.progressFill,
                                                    {
                                                        backgroundColor: progressPercent === 100 ? (isDark ? '#34D399' : '#10B981') : accent.primary,
                                                        width: `${progressPercent}%`,
                                                    },
                                                ]}
                                            />
                                        </View>

                                        {/* Subtasks Rows */}
                                        <View style={styles.subtasksList}>
                                            {parsedSubtasks.map(item => (
                                                <TouchableOpacity
                                                    key={item.id}
                                                    style={[
                                                        styles.subtaskRow,
                                                        {
                                                            borderBottomColor: colors.borderSubtle,
                                                        },
                                                    ]}
                                                    activeOpacity={isReadOnly ? 0.9 : 0.7}
                                                    onPress={() => {
                                                        if (isReadOnly) {
                                                            Alert.alert(
                                                                language === 'es' ? 'Solo lectura' : 'View only',
                                                                language === 'es'
                                                                    ? 'Este recordatorio es compartido en modo solo lectura.'
                                                                    : 'This reminder is shared in read-only mode.'
                                                            );
                                                            return;
                                                        }
                                                        if (reminder) toggleSubtask(reminder.id, item.id);
                                                    }}
                                                >
                                                    <View
                                                        style={[
                                                            styles.subtaskCheckbox,
                                                            item.completed
                                                                ? { backgroundColor: isDark ? '#34D399' : '#10B981', borderColor: isDark ? '#34D399' : '#10B981' }
                                                                : { borderColor: colors.borderMedium },
                                                        ]}
                                                    >
                                                        {item.completed && <Check size={11} color="#FFFFFF" strokeWidth={3.5} />}
                                                    </View>

                                                    <Text
                                                        style={[
                                                            styles.subtaskTitle,
                                                            {
                                                                color: item.completed ? colors.textMuted : colors.textPrimary,
                                                                textDecorationLine: item.completed ? 'line-through' : 'none',
                                                            },
                                                        ]}
                                                    >
                                                        {item.title}
                                                    </Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>

                                        {/* Quick Add Subtask Input */}
                                        {!isReadOnly && (
                                            isAddingSubtask ? (
                                                <View style={[styles.inlineAddBox, { borderColor: accent.primary }]}>
                                                    <TextInput
                                                        style={[styles.inlineAddInput, { color: colors.textPrimary }]}
                                                        placeholder={language === 'es' ? 'Nueva subtarea...' : 'New subtask...'}
                                                        placeholderTextColor={colors.textMuted}
                                                        value={newSubtaskTitle}
                                                        onChangeText={setNewSubtaskTitle}
                                                        autoFocus
                                                        onSubmitEditing={handleAddSubtask}
                                                    />
                                                    <View style={styles.inlineAddActions}>
                                                        <TouchableOpacity
                                                            onPress={() => {
                                                                setIsAddingSubtask(false);
                                                                setNewSubtaskTitle('');
                                                            }}
                                                            style={styles.inlineCancelBtn}
                                                        >
                                                            <X size={16} color={colors.textMuted} />
                                                        </TouchableOpacity>
                                                        <TouchableOpacity
                                                            onPress={handleAddSubtask}
                                                            style={[styles.inlineSubmitBtn, { backgroundColor: accent.primary }]}
                                                        >
                                                            <Check size={15} color="#FFFFFF" strokeWidth={3} />
                                                        </TouchableOpacity>
                                                    </View>
                                                </View>
                                            ) : (
                                                <TouchableOpacity
                                                    activeOpacity={0.6}
                                                    onPress={() => setIsAddingSubtask(true)}
                                                    style={styles.addSubtaskTextBtn}
                                                >
                                                    <Plus size={15} color={accent.primary} />
                                                    <Text style={[styles.addSubtaskText, { color: accent.primary }]}>
                                                        {language === 'es' ? 'Agregar subtarea' : 'Add subtask'}
                                                    </Text>
                                                </TouchableOpacity>
                                            )
                                        )}
                                    </View>
                                )}
                            </View>
                        )}

                        {/* ─── ADJUNTOS (CARRETE & DOCUMENTOS) ─── */}
                        {parsedAttachments.length > 0 && (
                            <View style={styles.sectionBlock}>
                                <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
                                    {t('create.sections.attachments', { defaultValue: 'Adjuntos' })} ({parsedAttachments.length})
                                </Text>

                                {/* Images Carousel */}
                                {imageAttachments.length > 0 && (
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.imageScroll}>
                                        {imageAttachments.map((img, idx) => (
                                            <TouchableOpacity
                                                key={idx}
                                                activeOpacity={0.85}
                                                onPress={() => openImageGallery(idx)}
                                                style={[styles.imageWrapper, { borderColor: colors.borderSubtle, backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)' }]}
                                            >
                                                <ResolvedAttachmentImage
                                                    uri={img.uri}
                                                    style={styles.imageItem}
                                                    indicatorColor={accent.primary}
                                                />
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                )}

                                {/* Documents & File/URL Attachments */}
                                {otherAttachments.length > 0 && (
                                    <View style={styles.docsList}>
                                        {otherAttachments.map((file, idx) => {
                                            const lowerName = file.name.toLowerCase();
                                            const lowerUri = (file.uri || '').toLowerCase();
                                            const isLink = HTTP_URL_RE.test(lowerUri) || /^www\./i.test(lowerUri);
                                            const isExcel = lowerName.match(/\.(xls|xlsx|csv)$/i) || lowerName.includes('excel') || lowerName.includes('sheet');
                                            const isPdf = lowerName.match(/\.pdf$/i) || lowerName.includes('pdf');
                                            const itemKey = `att_${idx}_${file.uri}`;
                                            const isOpening = openingAttachmentKey === itemKey;

                                            return (
                                                <TouchableOpacity
                                                    key={idx}
                                                    activeOpacity={0.7}
                                                    disabled={isOpening}
                                                    onPress={() => openAttachment(file.uri, file.name, itemKey)}
                                                    style={[
                                                        styles.docRow,
                                                        {
                                                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                                                            borderColor: colors.borderSubtle,
                                                        },
                                                    ]}
                                                >
                                                    <View
                                                        style={[
                                                            styles.docBadge,
                                                            {
                                                                backgroundColor: isLink
                                                                    ? '#0284C7'
                                                                    : isExcel
                                                                        ? '#107C41'
                                                                        : isPdf
                                                                            ? '#DC2626'
                                                                            : accent.primary,
                                                            },
                                                        ]}
                                                    >
                                                        <Text style={styles.docBadgeText}>
                                                            {isLink ? 'URL' : isExcel ? 'XLS' : isPdf ? 'PDF' : 'DOC'}
                                                        </Text>
                                                    </View>

                                                    <View style={styles.docDetails}>
                                                        <Text style={[styles.docTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                                            {file.name}
                                                        </Text>
                                                        <Text style={[styles.docActionText, { color: colors.textMuted }]} numberOfLines={1}>
                                                            {isOpening
                                                                ? (language === 'es' ? 'Abriendo...' : 'Opening...')
                                                                : isLink
                                                                    ? file.uri
                                                                    : (language === 'es' ? 'Tocar para abrir' : 'Tap to open')}
                                                        </Text>
                                                    </View>

                                                    {isOpening ? (
                                                        <ActivityIndicator size="small" color={accent.primary} />
                                                    ) : isLink ? (
                                                        <ExternalLink size={14} color={colors.textMuted} />
                                                    ) : (
                                                        <ChevronRight size={14} color={colors.textMuted} />
                                                    )}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                )}
                            </View>
                        )}

                        {/* ─── ENLACES DE ACCESO (LINKS) ─── */}
                        {parsedLinks.length > 0 && (
                            <View style={styles.sectionBlock}>
                                <Text style={[styles.sectionHeading, { color: colors.textMuted }]}>
                                    {language === 'es' ? 'Enlaces' : 'Links'} ({parsedLinks.length})
                                </Text>

                                <View style={styles.docsList}>
                                    {parsedLinks.map((linkItem) => (
                                        <TouchableOpacity
                                            key={linkItem.key}
                                            activeOpacity={0.7}
                                            onPress={() => openExternalLink(linkItem.url)}
                                            style={[
                                                styles.docRow,
                                                {
                                                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                                                    borderColor: colors.borderSubtle,
                                                },
                                            ]}
                                        >
                                            <View style={[styles.linkIconBox, { backgroundColor: `${accent.primary}1A` }]}>
                                                <Link2 size={14} color={accent.primary} />
                                            </View>

                                            <View style={styles.docDetails}>
                                                <Text style={[styles.docTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                                    {linkItem.label || linkItem.url.replace(/^https?:\/\/(www\.)?/i, '')}
                                                </Text>
                                                <Text style={[styles.docActionText, { color: colors.textMuted }]} numberOfLines={1}>
                                                    {linkItem.url}
                                                </Text>
                                            </View>

                                            <ExternalLink size={14} color={accent.primary} />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        )}
                    </Animated.View>
                </ScrollView>

                {/* ─── BARRA FLOTANTE INFERIOR LIMPIA ─── */}
                <Animated.View
                    style={[
                        styles.bottomBar,
                        {
                            backgroundColor: colors.surface,
                            borderTopColor: colors.borderSubtle,
                            paddingBottom: insets.bottom + 12,
                            opacity: bottomBarAnim,
                        },
                    ]}
                >
                    {isReadOnly ? (
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 }}>
                            <Eye size={18} color={isDark ? '#38BDF8' : '#0284C7'} />
                            <Text style={{ fontSize: 14, fontWeight: '600', color: isDark ? '#38BDF8' : '#0284C7' }}>
                                {language === 'es' ? 'Modo observador (Solo lectura)' : 'Viewer mode (Read only)'}
                            </Text>
                        </View>
                    ) : isCompleted ? (
                        <>
                            <VeyraButton
                                variant="secondary"
                                size="lg"
                                style={{ flex: 1.8 }}
                                label={language === 'es' ? 'Reabrir recordatorio' : 'Reopen reminder'}
                                iconLeft={<RotateCcw size={17} color={accent.primary} />}
                                onPress={async () => {
                                    handleBack();
                                    await markAsPending(reminder.id);
                                }}
                            />
                            <VeyraButton
                                variant="danger"
                                size="lg"
                                style={{ flex: 1.2 }}
                                label={t('home.delete')}
                                iconLeft={<Trash2 size={16} color={isDark ? '#FB7185' : '#E11D48'} />}
                                onPress={handleDelete}
                            />
                        </>
                    ) : (
                        <>
                            <Animated.View style={{ flex: isOverdue ? 2.2 : 1, transform: [{ scale: completeScaleAnim }] }}>
                                <VeyraButton
                                    variant="primary"
                                    size="lg"
                                    style={{
                                        width: '100%',
                                        backgroundColor: isCompleting ? (isDark ? '#059669' : '#10B981') : undefined,
                                        borderColor: isCompleting ? '#34D399' : undefined,
                                    }}
                                    label={isCompleting ? (language === 'es' ? '¡Completado!' : 'Completed!') : t('common.done', { defaultValue: 'Completar' })}
                                    iconLeft={
                                        <Animated.View style={{ transform: [{ scale: completeCheckScaleAnim }] }}>
                                            <Check size={18} color="#FFFFFF" strokeWidth={isCompleting ? 3.5 : 3} />
                                        </Animated.View>
                                    }
                                    onPress={handleComplete}
                                />
                            </Animated.View>
                            {isOverdue && (
                                <VeyraButton
                                    variant="secondary"
                                    size="lg"
                                    style={{ flex: 1.2 }}
                                    label={t('common.snooze', { defaultValue: 'Posponer' })}
                                    iconLeft={<Zap size={16} color={accent.primary} />}
                                    onPress={() => setIsSnoozeModalVisible(true)}
                                />
                            )}
                        </>
                    )}
                </Animated.View>

                {/* ─── MODAL DE REAGENDADO RÁPIDO ─── */}
                {isRescheduleModalVisible && (
                    <View style={[StyleSheet.absoluteFill, styles.modalOverlay]}>
                        <TouchableOpacity
                            style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassBackdrop }]}
                            activeOpacity={1}
                            onPress={() => setIsRescheduleModalVisible(false)}
                        />
                        <VeyraSurface
                            level={2}
                            radius="lg"
                            style={[
                                styles.bottomSheetCard,
                                {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.borderSubtle,
                                    paddingBottom: Math.max(insets.bottom, 16),
                                },
                            ]}
                        >
                            <View style={styles.sheetHandle} />
                            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                                {language === 'es' ? 'Reagendar recordatorio' : 'Reschedule reminder'}
                            </Text>

                            {[
                                {
                                    label: language === 'es' ? 'En 3 horas' : 'In 3 hours',
                                    date: addHours(new Date(), 3),
                                },
                                {
                                    label: language === 'es' ? 'Esta noche (20:00)' : 'Tonight (8:00 PM)',
                                    date: setMinutes(setHours(new Date(), 20), 0),
                                },
                                {
                                    label: language === 'es' ? 'Mañana por la mañana (09:00)' : 'Tomorrow morning (9:00 AM)',
                                    date: setMinutes(setHours(addDays(new Date(), 1), 9), 0),
                                },
                                {
                                    label: language === 'es' ? 'Mañana por la tarde (15:00)' : 'Tomorrow afternoon (3:00 PM)',
                                    date: setMinutes(setHours(addDays(new Date(), 1), 15), 0),
                                },
                                {
                                    label: language === 'es' ? 'En 2 días' : 'In 2 days',
                                    date: addDays(new Date(), 2),
                                },
                            ].map((opt, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                    activeOpacity={0.7}
                                    onPress={() => handleReschedule(opt.date)}
                                >
                                    <Calendar size={18} color={accent.primary} />
                                    <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                        {opt.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}

                            <TouchableOpacity
                                style={[styles.sheetOptionRow, { borderBottomColor: 'transparent' }]}
                                activeOpacity={0.7}
                                onPress={() => {
                                    setIsRescheduleModalVisible(false);
                                    router.push({ pathname: '/create', params: { id: reminder.id } });
                                }}
                            >
                                <Edit3 size={18} color={accent.primary} />
                                <Text style={[styles.sheetOptionText, { color: accent.primary, fontWeight: '700' }]}>
                                    {language === 'es' ? 'Elegir fecha personalizada...' : 'Choose custom date...'}
                                </Text>
                            </TouchableOpacity>
                        </VeyraSurface>
                    </View>
                )}

                {/* ─── MODAL DE POSPONER (SNOOZE) ─── */}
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
                            style={[
                                styles.bottomSheetCard,
                                {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.borderSubtle,
                                    paddingBottom: Math.max(insets.bottom, 16),
                                },
                            ]}
                        >
                            <View style={styles.sheetHandle} />
                            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                                {t('reminder.snooze_for', { defaultValue: 'Posponer recordatorio' })}
                            </Text>

                            {[
                                { label: '+5 minutos', minutes: 5 },
                                { label: '+15 minutos', minutes: 15 },
                                { label: '+1 hora', minutes: 60 },
                                { label: 'Mañana (24 horas)', minutes: 1440 },
                            ].map((opt, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                    activeOpacity={0.7}
                                    onPress={async () => {
                                        setIsSnoozeModalVisible(false);
                                        handleBack();
                                        await snoozeReminder(reminder.id, opt.minutes);
                                    }}
                                >
                                    <Clock size={18} color={accent.primary} />
                                    <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                        {opt.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </VeyraSurface>
                    </View>
                )}

                {/* ─── MODAL DE MÁS OPCIONES ─── */}
                {isOptionsModalVisible && (
                    <View style={[StyleSheet.absoluteFill, styles.modalOverlay]}>
                        <TouchableOpacity
                            style={[StyleSheet.absoluteFill, { backgroundColor: colors.glassBackdrop }]}
                            activeOpacity={1}
                            onPress={() => setIsOptionsModalVisible(false)}
                        />
                        <VeyraSurface
                            level={2}
                            radius="lg"
                            style={[
                                styles.bottomSheetCard,
                                {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.borderSubtle,
                                    paddingBottom: Math.max(insets.bottom, 16),
                                },
                            ]}
                        >
                            <View style={styles.sheetHandle} />
                            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                                {t('reminder.options', { defaultValue: 'Opciones' })}
                            </Text>

                            {!isReadOnly && (
                                <TouchableOpacity
                                    style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                    activeOpacity={0.7}
                                    onPress={() => {
                                        setIsOptionsModalVisible(false);
                                        router.push({ pathname: '/create', params: { id: reminder.id } });
                                    }}
                                >
                                    <Edit3 size={18} color={accent.primary} />
                                    <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                        {t('common.edit', { defaultValue: 'Editar recordatorio' })}
                                    </Text>
                                </TouchableOpacity>
                            )}

                            <TouchableOpacity
                                style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                activeOpacity={0.7}
                                onPress={handleDuplicate}
                            >
                                <Copy size={18} color={accent.primary} />
                                <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                    {language === 'es' ? 'Duplicar recordatorio' : 'Duplicate reminder'}
                                </Text>
                            </TouchableOpacity>

                            {isOwner && (
                                <TouchableOpacity
                                    style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                    activeOpacity={0.7}
                                    onPress={() => {
                                        setIsOptionsModalVisible(false);
                                        handleShareReminder();
                                    }}
                                >
                                    <Users size={18} color={accent.primary} />
                                    <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                        {language === 'es' ? 'Colaborar / Invitar personas' : 'Collaborate / Invite people'}
                                    </Text>
                                </TouchableOpacity>
                            )}

                            <TouchableOpacity
                                style={[styles.sheetOptionRow, { borderBottomColor: colors.borderSubtle }]}
                                activeOpacity={0.7}
                                onPress={() => {
                                    setIsOptionsModalVisible(false);
                                    handleNativeShareReminder();
                                }}
                            >
                                <Share2 size={18} color={accent.primary} />
                                <Text style={[styles.sheetOptionText, { color: colors.textPrimary }]}>
                                    {language === 'es' ? 'Exportar como texto' : 'Export as text'}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[styles.sheetOptionRow, { borderBottomColor: 'transparent' }]}
                                activeOpacity={0.7}
                                onPress={() => {
                                    setIsOptionsModalVisible(false);
                                    setTimeout(handleDelete, 150);
                                }}
                            >
                                <Trash2 size={18} color={isDark ? '#FB7185' : '#E11D48'} />
                                <Text style={[styles.sheetOptionText, { color: isDark ? '#FB7185' : '#E11D48' }]}>
                                    {isReadOnly
                                        ? (language === 'es' ? 'Dejar de seguir recordatorio' : 'Leave reminder')
                                        : t('home.delete', { defaultValue: 'Eliminar recordatorio' })}
                                </Text>
                            </TouchableOpacity>
                        </VeyraSurface>
                    </View>
                )}

                {/* ─── VISOR DE IMÁGENES A PANTALLA COMPLETA ─── */}
                <ImageViewing
                    images={galleryImages}
                    imageIndex={galleryIndex}
                    visible={galleryVisible}
                    onRequestClose={() => setGalleryVisible(false)}
                    swipeToCloseEnabled={true}
                    doubleTapToZoomEnabled={true}
                />

                {/* ─── MODAL DE COLABORACIÓN Y RECURSOS COMPARTIDOS ─── */}
                {reminder && (
                    <ShareModal
                        visible={isShareModalVisible}
                        onClose={() => setIsShareModalVisible(false)}
                        targetType="reminder"
                        targetId={reminder.id}
                        targetTitle={reminder.title}
                        isOwner={isOwner}
                    />
                )}
            </SafeAreaView>
        </View>
    );
}

const styles = StyleSheet.create({
    screenContainer: {
        flex: 1,
    },
    screen: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerRightActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    content: {
        paddingHorizontal: 24,
        paddingTop: 18,
    },
    heroSection: {
        gap: 12,
    },
    metaRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
    },
    controlPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 6,
    },
    controlDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    controlPillText: {
        fontSize: 10.5,
        fontWeight: '700',
        letterSpacing: 0.3,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 6,
    },
    statusBadgeText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    repeatPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 6,
    },
    repeatPillText: {
        fontSize: 10.5,
        fontWeight: '600',
    },
    title: {
        fontSize: 25,
        fontWeight: '800',
        letterSpacing: -0.5,
        lineHeight: 32,
    },
    dateButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 2,
    },
    dateButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        flex: 1,
    },
    dateButtonMainText: {
        fontSize: 13,
        fontWeight: '600',
    },
    dateButtonSubText: {
        fontSize: 12,
        fontWeight: '500',
    },
    sectionBlock: {
        gap: 10,
    },
    sectionHeading: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.8,
    },
    documentBody: {
        paddingTop: 2,
    },
    subtasksHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 4,
    },
    subtasksHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    subtasksCountText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    subtasksCollapsibleContent: {
        gap: 10,
    },
    progressTrack: {
        height: 3.5,
        borderRadius: 2,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 2,
    },
    subtasksList: {
        marginTop: 2,
    },
    subtaskRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 11,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    subtaskCheckbox: {
        width: 18,
        height: 18,
        borderRadius: 5,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
    },
    subtaskTitle: {
        flex: 1,
        fontSize: 14.5,
        fontWeight: '500',
        lineHeight: 20,
    },
    addSubtaskTextBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 8,
        alignSelf: 'flex-start',
    },
    addSubtaskText: {
        fontSize: 13.5,
        fontWeight: '600',
    },
    inlineAddBox: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1.5,
        marginTop: 6,
    },
    inlineAddInput: {
        flex: 1,
        fontSize: 14,
        paddingVertical: 6,
    },
    inlineAddActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    inlineCancelBtn: {
        padding: 6,
    },
    inlineSubmitBtn: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    imageScroll: {
        gap: 10,
        paddingVertical: 4,
    },
    imageWrapper: {
        width: 95,
        height: 95,
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 1,
    },
    imageItem: {
        width: '100%',
        height: '100%',
    },
    docsList: {
        gap: 8,
    },
    docRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 8,
        borderWidth: 1,
    },
    docBadge: {
        paddingHorizontal: 5,
        paddingVertical: 2,
        borderRadius: 4,
        alignItems: 'center',
        justifyContent: 'center',
    },
    docBadgeText: {
        color: '#FFFFFF',
        fontSize: 9.5,
        fontWeight: '900',
        letterSpacing: 0.3,
    },
    docDetails: {
        flex: 1,
    },
    docTitle: {
        fontSize: 13,
        fontWeight: '600',
    },
    docActionText: {
        fontSize: 10.5,
        fontWeight: '500',
        marginTop: 1,
    },
    linkIconBox: {
        width: 28,
        height: 28,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkedEventCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        paddingRight: 12,
        paddingLeft: 0,
        borderRadius: 12,
        borderWidth: 1,
        overflow: 'hidden',
    },
    linkedEventAccentBar: {
        width: 4,
        alignSelf: 'stretch',
    },
    linkedEventIconWrap: {
        width: 30,
        height: 30,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    linkedEventInfo: {
        flex: 1,
        gap: 2,
    },
    linkedEventTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    linkedEventKicker: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    linkedEventOffsetBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 5,
    },
    linkedEventOffsetText: {
        fontSize: 10,
        fontWeight: '700',
    },
    linkedEventTitle: {
        fontSize: 14,
        fontWeight: '700',
    },
    linkedEventMeta: {
        fontSize: 12,
        fontWeight: '500',
    },
    bottomBar: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 20,
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    emptyText: {
        fontSize: 15,
        fontWeight: '500',
    },
    modalOverlay: {
        zIndex: 2000,
        justifyContent: 'flex-end',
    },
    bottomSheetCard: {
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0,
        borderTopWidth: 1,
        paddingHorizontal: 20,
        paddingTop: 12,
        gap: 4,
    },
    sheetHandle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(150, 150, 150, 0.3)',
        alignSelf: 'center',
        marginBottom: 10,
    },
    sheetTitle: {
        fontSize: 16,
        fontWeight: '800',
        letterSpacing: -0.2,
        marginBottom: 8,
        textAlign: 'center',
    },
    sheetOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 13,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    sheetOptionText: {
        fontSize: 14.5,
        fontWeight: '600',
    },
});
