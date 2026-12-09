import { supabase } from '../lib/supabase';
import { RealtimeChannel } from '@supabase/supabase-js';
import { getDB } from '../db';
import { SyncService } from './syncService';
import { NotificationService } from './notificationService';
import { useStore } from '../store/useStore';
import { useNotesStore } from '../store/useNotesStore';
import { useFoldersStore } from '../store/useFoldersStore';
import { useEventsStore } from '../store/useEventsStore';
import { usePomodoroStore, type PomodoroSyncPayload } from '../store/usePomodoroStore';
import Constants from 'expo-constants';
import { normalizeControlLevel } from '../types/db';
import { isValidAccentTheme } from '../theme/accentColors';
import { useSubscriptionStore } from '../store/useSubscriptionStore';
import { WidgetService } from './widgetService';
import { updateTodayWidget } from '../widgets/widgetUpdater';

class RealtimeServiceManager {
    private channel: RealtimeChannel | null = null;
    private currentUserId: string | null = null;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private retryCount = 0;

    /**
     * Inicia la escucha en tiempo real de cambios en Supabase Realtime
     * para reminders, notes, folders y events.
     */
    startListening(userId: string) {
        if (!userId) return;

        // Evitar suscripciones duplicadas
        if (this.channel && this.currentUserId === userId) {
            return;
        }

        this.stopListening();
        this.currentUserId = userId;

        console.log(`[RealtimeService] 🚀 Iniciando suscripción Realtime para usuario: ${userId}`);

        this.channel = supabase
            .channel(`collab_sync_${userId}`, { config: { private: true } })
            // ─── 1. REMINDERS ──────────────────────────────────────────
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'reminders' },
                async (payload) => {
                    console.log(`[RealtimeService] 🔔 Cambio en reminders: ${payload.eventType}`);
                    try {
                        const db = await getDB();
                        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                            const remote = payload.new;
                            const previousLocal = await db.getFirstAsync<any>(
                                'SELECT due_date_ms, snooze_until_ms, status, notification_ids, shared_role, shared_owner_name FROM reminders WHERE id = ?',
                                [remote.id]
                            );

                            let sharedMeta: { sharedRole?: 'viewer' | 'editor' | null; sharedOwnerName?: string | null } | undefined;
                            if (remote.user_id && remote.user_id !== this.currentUserId && !previousLocal?.shared_role) {
                                try {
                                    const [{ data: collab }, { data: prof }, { data: act }] = await Promise.all([
                                        supabase
                                            .from('collaborations')
                                            .select('role')
                                            .eq('target_type', 'reminder')
                                            .eq('target_id', remote.id)
                                            .eq('member_id', this.currentUserId!)
                                            .maybeSingle(),
                                        supabase.from('profiles').select('email').eq('id', remote.user_id).maybeSingle(),
                                        supabase
                                            .from('collaboration_activity')
                                            .select('actor_name')
                                            .eq('actor_id', remote.user_id)
                                            .not('actor_name', 'is', null)
                                            .order('created_at', { ascending: false })
                                            .limit(1)
                                            .maybeSingle(),
                                    ]);
                                    let ownerName = act?.actor_name?.trim();
                                    if (ownerName && ownerName.includes('@')) {
                                        const prefix = ownerName.split('@')[0];
                                        ownerName = prefix ? prefix.charAt(0).toUpperCase() + prefix.slice(1) : undefined;
                                    }
                                    if (!ownerName && prof?.email && prof.email.includes('@')) {
                                        const prefix = prof.email.split('@')[0];
                                        ownerName = prefix ? prefix.charAt(0).toUpperCase() + prefix.slice(1) : undefined;
                                    }
                                    sharedMeta = {
                                        sharedRole: collab?.role === 'editor' ? 'editor' : 'viewer',
                                        sharedOwnerName: ownerName || null,
                                    };
                                } catch {}
                            }

                            // Actualizar SQLite local
                            await SyncService.upsertLocalReminder(db, remote, this.currentUserId!, sharedMeta);

                            const isCompletedOrDeleted = remote.status === 'completed' || remote.deleted === 1;
                            const isSnoozeChanged =
                                previousLocal &&
                                remote.snooze_until_ms !== previousLocal.snooze_until_ms;
                            const isRescheduled =
                                previousLocal &&
                                Number(remote.due_date_ms) > Number(previousLocal.due_date_ms || 0);

                            // Cancelar alarma local si se completó, eliminó, pospuso o reprogramó (recurrente)
                            if (isCompletedOrDeleted || isSnoozeChanged || isRescheduled) {
                                try {
                                    const oldIds = previousLocal?.notification_ids
                                        ? JSON.parse(previousLocal.notification_ids)
                                        : remote.notification_ids
                                          ? JSON.parse(remote.notification_ids)
                                          : undefined;
                                    await NotificationService.cancelNotificationsForReminder(remote.id, oldIds);
                                } catch {}
                            }

                            // Reprogramar notificaciones locales si está pendiente y su fecha futura cambió, volvió a pendiente o es nuevo
                            const shouldSchedule =
                                remote.status === 'pending' &&
                                remote.deleted !== 1 &&
                                Number(remote.due_date_ms) > Date.now() &&
                                (payload.eventType === 'INSERT' ||
                                    !previousLocal ||
                                    previousLocal.status !== 'pending' ||
                                    Number(remote.due_date_ms) !== Number(previousLocal.due_date_ms || 0));

                            if (shouldSchedule) {
                                try {
                                    const enrichedLocal = await db.getFirstAsync<any>('SELECT * FROM reminders WHERE id = ?', [remote.id]);
                                    if (enrichedLocal) {
                                        const soundSettings = useStore.getState().soundSettings;
                                        const newNotifIds = await NotificationService.scheduleReminderNotification(enrichedLocal, soundSettings);
                                        await db.runAsync(
                                            'UPDATE reminders SET notification_ids = ? WHERE id = ?',
                                            [JSON.stringify(newNotifIds), remote.id]
                                        );
                                    }
                                } catch {}
                            }

                            // Refrescar store de Zustand en memoria (UI instantánea)
                            await useStore.getState().loadReminders();
                        } else if (payload.eventType === 'DELETE') {
                            const oldRecord = payload.old;
                            if (oldRecord?.id) {
                                await db.runAsync('UPDATE reminders SET deleted = 1 WHERE id = ?', [oldRecord.id]);
                                await useStore.getState().loadReminders();
                            }
                        }
                    } catch (err) {
                        console.warn('[RealtimeService] Error procesando cambio de reminder:', err);
                    }
                }
            )
            // ─── 2. NOTES ──────────────────────────────────────────────
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'notes' },
                async (payload) => {
                    console.log(`[RealtimeService] 🔔 Cambio en notes: ${payload.eventType}`);
                    try {
                        const db = await getDB();
                        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                            await SyncService.upsertLocalNote(db, payload.new, this.currentUserId!);
                            await useNotesStore.getState().loadNotes();
                            WidgetService.syncNotes().catch(() => { });
                        } else if (payload.eventType === 'DELETE') {
                            const oldRecord = payload.old;
                            if (oldRecord?.id) {
                                await db.runAsync('UPDATE notes SET deleted = 1 WHERE id = ?', [oldRecord.id]);
                                await useNotesStore.getState().loadNotes();
                                WidgetService.syncNotes().catch(() => { });
                            }
                        }
                    } catch (err) {
                        console.warn('[RealtimeService] Error procesando cambio de note:', err);
                    }
                }
            )
            // ─── 3. FOLDERS ────────────────────────────────────────────
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'folders' },
                async (payload) => {
                    console.log(`[RealtimeService] 🔔 Cambio en folders: ${payload.eventType}`);
                    try {
                        const db = await getDB();
                        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                            await SyncService.upsertLocalFolder(db, payload.new, this.currentUserId!);
                            await useFoldersStore.getState().loadFolders();
                        } else if (payload.eventType === 'DELETE') {
                            const oldRecord = payload.old;
                            if (oldRecord?.id) {
                                await db.runAsync('UPDATE folders SET deleted = 1 WHERE id = ?', [oldRecord.id]);
                                await useFoldersStore.getState().loadFolders();
                            }
                        }
                    } catch (err) {
                        console.warn('[RealtimeService] Error procesando cambio de folder:', err);
                    }
                }
            )
            // ─── 4. EVENTS ─────────────────────────────────────────────
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'events' },
                async (payload) => {
                    console.log(`[RealtimeService] 🔔 Cambio en events: ${payload.eventType}`);
                    try {
                        const db = await getDB();
                        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
                            const remote = payload.new;
                            const previousLocal = await db.getFirstAsync<any>(
                                'SELECT start_time_ms, notification_ids, deleted FROM events WHERE id = ?',
                                [remote.id]
                            );
                            await SyncService.upsertLocalEvent(db, remote, this.currentUserId!);

                            if (previousLocal?.notification_ids) {
                                try {
                                    const oldIds = JSON.parse(previousLocal.notification_ids);
                                    await NotificationService.cancelNotificationsForEvent(remote.id, oldIds);
                                } catch { }
                            } else {
                                await NotificationService.cancelNotificationsForEvent(remote.id).catch(() => { });
                            }

                            if (remote.deleted !== 1 && Number(remote.start_time_ms) > Date.now()) {
                                try {
                                    const localEvent = await db.getFirstAsync<any>('SELECT * FROM events WHERE id = ?', [remote.id]);
                                    if (localEvent) {
                                        const newNotifIds = await NotificationService.scheduleEventNotification(localEvent);
                                        if (newNotifIds.length > 0) {
                                            await db.runAsync(
                                                'UPDATE events SET notification_ids = ? WHERE id = ?',
                                                [JSON.stringify(newNotifIds), remote.id]
                                            );
                                        }
                                    }
                                } catch { }
                            }

                            await useEventsStore.getState().loadAllEvents();
                            updateTodayWidget().catch(() => { });
                        } else if (payload.eventType === 'DELETE') {
                            const oldRecord = payload.old;
                            if (oldRecord?.id) {
                                await NotificationService.cancelNotificationsForEvent(oldRecord.id).catch(() => { });
                                await db.runAsync('UPDATE events SET deleted = 1 WHERE id = ?', [oldRecord.id]);
                                await useEventsStore.getState().loadAllEvents();
                                updateTodayWidget().catch(() => { });
                            }
                        }
                    } catch (err) {
                        console.warn('[RealtimeService] Error procesando cambio de event:', err);
                    }
                }
            )
            // ─── 5. AJUSTES EN VIVO (THEME_CHANGED / SETTINGS_CHANGED) ───
            .on(
                'broadcast',
                { event: 'THEME_CHANGED' },
                ({ payload }) => {
                    if (isValidAccentTheme(payload?.accentTheme)) {
                        if (payload.accentTheme !== useStore.getState().accentTheme) {
                            console.log(`[RealtimeService] 🎨 Tema de acento recibido por Realtime: ${payload.accentTheme}`);
                            useStore.getState().setAccentTheme(payload.accentTheme, true);
                        }
                    } else if (payload?.accentTheme !== undefined) {
                        console.warn(`[RealtimeService] Tema de acento inválido recibido: ${payload.accentTheme}`);
                    }
                }
            )
            .on(
                'broadcast',
                { event: 'SETTINGS_CHANGED' },
                ({ payload }) => {
                    if (payload?.settings) {
                        console.log('[RealtimeService] ⚙️ Ajustes recibidos desde la Web por Realtime');
                        const s = payload.settings;
                        if (isValidAccentTheme(s.accentTheme) && s.accentTheme !== useStore.getState().accentTheme) {
                            useStore.getState().setAccentTheme(s.accentTheme, true);
                        }
                        if (s.theme) useStore.getState().setTheme(s.theme);
                        if (s.defaultControlLevel) useStore.getState().setDefaultControlLevel(normalizeControlLevel(s.defaultControlLevel));
                        if (s.userName) useStore.getState().setUserName(s.userName);
                        if ('userAvatar' in s && s.userAvatar !== useStore.getState().userAvatar) {
                            useStore.getState().setUserAvatar(s.userAvatar ?? null, true);
                        }
                        if (s.notePageFormat) useStore.getState().setNotePageFormat(s.notePageFormat);
                    }
                }
            )
            // ─── 6. MODO ENFOQUE (POMODORO) BIDIRECCIONAL ──────────────
            .on(
                'broadcast',
                { event: 'POMODORO_SYNC' },
                async ({ payload }) => {
                    if (!useSubscriptionStore.getState().limits.pomodoro_sync_enabled) return;
                    if (payload) {
                        await usePomodoroStore.getState().applyRemoteState(payload as Partial<PomodoroSyncPayload>);
                    }
                }
            )
            // ─── 7. CIERRE DE SESIÓN REMOTO (REVOCACIÓN DE DISPOSITIVO) ───
            .on(
                'broadcast',
                { event: 'FORCE_SIGNOUT_DEVICE' },
                async ({ payload }) => {
                    const currentDeviceId = Constants.installationId;
                    const targetToken = payload?.targetToken;
                    const targetDeviceId = payload?.targetDeviceId;

                    // Si la orden apunta a este hardware o a todos
                    const isTarget =
                        !targetDeviceId ||
                        targetDeviceId === '*' ||
                        (currentDeviceId && targetDeviceId === currentDeviceId) ||
                        (payload?.pushTokenId && payload?.pushTokenId === targetToken);

                    if (isTarget) {
                        console.log('[RealtimeService] 🔒 Orden de cierre de sesión remoto recibida. Cerrando sesión...');
                        try {
                            await useStore.getState().signOut();
                        } catch (err) {
                            console.warn('[RealtimeService] Error durante cierre forzado:', err);
                        }
                    }
                }
            )
            .subscribe((status) => {
                console.log(`[RealtimeService] Estado del canal colaborativo: ${status}`);
                if (status === 'SUBSCRIBED') {
                    this.retryCount = 0;
                } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && this.currentUserId && this.retryCount < 3) {
                    const targetUser = this.currentUserId;
                    this.retryCount++;
                    const delay = Math.min(5000 * this.retryCount, 15000);
                    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
                    this.reconnectTimer = setTimeout(() => {
                        if (this.currentUserId === targetUser) {
                            this.stopListening();
                            this.startListening(targetUser);
                        }
                    }, delay);
                }
            });
    }

    /**
     * Emite el estado del Modo Enfoque (Pomodoro) a la Web y demás dispositivos conectados.
     */
    broadcastPomodoro(payload: PomodoroSyncPayload) {
        if (!useSubscriptionStore.getState().limits.pomodoro_sync_enabled) return;
        if (!this.channel) return;
        this.channel.send({
            type: 'broadcast',
            event: 'POMODORO_SYNC',
            payload,
        }).catch((err) => {
            console.warn('[RealtimeService] Error enviando broadcast de Pomodoro:', err);
        });
    }

    /**
     * Emite un cambio de avatar personalizado inmediatamente por el WebSocket abierto.
     */
    broadcastAvatar(userAvatar: string | null) {
        if (!this.channel) {
            console.warn('[RealtimeService] Canal Realtime no activo; no se pudo emitir SETTINGS_CHANGED (avatar)');
            return;
        }
        this.channel.send({
            type: 'broadcast',
            event: 'SETTINGS_CHANGED',
            payload: { settings: { userAvatar } },
        }).catch((err) => {
            console.warn('[RealtimeService] Error enviando broadcast de avatar:', err);
        });
    }

    /**
     * Emite un cambio de color de acento inmediatamente por el WebSocket abierto.
     */
    broadcastTheme(accentTheme: string) {
        if (!isValidAccentTheme(accentTheme)) {
            console.warn('[RealtimeService] Intento de broadcast con accentTheme inválido:', accentTheme);
            return;
        }
        if (!this.channel) {
            console.warn('[RealtimeService] Canal Realtime no activo; no se pudo emitir THEME_CHANGED');
            return;
        }
        this.channel.send({
            type: 'broadcast',
            event: 'THEME_CHANGED',
            payload: { accentTheme },
        }).catch((err) => {
            console.warn('[RealtimeService] Error enviando broadcast de tema:', err);
        });
    }

    /**
     * Detiene la escucha activa y libera el WebSocket.
     */
    stopListening() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.channel) {
            console.log('[RealtimeService] Deteniendo suscripción Realtime...');
            supabase.removeChannel(this.channel).catch(() => {});
            this.channel = null;
            this.currentUserId = null;
        }
    }
}

export const RealtimeService = new RealtimeServiceManager();
