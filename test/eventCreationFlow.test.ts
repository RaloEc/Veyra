import assert from 'node:assert';
import { describe, it } from 'node:test';
import { migrateEventsSchema } from '../src/db/eventsSchemaMigration.ts';
import { makeZonedDateMs, formatYmd, getZonedDateParts } from '../src/services/recurrence/recurrenceEngine.ts';
import type { CalendarEvent } from '../src/types/db.ts';

function isEventOccurringOnDatePure(event: CalendarEvent, targetDate: Date): boolean {
    if (!targetDate) return false;
    const d = typeof targetDate === 'number' ? new Date(targetDate) : targetDate;
    if (isNaN(d.getTime())) return false;

    const hasRepeatRule = Boolean(event.repeat_rule && event.repeat_rule !== 'none' && event.repeat_rule !== 'null');
    const hasRecurrenceRule = Boolean(event.recurrence_rule && event.recurrence_rule !== 'none' && event.recurrence_rule !== 'null');

    if (!hasRepeatRule && !hasRecurrenceRule) {
        if ((event.is_all_day === 1 || event.is_all_day === true) && event.all_day_date && /^\d{4}-\d{2}-\d{2}$/.test(event.all_day_date)) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return event.all_day_date === `${y}-${m}-${day}`;
        }
        const evStart = new Date(event.start_time_ms);
        return (
            evStart.getFullYear() === d.getFullYear() &&
            evStart.getMonth() === d.getMonth() &&
            evStart.getDate() === d.getDate()
        );
    }
    return true;
}

describe('Event Creation Flow & Schema Migration', () => {
    it('migrateEventsSchema adds all missing columns to a legacy events table idempotently', async () => {
        const columns = new Set(['id', 'user_id', 'title', 'start_time_ms', 'end_time_ms', 'created_at_ms', 'updated_at_ms', 'deleted']);
        const executedSql: string[] = [];

        const mockDb = {
            async getAllAsync<T>(_sql: string): Promise<T[]> {
                return Array.from(columns).map(name => ({ name })) as unknown as T[];
            },
            async execAsync(sql: string): Promise<void> {
                executedSql.push(sql);
                const match = sql.match(/ALTER TABLE events ADD COLUMN (\w+)/i);
                if (match) {
                    columns.add(match[1]);
                }
            },
        };

        const addedFirstPass = await migrateEventsSchema(mockDb);
        assert.ok(addedFirstPass.includes('is_all_day'));
        assert.ok(addedFirstPass.includes('all_day_date'));
        assert.ok(addedFirstPass.includes('timezone'));
        assert.ok(addedFirstPass.includes('recurrence_rule'));
        assert.ok(addedFirstPass.includes('folder_id'));
        assert.ok(addedFirstPass.includes('category_id'));
        assert.ok(addedFirstPass.includes('notification_offsets'));
        assert.ok(addedFirstPass.includes('control_level'));
        assert.strictEqual(addedFirstPass.length, 14);

        const addedSecondPass = await migrateEventsSchema(mockDb);
        assert.strictEqual(addedSecondPass.length, 0);
        assert.strictEqual(executedSql.length, 14);
    });

    it('computes all-day event timestamps and all_day_date accurately', () => {
        const tz = 'America/Guayaquil';
        const allDayDate = '2026-12-06';
        const [y, m, d] = allDayDate.split('-').map(Number);
        const startTimeMs = makeZonedDateMs(y, m, d, 0, 0, 0, tz);
        const endTimeMs = makeZonedDateMs(y, m, d, 23, 59, 59, tz) + 999;

        assert.ok(endTimeMs > startTimeMs);
        assert.strictEqual(endTimeMs - startTimeMs, 24 * 60 * 60 * 1000 - 1);

        const parts = getZonedDateParts(new Date(startTimeMs), tz);
        assert.strictEqual(formatYmd(parts.year, parts.month, parts.day), allDayDate);
    });

    it('detects all-day and timed events on target date', () => {
        const allDayEvent: CalendarEvent = {
            id: 'ev-all-day',
            title: 'Evento Todo el Día',
            start_time_ms: new Date(2026, 11, 6, 0, 0, 0, 0).getTime(),
            end_time_ms: new Date(2026, 11, 6, 23, 59, 59, 999).getTime(),
            is_all_day: 1,
            all_day_date: '2026-12-06',
            created_at_ms: Date.now(),
            updated_at_ms: Date.now(),
            deleted: 0,
        };

        const timedEvent: CalendarEvent = {
            id: 'ev-timed',
            title: 'Evento con Horario',
            start_time_ms: new Date(2026, 11, 6, 15, 0, 0, 0).getTime(),
            end_time_ms: new Date(2026, 11, 6, 16, 30, 0, 0).getTime(),
            is_all_day: 0,
            all_day_date: null,
            created_at_ms: Date.now(),
            updated_at_ms: Date.now(),
            deleted: 0,
        };

        const targetSameDay = new Date(2026, 11, 6, 12, 0, 0);
        const targetNextDay = new Date(2026, 11, 7, 12, 0, 0);

        assert.strictEqual(isEventOccurringOnDatePure(allDayEvent, targetSameDay), true);
        assert.strictEqual(isEventOccurringOnDatePure(allDayEvent, targetNextDay), false);
        assert.strictEqual(isEventOccurringOnDatePure(timedEvent, targetSameDay), true);
        assert.strictEqual(isEventOccurringOnDatePure(timedEvent, targetNextDay), false);
    });
});
