import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LayoutAnimation } from 'react-native';
import { ReminderService } from '../services/reminderService';
import { NotificationService } from '../services/notificationService';
import { ComplianceService } from '../services/complianceService';
import { WidgetService, registerWidgetStoreCallbacks } from '../services/widgetService';
import { updateTodayWidget, updateWidgetTheme } from '../widgets/widgetUpdater';
import { CollaborationService } from '../services/collaborationService';
import { triggerReminderCompletionCelebration } from '../services/celebrationService';
import { SyncService, registerSyncStoreHandlers } from '../services/syncService';
import { TagService, registerTagsChangedListener } from '../services/TagService';
import { supabase } from '../lib/supabase';
import { trackUsage } from '../services/telemetryService';
import { parseRepeatRule, getNextRecurrenceDate } from '../utils/recurrence';
import { Reminder, ControlLevel, ReminderStatus, Tag, normalizeControlLevel } from '../types/db';
import { AccentTheme, isValidAccentTheme } from '../theme/accentColors';

let lastLocalAccentChangeAt = 0;
export function getLastLocalAccentChangeAt() {
    return lastLocalAccentChangeAt;
}
import { defaultLanguage } from '../lib/i18n';

const externalStoreReloaders: Array<() => Promise<any>> = [];
export function registerExternalStoreReloader(fn: () => Promise<any>) {
    externalStoreReloaders.push(fn);
}

