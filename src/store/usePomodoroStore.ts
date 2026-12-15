import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NotificationService } from '../services/notificationService';
import { RealtimeService } from '../services/realtimeService';
import { trackUsage } from '../services/telemetryService';
import { useSubscriptionStore } from './useSubscriptionStore';

export type PomodoroMode = 'work' | 'shortBreak' | 'longBreak';

export const POMODORO_DURATIONS: Record<PomodoroMode, number> = {
    work: 25 * 60,
    shortBreak: 5 * 60,
    longBreak: 15 * 60,
};

export interface PomodoroSyncPayload {
    mode: PomodoroMode;
    isRunning: boolean;
    endTimeMs: number | null;
    remainingSeconds: number;
    completedSessions: number;
    updatedAt: number;
    senderId?: string;
}

interface PomodoroStoreState {
    mode: PomodoroMode;
    isRunning: boolean;
    endTimeMs: number | null;
    remainingSeconds: number;
    completedSessions: number;
    updatedAt: number;
    clientId: string;
    hydrated: boolean;
    hydrate: () => Promise<void>;
    toggleRunning: () => Promise<void>;
    switchMode: (newMode: PomodoroMode) => Promise<void>;
    reset: () => Promise<void>;
    completeCurrentBlock: () => Promise<void>;
    applyRemoteState: (payload: Partial<PomodoroSyncPayload>) => Promise<void>;
}

const STORAGE_KEY = 'veyra_pomodoro_state_v1';

