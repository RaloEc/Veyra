export interface EventsMigrationDB {
  getAllAsync<T = any>(sql: string, ...params: any[]): Promise<T[]>;
  execAsync(sql: string): Promise<void>;
}

/**
 * Migración idempotente de columnas faltantes en la tabla events mediante PRAGMA table_info(events).
 * Evita errores de inserción si la BD local tenía un user_version previo sin alguna columna reciente.
 */
export async function migrateEventsSchema(db: EventsMigrationDB): Promise<string[]> {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(events);');
  const existing = new Set((columns || []).map(c => c.name));

  const requiredColumns: Array<{ name: string; ddl: string }> = [
    { name: 'notification_offsets', ddl: 'ALTER TABLE events ADD COLUMN notification_offsets TEXT;' },
    { name: 'is_shared', ddl: 'ALTER TABLE events ADD COLUMN is_shared INTEGER DEFAULT 0;' },
    { name: 'shared_owner_id', ddl: 'ALTER TABLE events ADD COLUMN shared_owner_id TEXT;' },
    { name: 'tags', ddl: 'ALTER TABLE events ADD COLUMN tags TEXT;' },
    { name: 'is_all_day', ddl: 'ALTER TABLE events ADD COLUMN is_all_day INTEGER NOT NULL DEFAULT 0;' },
    { name: 'all_day_date', ddl: 'ALTER TABLE events ADD COLUMN all_day_date TEXT;' },
    { name: 'timezone', ddl: 'ALTER TABLE events ADD COLUMN timezone TEXT;' },
    { name: 'recurrence_rule', ddl: 'ALTER TABLE events ADD COLUMN recurrence_rule TEXT;' },
    { name: 'recurrence_parent_id', ddl: 'ALTER TABLE events ADD COLUMN recurrence_parent_id TEXT;' },
    { name: 'is_birthday_like', ddl: 'ALTER TABLE events ADD COLUMN is_birthday_like INTEGER NOT NULL DEFAULT 0;' },
    { name: 'category_id', ddl: 'ALTER TABLE events ADD COLUMN category_id TEXT;' },
    { name: 'folder_id', ddl: 'ALTER TABLE events ADD COLUMN folder_id TEXT;' },
    { name: 'last_modified_ms', ddl: 'ALTER TABLE events ADD COLUMN last_modified_ms INTEGER;' },
    { name: 'control_level', ddl: "ALTER TABLE events ADD COLUMN control_level TEXT DEFAULT 'normal';" },
  ];

  const added: string[] = [];
  for (const col of requiredColumns) {
    if (!existing.has(col.name)) {
      try {
        await db.execAsync(col.ddl);
        added.push(col.name);
      } catch (err) {
        console.warn(`[DB] Error agregando columna events.${col.name}:`, err);
      }
    }
  }
  return added;
}
