import { create } from 'zustand';
import { CalendarEvent } from '../types/db';
import { EventService, CreateEventInput } from '../services/eventService';
import { NotificationService } from '../services/notificationService';
import { CollaborationService } from '../services/collaborationService';
import { useStore, registerExternalStoreReloader } from './useStore';
import { updateTodayWidget } from '../widgets/widgetUpdater';
import { registerWidgetStoreCallbacks } from '../services/widgetService';
import { registerSyncStoreHandlers } from '../services/syncService';
import { trackUsage } from '../services/telemetryService';

interface EventsState {
    events: CalendarEvent[];
    eventsForSelectedDate: CalendarEvent[];
    selectedDate: Date;
    isEventsDirty: boolean;
    markEventsDirty: (dirty: boolean) => void;
    isLoading: boolean;
    loadAllEvents: () => Promise<void>;
    loadEventsForDate: (date: Date) => Promise<void>;
    setSelectedDate: (date: Date) => void;
    createEvent: (input: CreateEventInput) => Promise<CalendarEvent | null>;
    updateEvent: (id: string, updates: Partial<CalendarEvent>, tagNames?: string[]) => Promise<void>;
    deleteEvent: (id: string) => Promise<void>;
    deleteEventOccurrence: (id: string, occurrenceDate: Date, mode: 'this' | 'following' | 'all') => Promise<void>;
    linkNoteToEvent: (eventId: string, noteId: string) => Promise<void>;
    unlinkNoteFromEvent: (eventId: string, noteId?: string) => Promise<void>;
    linkFolderToEvent: (eventId: string, folderId: string) => Promise<void>;
    unlinkFolderFromEvent: (eventId: string) => Promise<void>;
}

let loadAllEventsInFlight: Promise<void> | null = null;