function generateClientId(): string {
    return `mobile_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function persistState(state: PomodoroSyncPayload): Promise<void> {
    try {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // ignore storage errors
    }
}

export const usePomodoroStore = create<PomodoroStoreState>((set, get) => ({
    mode: 'work',
    isRunning: false,
    endTimeMs: null,
    remainingSeconds: POMODORO_DURATIONS.work,
    completedSessions: 0,
    updatedAt: 0,
    clientId: generateClientId(),
    hydrated: false,

    hydrate: async () => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEY);
            if (!raw) {
                set({ hydrated: true });
                return;
            }
            const parsed = JSON.parse(raw) as Partial<PomodoroSyncPayload>;
            const mode: PomodoroMode =
                parsed.mode === 'shortBreak' || parsed.mode === 'longBreak' ? parsed.mode : 'work';
            const completedSessions =
                typeof parsed.completedSessions === 'number' ? parsed.completedSessions : 0;
            const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;

            if (parsed.isRunning && typeof parsed.endTimeMs === 'number') {
                const remaining = Math.max(0, Math.ceil((parsed.endTimeMs - Date.now()) / 1000));
                if (remaining > 0) {
                    set({
                        mode,
                        isRunning: true,
                        endTimeMs: parsed.endTimeMs,
                        remainingSeconds: remaining,
                        completedSessions,
                        updatedAt,
                        hydrated: true,
                    });
                    await NotificationService.schedulePomodoroNotification(mode, parsed.endTimeMs);
                    return;
                }
                // Si el bloque ya terminó mientras la app estaba cerrada, avanzar al siguiente bloque en pausa
                const nextCount = mode === 'work' ? completedSessions + 1 : completedSessions;
                const nextMode: PomodoroMode =
                    mode === 'work' ? (nextCount % 4 === 0 ? 'longBreak' : 'shortBreak') : 'work';
                const nextState: PomodoroSyncPayload = {
                    mode: nextMode,
                    isRunning: false,
                    endTimeMs: null,
                    remainingSeconds: POMODORO_DURATIONS[nextMode],
                    completedSessions: nextCount,
                    updatedAt: Date.now(),
                };
                set({ ...nextState, hydrated: true });
                await persistState(nextState);
                await NotificationService.cancelPomodoroNotification();
                return;
            }

            const remainingSeconds =
                typeof parsed.remainingSeconds === 'number' && parsed.remainingSeconds >= 0
                    ? parsed.remainingSeconds
                    : POMODORO_DURATIONS[mode];

            set({
                mode,
                isRunning: false,
                endTimeMs: null,
                remainingSeconds,
                completedSessions,
                updatedAt,
                hydrated: true,
            });
        } catch {
            set({ hydrated: true });
        }
    },

    toggleRunning: async () => {
        const state = get();
        const now = Date.now();
        let nextState: PomodoroSyncPayload;

        if (state.isRunning && state.endTimeMs) {
            const remaining = Math.max(0, Math.ceil((state.endTimeMs - now) / 1000));
            nextState = {
                mode: state.mode,
                isRunning: false,
                endTimeMs: null,
                remainingSeconds: remaining,
                completedSessions: state.completedSessions,
                updatedAt: now,
            };
            set(nextState);
            await persistState(nextState);
            await NotificationService.cancelPomodoroNotification();
        } else {
            const baseSeconds =
                state.remainingSeconds > 0 ? state.remainingSeconds : POMODORO_DURATIONS[state.mode];
            const endTimeMs = now + baseSeconds * 1000;
            nextState = {
                mode: state.mode,
                isRunning: true,
                endTimeMs,
                remainingSeconds: baseSeconds,
                completedSessions: state.completedSessions,
                updatedAt: now,
            };
            set(nextState);
            await persistState(nextState);
            await NotificationService.schedulePomodoroNotification(state.mode, endTimeMs);
        }

        RealtimeService.broadcastPomodoro({
            ...nextState,
            senderId: state.clientId,
        });
    },

    switchMode: async (newMode: PomodoroMode) => {
        const state = get();
        const nextState: PomodoroSyncPayload = {
            mode: newMode,
            isRunning: false,
            endTimeMs: null,
            remainingSeconds: POMODORO_DURATIONS[newMode],
            completedSessions: state.completedSessions,
            updatedAt: Date.now(),
        };
        set(nextState);
        await persistState(nextState);
        if (state.mode === 'work') {
            trackUsage('pomodoro', 'complete');
        }
        await NotificationService.cancelPomodoroNotification();
        RealtimeService.broadcastPomodoro({
            ...nextState,
            senderId: state.clientId,
        });
    },

    reset: async () => {
        const state = get();
        const nextState: PomodoroSyncPayload = {
            mode: state.mode,
            isRunning: false,
            endTimeMs: null,
            remainingSeconds: POMODORO_DURATIONS[state.mode],
            completedSessions: state.completedSessions,
            updatedAt: Date.now(),
        };
        set(nextState);
        await persistState(nextState);
        if (state.mode === 'work') {
            trackUsage('pomodoro', 'complete');
        }
        await NotificationService.cancelPomodoroNotification();
        RealtimeService.broadcastPomodoro({
            ...nextState,
            senderId: state.clientId,
        });
    },

    completeCurrentBlock: async () => {
        const state = get();
        if (!state.isRunning) return;
        const now = Date.now();
        const nextCount = state.mode === 'work' ? state.completedSessions + 1 : state.completedSessions;
        const nextMode: PomodoroMode =
            state.mode === 'work' ? (nextCount % 4 === 0 ? 'longBreak' : 'shortBreak') : 'work';

        const nextState: PomodoroSyncPayload = {
            mode: nextMode,
            isRunning: false,
            endTimeMs: null,
            remainingSeconds: POMODORO_DURATIONS[nextMode],
            completedSessions: nextCount,
            updatedAt: now,
        };
        set(nextState);
        await persistState(nextState);
        if (state.mode === 'work') {
            trackUsage('pomodoro', 'complete');
        }
        RealtimeService.broadcastPomodoro({
            ...nextState,
            senderId: state.clientId,
        });
    },

    applyRemoteState: async (payload: Partial<PomodoroSyncPayload>) => {
        if (!useSubscriptionStore.getState().limits.pomodoro_sync_enabled) return;
        const state = get();
        if (!payload || payload.senderId === state.clientId) return;
        const remoteUpdatedAt = typeof payload.updatedAt === 'number' ? payload.updatedAt : Date.now();
        if (remoteUpdatedAt < state.updatedAt) return;

        const mode: PomodoroMode =
            payload.mode === 'shortBreak' || payload.mode === 'longBreak' ? payload.mode : 'work';
        const isRunning = Boolean(payload.isRunning && payload.endTimeMs && payload.endTimeMs > Date.now());
        const endTimeMs = isRunning && typeof payload.endTimeMs === 'number' ? payload.endTimeMs : null;
        const remainingSeconds =
            isRunning && endTimeMs
                ? Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000))
                : typeof payload.remainingSeconds === 'number'
                  ? payload.remainingSeconds
                  : POMODORO_DURATIONS[mode];

        const nextState: PomodoroSyncPayload = {
            mode,
            isRunning,
            endTimeMs,
            remainingSeconds,
            completedSessions:
                typeof payload.completedSessions === 'number'
                    ? payload.completedSessions
                    : state.completedSessions,
            updatedAt: remoteUpdatedAt,
        };

        set(nextState);
        await persistState(nextState);
        if (state.mode === 'work') {
            trackUsage('pomodoro', 'complete');
        }

        if (isRunning && endTimeMs) {
            await NotificationService.schedulePomodoroNotification(mode, endTimeMs);
        } else {
            await NotificationService.cancelPomodoroNotification();
        }
    },
}));
