export type ToastType = 'default' | 'success' | 'error' | 'info' | 'warning' | 'loading';

export type ToastPosition = 'top' | 'bottom';

export interface ToastAction {
    label: string;
    onPress: () => void;
}

export interface ToastOptions {
    id?: string;
    description?: string;
    duration?: number;
    dedupeKey?: string;
    action?: ToastAction;
    cancel?: ToastAction;
    onRetry?: () => void;
    onDismiss?: (toast: ToastItem) => void;
    onAutoClose?: (toast: ToastItem) => void;
    dismissible?: boolean;
    haptic?: boolean;
}

export interface ToastItem {
    id: string;
    type: ToastType;
    title: string;
    description?: string;
    duration: number;
    dedupeKey: string;
    repeatCount: number;
    createdAt: number;
    updatedAt: number;
    action?: ToastAction;
    cancel?: ToastAction;
    onDismiss?: (toast: ToastItem) => void;
    onAutoClose?: (toast: ToastItem) => void;
    dismissible: boolean;
    haptic: boolean;
    customRender?: (id: string, dismiss: () => void) => any;
}

export interface ToastPromiseMessages<T> {
    loading: string;
    success: string | ((data: T) => string);
    error: string | ((err: unknown) => string);
    description?: string;
    finally?: () => void;
}

export const MAX_TOASTS = 5;
export const DEDUPE_WINDOW_MS = 4000;
export const UNDO_DEFAULT_DURATION_MS = 8000;

/**
 * Normaliza errores técnicos crudos a mensajes claros en español.
 */