export const useEventsStore = create<EventsState>((set, get) => ({
    events: [],
    eventsForSelectedDate: [],
    selectedDate: new Date(),
    isEventsDirty: true,
    markEventsDirty: (dirty: boolean) => set({ isEventsDirty: dirty }),
    isLoading: false,

    setSelectedDate: (date: Date) => {
        set({ selectedDate: date });
        get().loadEventsForDate(date);
    },

    loadAllEvents: async () => {
        if (loadAllEventsInFlight) {
            return loadAllEventsInFlight;
        }
        if (get().events.length === 0) {
            set({ isLoading: true });
        }
        loadAllEventsInFlight = (async () => {
            try {
                const events = await EventService.getAllEvents(false);
                set({ events, isEventsDirty: false, isLoading: false });
                updateTodayWidget(undefined, events).catch(() => {});
            } catch (error) {
                console.error('[useEventsStore] Failed to load all events:', error);
                set({ isLoading: false });
            } finally {
                loadAllEventsInFlight = null;
            }
        })();
        return loadAllEventsInFlight;
    },

    loadEventsForDate: async (date: Date) => {
        try {
            const eventsForSelectedDate = await EventService.getEventsForDate(date);
            set({ eventsForSelectedDate });
        } catch (error) {
            console.error('[useEventsStore] Failed to load events for date:', error);
        }
    },

    createEvent: async (input: CreateEventInput) => {
        try {
            const userId = useStore.getState().session?.user?.id || undefined;
            const newEvent = await EventService.createEvent({
                ...input,
                userId: input.userId || userId,
            });

            // Programar notificación (no debe abortar la creación si falla en runtime/permisos)
            try {
                const notifIds = await NotificationService.scheduleEventNotification(newEvent, useStore.getState().soundSettings);
                if (notifIds.length > 0) {
                    await EventService.updateEvent(newEvent.id, {
                        notification_ids: JSON.stringify(notifIds),
                    });
                    newEvent.notification_ids = JSON.stringify(notifIds);
                }
            } catch (notifErr) {
                console.warn('[useEventsStore] Failed to schedule event notification (event was still created):', notifErr);
            }

            // Recargar eventos
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);
            trackUsage('events', 'create');

            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }

            return newEvent;
        } catch (error) {
            console.error('[useEventsStore] Failed to create event:', error);
            return null;
        }
    },

    updateEvent: async (id: string, updates: Partial<CalendarEvent>, tagNames?: string[]) => {
        try {
            const currentEvent = get().events.find(e => e.id === id);
            if (currentEvent?.notification_ids) {
                await NotificationService.cancelEventNotifications(currentEvent.notification_ids);
            }

            if (currentEvent && (currentEvent.is_shared === 1 || currentEvent.shared_owner_id)) {
                CollaborationService.notifyChange({
                    targetType: 'event',
                    targetId: currentEvent.id,
                    action: 'edited',
                    itemTitle: updates.title || currentEvent.title || 'Evento',
                }).catch(() => {});
            }

            await EventService.updateEvent(id, updates, tagNames);
            const updated = await EventService.getEventById(id);

            if (updated) {
                try {
                    const notifIds = await NotificationService.scheduleEventNotification(updated, useStore.getState().soundSettings);
                    if (notifIds.length > 0) {
                        await EventService.updateEvent(id, {
                            notification_ids: JSON.stringify(notifIds),
                        });
                    }
                } catch (notifErr) {
                    console.warn('[useEventsStore] Failed to reschedule event notification:', notifErr);
                }
            }

            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);

            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to update event:', error);
        }
    },

    deleteEvent: async (id: string) => {
        try {
            const event = get().events.find(e => e.id === id);
            if (event?.notification_ids) {
                await NotificationService.cancelEventNotifications(event.notification_ids);
            }

            if (event && (event.is_shared === 1 || event.shared_owner_id)) {
                CollaborationService.notifyChange({
                    targetType: 'event',
                    targetId: event.id,
                    action: 'deleted',
                    itemTitle: event.title || 'Evento',
                }).catch(() => {});
            }

            await EventService.deleteEvent(id);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);

            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to delete event:', error);
        }
    },

    deleteEventOccurrence: async (id: string, occurrenceDate: Date, mode: 'this' | 'following' | 'all') => {
        try {
            await EventService.deleteEventOccurrence(id, occurrenceDate, mode);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);

            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to delete event occurrence:', error);
        }
    },

    linkNoteToEvent: async (eventId: string, noteId: string) => {
        try {
            await EventService.linkNoteToEvent(eventId, noteId);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);
            const { useNotesStore } = await import('./useNotesStore');
            await useNotesStore.getState().loadNotes();
            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to link note to event:', error);
        }
    },

    unlinkNoteFromEvent: async (eventId: string, noteId?: string) => {
        try {
            await EventService.unlinkNoteFromEvent(eventId, noteId);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);
            const { useNotesStore } = await import('./useNotesStore');
            await useNotesStore.getState().loadNotes();
            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to unlink note from event:', error);
        }
    },

    linkFolderToEvent: async (eventId: string, folderId: string) => {
        try {
            await EventService.linkFolderToEvent(eventId, folderId);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);
            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to link folder to event:', error);
        }
    },

    unlinkFolderFromEvent: async (eventId: string) => {
        try {
            await EventService.unlinkFolderFromEvent(eventId);
            await get().loadAllEvents();
            await get().loadEventsForDate(get().selectedDate);
            if (useStore.getState().session?.user?.id && useStore.getState().cloudSyncEnabled) {
                useStore.getState().triggerSync();
            }
        } catch (error) {
            console.error('[useEventsStore] Failed to unlink folder from event:', error);
        }
    }
}));

registerWidgetStoreCallbacks({
    getEvents: () => useEventsStore.getState().events,
});

registerSyncStoreHandlers({
    loadAllEvents: () => useEventsStore.getState().loadAllEvents(),
});

registerExternalStoreReloader(() => useEventsStore.getState().loadAllEvents());