const safeParseArray = (jsonString: string | null | undefined): string[] => {
    if (!jsonString) return [];
    try {
        const parsed = JSON.parse(jsonString);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

interface AppState {
    reminders: Reminder[];
    history: Reminder[];
    allTags: Tag[];
    itemTagsMap: Record<string, Tag[]>;
    loadTags: () => Promise<void>;
    isRemindersDirty: boolean;
    markRemindersDirty: (dirty: boolean) => void;
    isLoading: boolean;
    loadReminders: () => Promise<void>;
    loadHistory: () => Promise<void>;
    addReminder: (title: string, dueDate: number, controlLevel: ControlLevel, description?: string, repeatRule?: string, attachments?: string, links?: string, subtasks?: string, eventId?: string | null, offsetMinutes?: number | null, tagNames?: string[]) => Promise<Reminder | void>;
    markAsCompleted: (id: string) => Promise<void>;
    markRemindersAsCompleted: (ids: string[]) => Promise<void>;
    markAsPending: (id: string) => Promise<void>;
    updateReminder: (id: string, updates: Partial<Reminder>, tagNames?: string[]) => Promise<void>;
    toggleSubtask: (reminderId: string, subtaskId: string) => Promise<void>;
    deleteReminder: (id: string) => Promise<void>;
    deleteReminders: (ids: string[]) => Promise<void>;
    restoreReminder: (id: string) => Promise<void>;
    restoreRemindersBatch: (ids: string[]) => Promise<void>;
    reactivateReminder: (id: string) => Promise<void>;
    reactivateRemindersBatch: (ids: string[]) => Promise<void>;
    deleteForever: (id: string) => Promise<void>;
    deleteRemindersForeverBatch: (ids: string[]) => Promise<void>;
    emptyRemindersTrash: () => Promise<void>;
    snoozeReminder: (id: string, minutes: number, isMassSnooze?: boolean) => Promise<void>;
    snoozeRemindersBatch: (ids: string[], minutes: number) => Promise<void>;
    toggleTheme: () => void;
    theme: 'system' | 'light' | 'dark';
    setTheme: (theme: 'system' | 'light' | 'dark') => void;
    amoledEnabled: boolean;
    setAmoledEnabled: (enabled: boolean) => void;
    onboardingCompleted: boolean;
    userName: string | null;
    userEmail: string | null;
    userAvatar?: string | null;
    completeOnboarding: () => void;
    setUserName: (name: string) => void;
    setUserEmail: (email: string) => void;
    setUserAvatar: (avatar: string | null, fromRemote?: boolean) => void;
    defaultControlLevel: ControlLevel;
    isHydrated: boolean;
    session: any | null;
    setSession: (session: any | null) => void;
    signOut: () => Promise<void>;
    detailReminder: Reminder | null;
    setDetailReminder: (reminder: Reminder | null) => void;
    setDefaultControlLevel: (level: ControlLevel) => void;
    soundSettings: {
        normal: string;
        critical: string;
    };
    setSoundSetting: (level: 'normal' | 'critical', sound: string) => void;
    isPremium: boolean;
    setPremium: (status: boolean) => void;
    language: string;
    setLanguage: (lang: string) => void;
    cloudSyncEnabled: boolean;
    setCloudSyncEnabled: (enabled: boolean) => void;
    isSyncing: boolean;
    lastSyncTime: number | null;
    syncError: string | null;
    triggerSync: (isInitialLogin?: boolean, isBackground?: boolean) => Promise<void>;
    accentTheme: AccentTheme;
    setAccentTheme: (theme: AccentTheme, isFromRemote?: boolean) => void;
    homeViewMode: 'list' | 'calendar';
    setHomeViewMode: (mode: 'list' | 'calendar') => void;
    tabTransitionDirection: 'forward' | 'backward' | 'none';
    setTabTransitionDirection: (direction: 'forward' | 'backward' | 'none') => void;
    mainActiveTab: 'reminders' | 'notes';
    setMainActiveTab: (tab: 'reminders' | 'notes') => void;
    widgetTextScale: number;
    setWidgetTextScale: (scale: number) => void;
    widgetHighContrast: boolean;
    setWidgetHighContrast: (enabled: boolean) => void;
    widgetGlassmorphic: boolean;
    setWidgetGlassmorphic: (enabled: boolean) => void;
    widgetFrostedGlass: boolean;
    setWidgetFrostedGlass: (enabled: boolean) => void;
    vibrationEnabled: boolean;
    setVibrationEnabled: (enabled: boolean) => void;
    notePageFormat: 'infinite' | 'a4';
    setNotePageFormat: (format: 'infinite' | 'a4') => void;
    notePaperMode: 'auto' | 'light';
    setNotePaperMode: (mode: 'auto' | 'light') => void;
}

let currentSyncStartTime = 0;
let pendingFollowUpSync = false;
let loadRemindersInFlight: Promise<void> | null = null;
let loadTagsInFlight: Promise<void> | null = null;

export const useStore = create<AppState>()(
    persist(
        (set, get) => ({
            reminders: [],
            history: [],
            allTags: [],
            itemTagsMap: {},
            loadTags: async () => {
                if (loadTagsInFlight) return loadTagsInFlight;
                loadTagsInFlight = (async () => {
                    try {
                        const [allTags, itemTagsMap] = await Promise.all([
                            TagService.getAllTags(),
                            TagService.getAllItemTagsMap(),
                        ]);
                        set({ allTags, itemTagsMap });
                    } catch (err: any) {
                        if (!err?.message?.includes('no such table')) {
                            console.warn('[useStore] Error loading tags:', err);
                        }
                    } finally {
                        loadTagsInFlight = null;
                    }
                })();
                return loadTagsInFlight;
            },
            isRemindersDirty: true,
            markRemindersDirty: (dirty: boolean) => set({ isRemindersDirty: dirty }),
            theme: 'system',
            isLoading: false,

            loadReminders: async () => {
                if (loadRemindersInFlight) {
                    return loadRemindersInFlight;
                }
                if (get().reminders.length === 0) {
                    set({ isLoading: true });
                }
                loadRemindersInFlight = (async () => {
                    try {
                        const reminders = await ReminderService.getReminders();
                        set({ reminders, isRemindersDirty: false, isLoading: false });
                        get().loadTags().catch(() => { });
                        updateTodayWidget(reminders).catch(() => { });
                    } catch (error: any) {
                        if (!error.message?.includes('no such table')) console.error(error);
                        set({ isLoading: false });
                    } finally {
                        loadRemindersInFlight = null;
                    }
                })();
                return loadRemindersInFlight;
            },

            loadHistory: async () => {
                try {
                    const history = await ReminderService.getHistory();
                    set({ history, isLoading: false });
                } catch (error) {
                    console.error('Failed to load history', error);
                }
            },

            addReminder: async (title, dueDate, controlLevel, description, repeatRule, attachments, links, subtasks, eventId, offsetMinutes, tagNames) => {
                const activeCount = get().reminders.filter(r => r.status === 'pending').length;
                if (activeCount >= 100) {
                    set({});
                    alert("Has alcanzado el límite de seguridad de 100 recordatorios activos. Completa o elimina algunos para seguir creando.");
                    return;
                }
                try {
                    const userId = get().session?.user?.id || 'local_user';
                    const reminder = await ReminderService.createReminder(title, dueDate, controlLevel, userId, description, repeatRule, attachments, links, subtasks, eventId, offsetMinutes);
                    if (tagNames !== undefined) {
                        await TagService.setTagsForItem('reminder', reminder.id, tagNames);
                    }
                    const notifIds = await NotificationService.scheduleReminderNotification(reminder, get().soundSettings);
                    if (notifIds.length > 0) {
                        await ReminderService.updateReminder(reminder.id, { notification_ids: JSON.stringify(notifIds) });
                    }
                    await get().loadReminders();
                    await get().loadTags();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                    trackUsage('reminders', 'create');
                    return reminder;
                } catch (error) {
                    console.error('Failed to create reminder', error);
                }
            },

            markAsCompleted: async (id) => {
                try {
                    let reminder = get().reminders.find(r => r.id === id);
                    if (!reminder) {
                        reminder = await ReminderService.getReminderById(id) || undefined;
                    }
                    if (!reminder) return;
                    if (reminder.is_shared === 1 && reminder.shared_role === 'viewer') return;

                    // Celebración visual y sonora al completar (grand finale si era la última tarea pendiente de hoy)
                    const nowMs = Date.now();
                    const todayEnd = new Date();
                    todayEnd.setHours(23, 59, 59, 999);
                    const todayEndMs = todayEnd.getTime();
                    const pendingToday = get().reminders.filter((r) => {
                        if (r.status === 'completed') return false;
                        const effectiveDue =
                            r.snooze_until_ms && r.snooze_until_ms > nowMs ? r.snooze_until_ms : r.due_date_ms;
                        return effectiveDue <= todayEndMs;
                    });
                    const allTodayCompleted =
                        pendingToday.length === 1 && pendingToday[0].id === id;
                    triggerReminderCompletionCelebration({ allTodayCompleted });
                    trackUsage('reminders', 'complete');

                    // Limpiar inmediatamente notificaciones de la barra (tanto nativas como de expo)
                    const storedIds = safeParseArray(reminder.notification_ids);
                    await NotificationService.cancelNotificationsForReminder(id, storedIds);

                    let nextDate: number | null = null;
                    if (reminder.repeat_rule) {
                        const rule = parseRepeatRule(reminder.repeat_rule);
                        if (rule) {
                            nextDate = getNextRecurrenceDate(reminder.due_date_ms, rule);
                        }
                    }

                    const isCollaborative =
                        reminder.is_shared === 1 ||
                        Boolean(reminder.shared_owner_id) ||
                        (await CollaborationService.hasCollaborators('reminder', id));

                    if (nextDate) {
                        let resetSubtasksJson: string | undefined;
                        if (reminder.subtasks) {
                            try {
                                const parsed = JSON.parse(reminder.subtasks);
                                if (Array.isArray(parsed) && parsed.length > 0) {
                                    resetSubtasksJson = JSON.stringify(
                                        parsed.map((st: any) => ({ ...st, completed: false }))
                                    );
                                }
                            } catch {}
                        }

                        const rescheduledReminder: Reminder = {
                            ...reminder,
                            due_date_ms: nextDate,
                            snooze_until_ms: undefined,
                            status: 'pending',
                            retry_count: 0,
                            next_attempt_ms: nextDate,
                            ...(resetSubtasksJson !== undefined ? { subtasks: resetSubtasksJson } : {}),
                        };

                        const notifIds = await NotificationService.scheduleReminderNotification(
                            rescheduledReminder,
                            get().soundSettings
                        );

                        await ReminderService.updateReminder(id, {
                            due_date_ms: nextDate,
                            snooze_until_ms: null as any,
                            status: 'pending',
                            retry_count: 0,
                            next_attempt_ms: nextDate,
                            notification_ids: JSON.stringify(notifIds),
                            ...(resetSubtasksJson !== undefined ? { subtasks: resetSubtasksJson } : {}),
                        });
                        await ComplianceService.logEvent(id, 'completed');

                        if (isCollaborative) {
                            CollaborationService.notifyChange({
                                targetType: 'reminder',
                                targetId: reminder.id,
                                action: 'completed',
                                itemTitle: reminder.title,
                                details: 'Completó la toma y reprogramó la siguiente ocurrencia',
                            });
                        }
                    } else {
                        await ReminderService.markAsCompleted(id);
                        await ComplianceService.logEvent(id, 'completed');

                        if (isCollaborative) {
                            CollaborationService.notifyChange({
                                targetType: 'reminder',
                                targetId: reminder.id,
                                action: 'completed',
                                itemTitle: reminder.title,
                            });
                        }
                    }

                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to complete reminder', error);
                }
            },

            markRemindersAsCompleted: async (ids) => {
                try {
                    const editableIds = ids.filter(id => {
                        const r = get().reminders.find(rem => rem.id === id);
                        return !(r && r.is_shared === 1 && r.shared_role === 'viewer');
                    });
                    if (editableIds.length === 0) return;

                    const idsSet = new Set(editableIds);
                    // Optimistic update
                    set(state => ({
                        reminders: state.reminders.map(r => idsSet.has(r.id) ? { ...r, status: 'completed', last_modified_ms: Date.now() } : r)
                    }));

                    for (const id of editableIds) {
                        const reminder = get().reminders.find(r => r.id === id);
                        if (reminder) {
                            const storedIds = safeParseArray(reminder.notification_ids);
                            await NotificationService.cancelNotificationsForReminder(id, storedIds);
                            await ReminderService.markAsCompleted(id);
                            await ComplianceService.logEvent(id, 'completed');
                        }
                    }
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to complete reminders batch', error);
                    await get().loadReminders();
                }
            },

            markAsPending: async (id) => {
                try {
                    const existing = get().reminders.find(r => r.id === id) || await ReminderService.getReminderById(id);
                    if (existing && existing.is_shared === 1 && existing.shared_role === 'viewer') return;

                    await ReminderService.updateReminder(id, { status: 'pending', last_modified_ms: Date.now() });
                    const reminder = await ReminderService.getReminderById(id);
                    if (reminder) {
                        const isCollaborative =
                            reminder.is_shared === 1 ||
                            Boolean(reminder.shared_owner_id) ||
                            (await CollaborationService.hasCollaborators('reminder', id));
                        if (isCollaborative) {
                            CollaborationService.notifyChange({
                                targetType: 'reminder',
                                targetId: reminder.id,
                                action: 'uncompleted',
                                itemTitle: reminder.title,
                            });
                        }
                        const notifIds = await NotificationService.scheduleReminderNotification(reminder, get().soundSettings);
                        if (notifIds.length > 0) {
                            await ReminderService.updateReminder(id, { notification_ids: JSON.stringify(notifIds) });
                        }
                    }
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to mark reminder as pending', error);
                }
            },

            updateReminder: async (id, updates, tagNames) => {
                try {
                    const reminder = get().reminders.find(r => r.id === id) || await ReminderService.getReminderById(id) || undefined;
                    if (reminder && reminder.is_shared === 1 && reminder.shared_role === 'viewer') return;

                    await ReminderService.updateReminder(id, updates);
                    if (tagNames !== undefined) {
                        await TagService.setTagsForItem('reminder', id, tagNames);
                    }

                    if (reminder) {
                        const isCollaborative =
                            reminder.is_shared === 1 ||
                            Boolean(reminder.shared_owner_id) ||
                            (await CollaborationService.hasCollaborators('reminder', id));
                        if (isCollaborative) {
                            const changed: string[] = [];
                            if (updates.title !== undefined && updates.title !== reminder.title) changed.push('título');
                            if (updates.due_date_ms !== undefined && updates.due_date_ms !== reminder.due_date_ms) changed.push('fecha/hora');
                            if (updates.control_level !== undefined && updates.control_level !== reminder.control_level) changed.push('nivel de alerta');
                            if (updates.subtasks !== undefined) changed.push('subtareas');
                            CollaborationService.notifyChange({
                                targetType: 'reminder',
                                targetId: reminder.id,
                                action: 'edited',
                                itemTitle: updates.title || reminder.title,
                                details: changed.length > 0 ? `Cambió: ${changed.join(', ')}` : undefined,
                            });
                        }
                        // Always cancel old notifications when updating critical fields
                        if (updates.due_date_ms || updates.title || updates.control_level) {
                            const storedIds = safeParseArray(reminder.notification_ids);
                            await NotificationService.cancelNotificationsForReminder(id, storedIds);

                            const updatedReminder = { ...reminder, ...updates };
                            const notifIds = await NotificationService.scheduleReminderNotification(updatedReminder, get().soundSettings);

                            if (notifIds.length > 0) {
                                await ReminderService.updateReminder(id, { notification_ids: JSON.stringify(notifIds) });
                            }
                        }
                    }
                    await get().loadReminders();
                    await get().loadTags();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to update reminder', error);
                }
            },

            toggleSubtask: async (reminderId, subtaskId) => {
                try {
                    let reminder = get().reminders.find(r => r.id === reminderId);
                    let inHistory = false;
                    if (!reminder) {
                        reminder = get().history.find(r => r.id === reminderId);
                        inHistory = true;
                    }
                    if (!reminder || !reminder.subtasks) return;
                    if (reminder.is_shared === 1 && reminder.shared_role === 'viewer') return;

                    const list = JSON.parse(reminder.subtasks);
                    if (!Array.isArray(list)) return;

                    const updated = list.map((st: any) =>
                        st.id === subtaskId ? { ...st, completed: !st.completed } : st
                    );

                    const subtasksJson = JSON.stringify(updated);
                    await ReminderService.updateReminder(reminderId, { subtasks: subtasksJson });
                    await get().loadReminders();
                    if (inHistory) {
                        await get().loadHistory();
                    }
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to toggle subtask', error);
                }
            },

            deleteReminder: async (id) => {
                try {
                    const reminder = get().reminders.find(r => r.id === id);
                    if (reminder && reminder.is_shared === 1 && reminder.shared_role === 'viewer') return;
                    const storedIds = safeParseArray(reminder?.notification_ids);

                    // Optimistic update: retirar inmediatamente de la lista para fluidez total
                    set(state => ({
                        reminders: state.reminders.filter(r => r.id !== id)
                    }));

                    await NotificationService.cancelNotificationsForReminder(id, storedIds);
                    await ReminderService.deleteReminder(id);
                    await ComplianceService.logEvent(id, 'failed');

                    if (reminder) {
                        const isCollaborative =
                            reminder.is_shared === 1 ||
                            Boolean(reminder.shared_owner_id) ||
                            (await CollaborationService.hasCollaborators('reminder', id));
                        if (isCollaborative) {
                            CollaborationService.notifyChange({
                                targetType: 'reminder',
                                targetId: reminder.id,
                                action: 'deleted',
                                itemTitle: reminder.title,
                            });
                        }
                    }
                    await get().loadReminders();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to delete reminder', error);
                    await get().loadReminders();
                }
            },

            deleteReminders: async (ids: string[]) => {
                try {
                    for (const id of ids) {
                        const reminder = get().reminders.find(r => r.id === id);
                        if (reminder && reminder.is_shared === 1 && reminder.shared_role === 'viewer') continue;
                        const storedIds = safeParseArray(reminder?.notification_ids);
                        await NotificationService.cancelNotificationsForReminder(id, storedIds);
                        await ReminderService.deleteReminder(id);
                        await ComplianceService.logEvent(id, 'failed');
                    }
                    await get().loadReminders();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to delete reminders', error);
                }
            },

            restoreReminder: async (id: string) => {
                // Optimistic removal from history
                set(state => ({
                    history: state.history.filter(r => r.id !== id)
                }));
                try {
                    await ReminderService.restoreReminder(id);
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to restore reminder', error);
                    await get().loadHistory();
                }
            },

            restoreRemindersBatch: async (ids: string[]) => {
                if (!ids || ids.length === 0) return;
                const idsSet = new Set(ids);
                set(state => ({
                    history: state.history.filter(r => !idsSet.has(r.id))
                }));
                try {
                    await ReminderService.restoreReminders(ids);
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to restore reminders batch', error);
                    await get().loadHistory();
                }
            },

            reactivateReminder: async (id: string) => {
                try {
                    LayoutAnimation.configureNext({
                        duration: 320,
                        create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                        update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
                        delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                    });
                } catch { }
                set(state => ({
                    history: state.history.filter(r => r.id !== id)
                }));
                try {
                    await ReminderService.reactivateReminder(id);
                    const reminder = await ReminderService.getReminderById(id);
                    if (reminder && reminder.due_date_ms > Date.now()) {
                        const notifIds = await NotificationService.scheduleReminderNotification(reminder, get().soundSettings);
                        if (notifIds.length > 0) {
                            await ReminderService.updateReminder(id, { notification_ids: JSON.stringify(notifIds) });
                        }
                    }
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to reactivate reminder', error);
                    await get().loadHistory();
                }
            },

            reactivateRemindersBatch: async (ids: string[]) => {
                if (!ids || ids.length === 0) return;
                const idsSet = new Set(ids);
                try {
                    LayoutAnimation.configureNext({
                        duration: 320,
                        create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                        update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
                        delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                    });
                } catch { }
                set(state => ({
                    history: state.history.filter(r => !idsSet.has(r.id))
                }));
                try {
                    await ReminderService.reactivateReminders(ids);
                    await get().loadReminders();
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to reactivate reminders batch', error);
                    await get().loadHistory();
                }
            },

            deleteForever: async (id: string) => {
                set(state => ({
                    history: state.history.filter(r => r.id !== id)
                }));
                try {
                    await ReminderService.deleteForever(id);
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        try {
                            await supabase.from('reminders').delete().eq('id', id);
                        } catch (cloudErr) {
                            console.warn('[Sync] Could not delete reminder from cloud:', cloudErr);
                        }
                    }
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to delete reminder forever', error);
                    await get().loadHistory();
                }
            },

            deleteRemindersForeverBatch: async (ids: string[]) => {
                if (!ids || ids.length === 0) return;
                const idsSet = new Set(ids);
                set(state => ({
                    history: state.history.filter(r => !idsSet.has(r.id))
                }));
                try {
                    await ReminderService.deleteRemindersForever(ids);
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        try {
                            await supabase.from('reminders').delete().in('id', ids);
                        } catch (cloudErr) {
                            console.warn('[Sync] Could not delete reminders from cloud:', cloudErr);
                        }
                    }
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to delete reminders forever batch', error);
                    await get().loadHistory();
                }
            },

            emptyRemindersTrash: async () => {
                const deletedIds = get().history.filter(r => r.deleted === 1).map(r => r.id);
                set(state => ({
                    history: state.history.filter(r => r.deleted === 0)
                }));
                try {
                    await ReminderService.emptyRemindersTrash();
                    if (deletedIds.length > 0 && get().session?.user?.id && get().cloudSyncEnabled) {
                        try {
                            await supabase.from('reminders').delete().in('id', deletedIds);
                        } catch (cloudErr) {
                            console.warn('[Sync] Could not delete trash reminders from cloud:', cloudErr);
                        }
                    }
                    await get().loadHistory();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to empty reminders trash', error);
                    await get().loadHistory();
                }
            },

            snoozeReminder: async (id: string, minutes: number, isMassSnooze: boolean = false) => {
                try {
                    let reminder = get().reminders.find(r => r.id === id);
                    if (!reminder) {
                        reminder = await ReminderService.getReminderById(id) || undefined;
                    }
                    if (!reminder) {
                        await NotificationService.cancelNotificationsForReminder(id);
                        return;
                    }
                    if (reminder.is_shared === 1 && reminder.shared_role === 'viewer') return;

                    const newTime = Date.now() + (minutes * 60 * 1000);
                    const storedIds = safeParseArray(reminder.notification_ids);

                    await NotificationService.cancelNotificationsForReminder(id, storedIds);

                    const updatedReminder = { ...reminder, due_date_ms: newTime };
                    const notifIds = await NotificationService.scheduleReminderNotification(updatedReminder, get().soundSettings);

                    await ReminderService.updateReminder(id, {
                        due_date_ms: newTime,
                        notification_ids: JSON.stringify(notifIds)
                    });

                    await ComplianceService.logEvent(id, isMassSnooze ? 'mass_snooze' : 'snoozed');
                    const isCollaborative =
                        reminder.is_shared === 1 ||
                        Boolean(reminder.shared_owner_id) ||
                        (await CollaborationService.hasCollaborators('reminder', id));
                    if (isCollaborative) {
                        CollaborationService.notifyChange({
                            targetType: 'reminder',
                            targetId: reminder.id,
                            action: 'snoozed',
                            itemTitle: reminder.title,
                            details: `Pospuso ${minutes} min`,
                        });
                    }
                    await get().loadReminders();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to snooze reminder', error);
                }
            },

            snoozeRemindersBatch: async (ids, minutes) => {
                try {
                    const newTime = Date.now() + (minutes * 60 * 1000);
                    const idsSet = new Set(ids);
                    set(state => ({
                        reminders: state.reminders.map(r => idsSet.has(r.id) ? { ...r, due_date_ms: newTime, status: 'pending', last_modified_ms: Date.now() } : r)
                    }));

                    for (const id of ids) {
                        const reminder = get().reminders.find(r => r.id === id);
                        if (reminder && !(reminder.is_shared === 1 && reminder.shared_role === 'viewer')) {
                            const storedIds = safeParseArray(reminder.notification_ids);
                            await NotificationService.cancelNotificationsForReminder(id, storedIds);
                            const updatedReminder = { ...reminder, due_date_ms: newTime, status: 'pending' as ReminderStatus };
                            const notifIds = await NotificationService.scheduleReminderNotification(updatedReminder, get().soundSettings);
                            await ReminderService.updateReminder(id, {
                                due_date_ms: newTime,
                                status: 'pending',
                                notification_ids: JSON.stringify(notifIds)
                            });
                            await ComplianceService.logEvent(id, 'mass_snooze');
                        }
                    }
                    await get().loadReminders();
                    if (get().session?.user?.id && get().cloudSyncEnabled) {
                        get().triggerSync();
                    }
                } catch (error) {
                    console.error('Failed to snooze reminders batch', error);
                    await get().loadReminders();
                }
            },

            toggleTheme: () => {
                set((state) => {
                    const next = state.theme === 'dark' ? 'light' : 'dark';
                    updateWidgetTheme(next, state.accentTheme, state.amoledEnabled).catch(() => { });
                    return { theme: next };
                });
            },

            setTheme: (theme) => {
                set({ theme });
                updateWidgetTheme(theme, get().accentTheme, get().amoledEnabled).catch(() => { });
            },

            amoledEnabled: false,
            setAmoledEnabled: (enabled: boolean) => {
                set({ amoledEnabled: enabled });
                updateWidgetTheme(get().theme || 'system', get().accentTheme, enabled).catch(() => { });
                const session = get().session;
                if (session?.user?.id) {
                    supabase.auth.updateUser({
                        data: {
                            settings: {
                                ...(session.user?.user_metadata?.settings || {}),
                                amoledEnabled: enabled,
                            },
                        },
                    }).catch((e) => console.warn('[AMOLED] Could not sync amoledEnabled to cloud:', e));
                }
            },

            onboardingCompleted: false,
            userName: null,
            userEmail: null as string | null,
            userAvatar: null,
            completeOnboarding: () => set({ onboardingCompleted: true }),
            setUserName: (name) => set({ userName: name }),
            setUserEmail: (email) => {
                const authenticatedEmail = get().session?.user?.email;
                set({
                    userEmail: email,
                    isPremium: authenticatedEmail ? get().isPremium : false,
                });
            },
            setUserAvatar: (avatar, fromRemote = false) => {
                set({ userAvatar: avatar });
                if (!fromRemote && get().session?.user?.id) {
                    supabase.auth
                        .updateUser({ data: { avatar_emoji: avatar } })
                        .catch((err) => {
                            console.warn('[useStore] Error syncing avatar_emoji:', err);
                        });
                    import('../services/realtimeService').then(({ RealtimeService }) => {
                        RealtimeService.broadcastAvatar(avatar);
                    }).catch(() => {});
                }
            },
            defaultControlLevel: 'normal',
            setDefaultControlLevel: (level: ControlLevel) => set({ defaultControlLevel: normalizeControlLevel(level) }),
            isHydrated: false,
            session: null,
            setSession: (session) => {
                const email = session?.user?.email ?? null;
                const prevUserId = get().session?.user?.id;
                const newUserId = session?.user?.id;
                const prevEmail = get().userEmail;
                const sameUser = Boolean(
                    (prevUserId && prevUserId === newUserId) ||
                    (!prevUserId && prevEmail && email && prevEmail.toLowerCase() === email.toLowerCase())
                );
                const remoteAvatar = (session?.user?.user_metadata as any)?.avatar_emoji;
                const nextAvatar =
                    remoteAvatar !== undefined && (!sameUser || !get().userAvatar)
                        ? (remoteAvatar ?? null)
                        : get().userAvatar;
                set({
                    session,
                    userEmail: email,
                    userAvatar: nextAvatar,
                    // En TOKEN_REFRESHED / USER_UPDATED o re-hidratación del mismo usuario no resetear el estado premium
                    isPremium: sameUser ? get().isPremium : false,
                });

                // Registrar push token cuando se establece o cambia el usuario autenticado
                if (newUserId && prevUserId !== newUserId) {
                    NotificationService.registerPushToken(newUserId).catch(err => {
                        console.warn('[useStore] Error registering push token on session change:', err);
                    });
                }
            },
            signOut: async () => {
                const currentUserId = get().session?.user?.id;
                if (currentUserId) {
                    await NotificationService.unregisterPushToken(currentUserId).catch(() => { });
                }
                await supabase.auth.signOut({ scope: 'local' });
                set({ session: null, userEmail: null, isPremium: false, lastSyncTime: null });
            },
            detailReminder: null,
            setDetailReminder: (reminder) => set({ detailReminder: reminder }),
            soundSettings: {
                normal: 'ping_brillante.wav',
                critical: 'alarma_fuego.mp3',
            },
            setSoundSetting: (level: 'normal' | 'critical', sound: string) => set(state => ({
                soundSettings: {
                    ...state.soundSettings,
                    [level]: sound
                }
            })),
            isPremium: false,
            setPremium: (status: boolean) => {
                set({ isPremium: status });
            },
            language: defaultLanguage,
            setLanguage: (lang: string) => set({ language: lang }),
            accentTheme: 'teal' as AccentTheme,
            setAccentTheme: (accentTheme: AccentTheme, isFromRemote?: boolean) => {
                if (!isValidAccentTheme(accentTheme)) {
                    console.warn('[Accent] Ignoring invalid accentTheme:', accentTheme);
                    return;
                }
                if (isFromRemote) {
                    if (Date.now() - lastLocalAccentChangeAt < 2500) {
                        return;
                    }
                } else {
                    lastLocalAccentChangeAt = Date.now();
                }
                set({ accentTheme });
                updateWidgetTheme(get().theme || 'system', accentTheme, get().amoledEnabled).catch(() => { });
                if (isFromRemote) return;

                // Emitir broadcast instantáneo en vivo (WebSockets) hacia la Web
                import('../services/realtimeService').then(({ RealtimeService }) => {
                    RealtimeService.broadcastTheme(accentTheme);
                }).catch((e) => console.warn('[Accent] Could not broadcast theme change:', e));

                const session = get().session;
                if (session?.user?.id) {
                    supabase.auth.updateUser({
                        data: {
                            settings: {
                                ...(session.user?.user_metadata?.settings || {}),
                                accentTheme,
                            },
                        },
                    }).catch((e) => console.warn('[Accent] Could not sync accentTheme to cloud:', e));
                }
            },
            cloudSyncEnabled: true,
            setCloudSyncEnabled: (enabled: boolean) => set({ cloudSyncEnabled: enabled }),
            isSyncing: false,
            lastSyncTime: null,
            syncError: null,
            triggerSync: async (isInitialLogin = false, isBackground = false) => {
                const state = get();
                if (!state.session?.user?.id) return;

                // Watchdog global: debe ser MAYOR que la suma de timeouts internos de syncAll
                const SYNC_TIMEOUT_MS = isInitialLogin ? 150000 : 120000;
                // Si ya está sincronizando, encolar un seguimiento si es mutación explícita y salir
                if (state.isSyncing) {
                    const elapsedSinceStart = Date.now() - currentSyncStartTime;
                    if (currentSyncStartTime > 0 && elapsedSinceStart < SYNC_TIMEOUT_MS) {
                        if (!isBackground) {
                            pendingFollowUpSync = true;
                        }
                        return;
                    }
                    console.warn(`[Sync] Previous sync exceeded ${SYNC_TIMEOUT_MS}ms watchdog or was stuck; releasing sync lock.`);
                }

                // Cooldown inteligente para aperturas automáticas y reanudación desde segundo plano:
                // Si la sincronización es en segundo plano / automática (isBackground = true) y no es login inicial,
                // omitimos si la última sincronización ocurrió hace menos de 2.5 minutos (150 segundos).
                const BACKGROUND_SYNC_COOLDOWN_MS = 150 * 1000;
                if (isBackground && !isInitialLogin && state.lastSyncTime) {
                    const elapsed = Date.now() - state.lastSyncTime;
                    if (elapsed < BACKGROUND_SYNC_COOLDOWN_MS) {
                        return;
                    }
                }

                currentSyncStartTime = Date.now();
                pendingFollowUpSync = false;
                set({ isSyncing: true, syncError: null });

                try {
                    // Promise.race con timeout adaptativo y limpieza garantizada de timers
                    let timeoutTimer: any;
                    const syncPromise = SyncService.syncAll(state.session.user.id, isInitialLogin);
                    const timeoutPromise = new Promise<{ success: boolean; errors: string[] }>((_, reject) => {
                        timeoutTimer = setTimeout(() => reject(new Error(`La sincronización tardó demasiado (timeout ${SYNC_TIMEOUT_MS / 1000}s)`)), SYNC_TIMEOUT_MS);
                    });

                    const result = await Promise.race([
                        syncPromise.finally(() => {
                            if (timeoutTimer) clearTimeout(timeoutTimer);
                        }),
                        timeoutPromise
                    ]);

                    if (result.success) {
                        set({ lastSyncTime: Date.now(), syncError: null });
                    } else {
                        console.warn('[Sync] Completed with errors:', result.errors);
                        set({ lastSyncTime: Date.now(), syncError: result.errors.join(', ') });
                    }
                } catch (e: any) {
                    console.error('[Sync] Sync failed or timed out:', e);
                    set({ syncError: e?.message || 'Error de sincronización' });
                } finally {
                    // GARANTÍA ABSOLUTA: Liberar el estado de sincronización de la UI inmediatamente
                    currentSyncStartTime = 0;
                    set({ isSyncing: false });

                    // Recargar datos locales de forma resiliente tanto si tuvo éxito como si hubo error parcial/timeout,
                    // garantizando que la UI muestre cualquier dato descargado en SQLite.
                    Promise.allSettled([
                        get().loadReminders().catch(() => { }),
                        get().loadTags().catch(() => { }),
                        get().loadHistory().catch(() => { }),
                        ...externalStoreReloaders.map(fn => fn().catch(() => { })),
                    ]).catch(() => { });

                    if (pendingFollowUpSync) {
                        pendingFollowUpSync = false;
                        setTimeout(() => {
                            get().triggerSync(false, false).catch(() => { });
                        }, 600);
                    }
                }
            },
            homeViewMode: 'list',
            setHomeViewMode: (mode: 'list' | 'calendar') => set({ homeViewMode: mode }),
            tabTransitionDirection: 'none',
            setTabTransitionDirection: (direction: 'forward' | 'backward' | 'none') => set({ tabTransitionDirection: direction }),
            mainActiveTab: 'reminders',
            setMainActiveTab: (tab: 'reminders' | 'notes') => set({ mainActiveTab: tab }),
            widgetTextScale: 1.0,
            setWidgetTextScale: (scale: number) => {
                set({ widgetTextScale: scale });
                WidgetService.setTextScale(scale).catch(() => { });
            },
            widgetHighContrast: false,
            setWidgetHighContrast: (enabled: boolean) => {
                set({ widgetHighContrast: enabled });
                WidgetService.setHighContrast(enabled).catch(() => { });
            },
            widgetGlassmorphic: false,
            setWidgetGlassmorphic: (enabled: boolean) => {
                set({ widgetGlassmorphic: enabled });
                WidgetService.setGlassmorphic(enabled).catch(() => { });
            },
            widgetFrostedGlass: false,
            setWidgetFrostedGlass: (enabled: boolean) => {
                set({ widgetFrostedGlass: enabled });
                WidgetService.setFrostedGlass(enabled).catch(() => { });
            },
            vibrationEnabled: true,
            setVibrationEnabled: (enabled: boolean) => {
                set({ vibrationEnabled: enabled });
            },
            notePageFormat: 'infinite',
            setNotePageFormat: (notePageFormat) => {
                set({ notePageFormat });
            },
            notePaperMode: 'auto',
            setNotePaperMode: (notePaperMode) => {
                set({ notePaperMode });
                const session = get().session;
                if (session?.user?.id) {
                    supabase.auth.updateUser({
                        data: {
                            settings: {
                                ...(session.user?.user_metadata?.settings || {}),
                                notePaperMode,
                            },
                        },
                    }).catch(() => {});
                }
            },
        }),
        {
            name: 'app-storage',
            version: 2,
            migrate: (persistedState: any, version: number) => {
                const normalizedLevel = normalizeControlLevel(persistedState?.defaultControlLevel);
                if (version < 2 || !persistedState) {
                    return {
                        ...persistedState,
                        defaultControlLevel: normalizedLevel,
                        amoledEnabled: false,
                    };
                }
                return {
                    ...persistedState,
                    defaultControlLevel: normalizedLevel,
                };
            },
            storage: createJSONStorage(() => AsyncStorage),
            // Solo persistimos el tema y el onboarding para evitar conflictos de sincronización con SQLite
            partialize: (state) => ({
                theme: state.theme,
                amoledEnabled: state.amoledEnabled ?? false,
                onboardingCompleted: state.onboardingCompleted,
                userName: state.userName,
                userEmail: state.userEmail,
                defaultControlLevel: state.defaultControlLevel,
                soundSettings: state.soundSettings,
                isPremium: state.isPremium,
                language: state.language,
                accentTheme: state.accentTheme,
                cloudSyncEnabled: state.cloudSyncEnabled,
                lastSyncTime: state.lastSyncTime,
                homeViewMode: state.homeViewMode,
                widgetTextScale: state.widgetTextScale,
                widgetHighContrast: state.widgetHighContrast,
                widgetGlassmorphic: state.widgetGlassmorphic ?? false,
                widgetFrostedGlass: state.widgetFrostedGlass ?? false,
                vibrationEnabled: state.vibrationEnabled ?? true,
                notePageFormat: state.notePageFormat ?? 'infinite',
                notePaperMode: state.notePaperMode ?? 'auto',
            }),
            onRehydrateStorage: () => (state) => {
                currentSyncStartTime = 0;
                const sessionEmail = state?.session?.user?.email;
                const effectiveEmail = sessionEmail || state?.userEmail || null;
                useStore.setState({
                    isHydrated: true,
                    isSyncing: false,
                    defaultControlLevel: normalizeControlLevel(state?.defaultControlLevel),
                    userEmail: effectiveEmail,
                    isPremium: Boolean(state?.isPremium),
                });
            },
        }
    )
);

registerWidgetStoreCallbacks({
    getReminders: () => useStore.getState().reminders,
    markAsCompleted: (id) => useStore.getState().markAsCompleted(id),
    snoozeReminder: (id, minutes) => useStore.getState().snoozeReminder(id, minutes),
});

registerSyncStoreHandlers({
    getMainStoreState: () => useStore.getState(),
    setMainStoreState: (partial) => useStore.setState(partial),
    loadReminders: () => useStore.getState().loadReminders(),
    loadTags: () => useStore.getState().loadTags(),
});

registerTagsChangedListener(() => {
    useStore.getState().loadTags().catch(() => { });
});