export function humanizeToastError(
    error: unknown,
    fallback = 'Ocurrió un error inesperado. Inténtalo de nuevo.'
): string {
    if (!error) return fallback;

    const rawMessage =
        typeof error === 'string'
            ? error
            : error instanceof Error
              ? error.message
              : typeof (error as any)?.message === 'string'
                ? (error as any).message
                : String(error);

    const lower = rawMessage.toLowerCase();

    if (
        lower.includes('failed to fetch') ||
        lower.includes('network request failed') ||
        lower.includes('network error') ||
        lower.includes('unable to resolve host') ||
        lower.includes('offline')
    ) {
        return 'Sin conexión a internet. Verifica tu red e inténtalo de nuevo.';
    }

    if (
        lower.includes('timeout') ||
        lower.includes('etimedout') ||
        lower.includes('econnreset') ||
        lower.includes('timed out')
    ) {
        return 'La solicitud tardó demasiado. Inténtalo de nuevo en unos segundos.';
    }

    if (lower.includes('jwt expired') || lower.includes('token is expired')) {
        return 'Tu sesión ha expirado. Vuelve a iniciar sesión.';
    }

    if (lower.includes('invalid refresh token') || lower.includes('refresh_token_not_found')) {
        return 'Tu sesión ya no es válida. Inicia sesión nuevamente.';
    }

    if (lower.includes('rate limit') || lower.includes('429') || lower.includes('too many requests')) {
        return 'Demasiadas solicitudes seguidas. Espera un momento e inténtalo de nuevo.';
    }

    const trimmed = rawMessage.trim();
    return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Calcula una duración adaptativa según tipo, longitud del texto y presencia de acciones.
 */
export function computeSmartDuration(
    type: ToastType,
    title: string,
    description?: string,
    hasAction = false
): number {
    if (type === 'loading') {
        return Infinity;
    }

    const cleanTitle = (title || '').trim();
    const cleanDesc = (description || '').trim();

    let base: number;
    switch (type) {
        case 'success':
            base = cleanTitle.length <= 34 && !cleanDesc && !hasAction ? 2400 : 3800;
            break;
        case 'info':
            base = 4500;
            break;
        case 'warning':
            base = 5500;
            break;
        case 'error':
            base = 6500;
            break;
        case 'default':
        default:
            base = 4000;
            break;
    }

    const totalChars = cleanTitle.length + cleanDesc.length;
    if (totalChars > 90) {
        const extra = Math.min(2500, Math.round(((totalChars - 90) / 40) * 1000));
        base += extra;
    }

    if (hasAction && base < 7500) {
        base = 7500;
    }

    return base;
}

type ToastListener = (toasts: ToastItem[]) => void;

class SmartToastManager {
    private toasts: ToastItem[] = [];
    private listeners = new Set<ToastListener>();
    private counter = 0;

    private generateId(): string {
        this.counter += 1;
        return `toast_${Date.now()}_${this.counter}`;
    }

    private emit() {
        const snapshot = [...this.toasts];
        this.listeners.forEach(listener => {
            try {
                listener(snapshot);
            } catch (err) {
                console.warn('[SmartToast] Listener error:', err);
            }
        });
    }

    subscribe(listener: ToastListener): () => void {
        this.listeners.add(listener);
        listener([...this.toasts]);
        return () => {
            this.listeners.delete(listener);
        };
    }

    getToasts(): ToastItem[] {
        return [...this.toasts];
    }

    show(type: ToastType, title: string, opts: ToastOptions = {}, customRender?: ToastItem['customRender']): string {
        const now = Date.now();
        const resolvedAction: ToastAction | undefined =
            opts.action || (opts.onRetry ? { label: 'Reintentar', onPress: opts.onRetry } : undefined);
        const hasAction = Boolean(resolvedAction || opts.cancel);
        const duration =
            opts.duration !== undefined
                ? opts.duration
                : computeSmartDuration(type, title, opts.description, hasAction);
        const dedupeKey = opts.dedupeKey || `${type}:${title}`;

        // 1. Actualización in-place si coincide el ID explícito
        if (opts.id) {
            const existingIndex = this.toasts.findIndex(t => t.id === opts.id);
            if (existingIndex !== -1) {
                const prev = this.toasts[existingIndex];
                const updated: ToastItem = {
                    ...prev,
                    type,
                    title,
                    description: opts.description !== undefined ? opts.description : prev.description,
                    duration,
                    dedupeKey,
                    updatedAt: now,
                    action: resolvedAction !== undefined ? resolvedAction : opts.action,
                    cancel: opts.cancel,
                    onDismiss: opts.onDismiss ?? prev.onDismiss,
                    onAutoClose: opts.onAutoClose ?? prev.onAutoClose,
                    dismissible: opts.dismissible ?? prev.dismissible,
                    haptic: opts.haptic ?? prev.haptic,
                    customRender: customRender ?? prev.customRender,
                };
                this.toasts.splice(existingIndex, 1);
                this.toasts.unshift(updated);
                this.emit();
                return updated.id;
            }
        }

        // 2. Deduplicación anti-spam dentro de la ventana de 4000 ms (solo si no es ID explícito nuevo)
        if (!opts.id && !customRender) {
            const dupIndex = this.toasts.findIndex(
                t => t.dedupeKey === dedupeKey && now - t.updatedAt <= DEDUPE_WINDOW_MS
            );
            if (dupIndex !== -1) {
                const existing = this.toasts[dupIndex];
                const updated: ToastItem = {
                    ...existing,
                    description: opts.description ?? existing.description,
                    duration,
                    repeatCount: existing.repeatCount + 1,
                    updatedAt: now,
                    action: resolvedAction ?? existing.action,
                    cancel: opts.cancel ?? existing.cancel,
                    onDismiss: opts.onDismiss ?? existing.onDismiss,
                    onAutoClose: opts.onAutoClose ?? existing.onAutoClose,
                };
                this.toasts.splice(dupIndex, 1);
                this.toasts.unshift(updated);
                this.emit();
                return updated.id;
            }
        }

        const id = opts.id || this.generateId();
        const item: ToastItem = {
            id,
            type,
            title,
            description: opts.description,
            duration,
            dedupeKey,
            repeatCount: 1,
            createdAt: now,
            updatedAt: now,
            action: resolvedAction,
            cancel: opts.cancel,
            onDismiss: opts.onDismiss,
            onAutoClose: opts.onAutoClose,
            dismissible: opts.dismissible ?? true,
            haptic: opts.haptic ?? true,
            customRender,
        };

        this.toasts.unshift(item);
        if (this.toasts.length > MAX_TOASTS) {
            const evicted = this.toasts.splice(MAX_TOASTS);
            for (const ev of evicted) {
                try {
                    ev.onAutoClose?.(ev);
                } catch {}
            }
        }

        this.emit();
        return id;
    }

    dismiss(id?: string, reason: 'manual' | 'auto' = 'manual') {
        if (!id) {
            const removed = [...this.toasts];
            this.toasts = [];
            this.emit();
            for (const item of removed) {
                try {
                    if (reason === 'auto') item.onAutoClose?.(item);
                    else item.onDismiss?.(item);
                } catch {}
            }
            return;
        }

        const idx = this.toasts.findIndex(t => t.id === id);
        if (idx === -1) return;
        const [removed] = this.toasts.splice(idx, 1);
        this.emit();
        try {
            if (reason === 'auto') removed.onAutoClose?.(removed);
            else removed.onDismiss?.(removed);
        } catch {}
    }

    clearAll() {
        this.toasts = [];
        this.emit();
    }
}

export const toastManager = new SmartToastManager();

type ToastFn = ((message: string, opts?: ToastOptions) => string) & {
    success: (message: string, opts?: ToastOptions) => string;
    error: (message: string | unknown, opts?: ToastOptions) => string;
    info: (message: string, opts?: ToastOptions) => string;
    warning: (message: string, opts?: ToastOptions) => string;
    loading: (message: string, opts?: ToastOptions) => string;
    message: (message: string, opts?: ToastOptions) => string;
    dismiss: (id?: string, reason?: 'manual' | 'auto') => void;
    custom: (render: NonNullable<ToastItem['customRender']>, opts?: ToastOptions) => string;
    undo: (message: string, onUndo: () => void, opts?: ToastOptions) => string;
    promise: <T>(
        promiseOrFn: Promise<T> | (() => Promise<T>),
        messages: ToastPromiseMessages<T>,
        opts?: ToastOptions
    ) => Promise<T>;
};

const toastBase = (message: string, opts?: ToastOptions): string =>
    toastManager.show('default', message, opts);

export const toast: ToastFn = Object.assign(toastBase, {
    success: (message: string, opts?: ToastOptions) =>
        toastManager.show('success', message, opts),

    error: (messageOrError: string | unknown, opts?: ToastOptions) => {
        const text =
            typeof messageOrError === 'string'
                ? humanizeToastError(messageOrError, messageOrError)
                : humanizeToastError(messageOrError);
        return toastManager.show('error', text, opts);
    },

    info: (message: string, opts?: ToastOptions) =>
        toastManager.show('info', message, opts),

    warning: (message: string, opts?: ToastOptions) =>
        toastManager.show('warning', message, opts),

    loading: (message: string, opts?: ToastOptions) =>
        toastManager.show('loading', message, { duration: Infinity, ...opts }),

    message: (message: string, opts?: ToastOptions) =>
        toastManager.show('default', message, opts),

    dismiss: (id?: string, reason: 'manual' | 'auto' = 'manual') =>
        toastManager.dismiss(id, reason),

    custom: (render: NonNullable<ToastItem['customRender']>, opts?: ToastOptions) =>
        toastManager.show('default', '', opts, render),

    undo: (message: string, onUndo: () => void, opts?: ToastOptions) =>
        toastManager.show('info', message, {
            duration: UNDO_DEFAULT_DURATION_MS,
            ...opts,
            action: {
                label: 'Deshacer',
                onPress: onUndo,
            },
        }),

    promise: async <T>(
        promiseOrFn: Promise<T> | (() => Promise<T>),
        messages: ToastPromiseMessages<T>,
        opts?: ToastOptions
    ): Promise<T> => {
        const id = toastManager.show('loading', messages.loading, {
            ...opts,
            duration: Infinity,
            description: messages.description,
        });

        try {
            const target = typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn;
            const data = await target;
            const successMsg =
                typeof messages.success === 'function' ? messages.success(data) : messages.success;
            toastManager.show('success', successMsg, {
                ...opts,
                id,
                duration: undefined,
            });
            return data;
        } catch (err) {
            const errorMsg =
                typeof messages.error === 'function'
                    ? messages.error(err)
                    : humanizeToastError(err, messages.error);
            toastManager.show('error', errorMsg, {
                ...opts,
                id,
                duration: undefined,
            });
            throw err;
        } finally {
            messages.finally?.();
        }
    },
});
