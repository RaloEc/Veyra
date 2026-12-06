import assert from 'node:assert';
import { describe, it, beforeEach } from 'node:test';
import {
    toast,
    toastManager,
    humanizeToastError,
    computeSmartDuration,
    MAX_TOASTS,
    UNDO_DEFAULT_DURATION_MS,
} from '../src/lib/toast.ts';

describe('SmartToastManager & toast API', () => {
    beforeEach(() => {
        toastManager.clearAll();
    });

    it('humanizes technical network, timeout, auth and rate-limit errors in Spanish', () => {
        assert.match(humanizeToastError(new Error('Failed to fetch')), /conexión/i);
        assert.match(humanizeToastError('Network request failed'), /conexión/i);
        assert.match(humanizeToastError(new Error('ETIMEDOUT')), /tardó demasiado/i);
        assert.match(humanizeToastError('JWT expired'), /sesión ha expirado/i);
        assert.match(humanizeToastError('Invalid Refresh Token'), /sesión ya no es válida/i);
        assert.match(humanizeToastError('HTTP 429 rate limit exceeded'), /Demasiadas solicitudes/i);
    });

    it('computes adaptive durations per type, length and action presence', () => {
        assert.strictEqual(computeSmartDuration('loading', 'Cargando...'), Infinity);
        assert.strictEqual(computeSmartDuration('success', 'Guardado'), 2400);
        assert.strictEqual(
            computeSmartDuration('success', 'Este es un mensaje de éxito bastante más largo que treinta y cuatro'),
            3800
        );
        assert.strictEqual(computeSmartDuration('info', 'Info breve'), 4500);
        assert.strictEqual(computeSmartDuration('warning', 'Advertencia'), 5500);
        assert.strictEqual(computeSmartDuration('error', 'Error'), 6500);
        assert.strictEqual(computeSmartDuration('default', 'Aviso'), 4000);

        const longMsg = 'A'.repeat(180);
        assert.strictEqual(computeSmartDuration('info', longMsg), 4500 + 2250);
        assert.strictEqual(computeSmartDuration('success', 'Hecho', undefined, true), 7500);
    });

    it('deduplicates repeated toasts within 4000ms and increments repeatCount', () => {
        const id1 = toast.info('Sin cambios');
        const id2 = toast.info('Sin cambios');
        assert.strictEqual(id1, id2);

        const list = toastManager.getToasts();
        assert.strictEqual(list.length, 1);
        assert.strictEqual(list[0].repeatCount, 2);
    });

    it('caps active toasts at MAX_TOASTS (5)', () => {
        for (let i = 1; i <= 7; i++) {
            toast.success(`Item ${i}`);
        }
        const list = toastManager.getToasts();
        assert.strictEqual(list.length, MAX_TOASTS);
        assert.strictEqual(list[0].title, 'Item 7');
    });

    it('supports toast.undo with 8000ms default duration and Deshacer action', () => {
        let undone = false;
        const id = toast.undo('Evento eliminado', () => {
            undone = true;
        });
        const list = toastManager.getToasts();
        assert.strictEqual(list.length, 1);
        assert.strictEqual(list[0].id, id);
        assert.strictEqual(list[0].duration, UNDO_DEFAULT_DURATION_MS);
        assert.strictEqual(list[0].action?.label, 'Deshacer');
        list[0].action?.onPress();
        assert.strictEqual(undone, true);
    });

    it('supports onRetry option generating Reintentar action', () => {
        let retried = false;
        toast.error('No se pudo sincronizar', {
            onRetry: () => {
                retried = true;
            },
        });
        const list = toastManager.getToasts();
        assert.strictEqual(list[0].action?.label, 'Reintentar');
        list[0].action?.onPress();
        assert.strictEqual(retried, true);
    });

    it('updates the same toast in-place for toast.promise on resolve and reject', async () => {
        const result = await toast.promise(Promise.resolve('ok'), {
            loading: 'Guardando...',
            success: val => `Listo: ${val}`,
            error: 'Falló',
        });
        assert.strictEqual(result, 'ok');
        let list = toastManager.getToasts();
        assert.strictEqual(list.length, 1);
        assert.strictEqual(list[0].type, 'success');
        assert.strictEqual(list[0].title, 'Listo: ok');

        toastManager.clearAll();

        await assert.rejects(
            () =>
                toast.promise(Promise.reject(new Error('Failed to fetch')), {
                    loading: 'Sincronizando...',
                    success: 'Sincronizado',
                    error: 'Error al sincronizar',
                }),
            /Failed to fetch/
        );
        list = toastManager.getToasts();
        assert.strictEqual(list.length, 1);
        assert.strictEqual(list[0].type, 'error');
        assert.match(list[0].title, /conexión/i);
    });
});
