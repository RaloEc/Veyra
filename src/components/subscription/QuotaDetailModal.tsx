import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  X,
  HardDrive,
  Share2,
  FileText,
  Folder,
  Bell,
  Calendar,
  ChevronRight,
  Users,
  Clock,
} from '@tamagui/lucide-icons';
import { useVeyraTheme } from '../../theme/useVeyraTheme';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { getDB } from '../../db';

export type QuotaDetailKind = 'drive' | 'shared' | null;

interface QuotaDetailModalProps {
  kind: QuotaDetailKind;
  onClose: () => void;
}

interface DriveItemRow {
  id: string;
  fileName: string;
  targetType: string;
  targetId: string | null;
  parentTitle: string;
}

interface SharedItemRow {
  key: string;
  targetType: 'note' | 'folder' | 'reminder' | 'event' | string;
  targetId: string;
  title: string;
  statusLabel: string;
  isActiveCollab: boolean;
}

async function resolveLocalTitles(
  items: Array<{ targetType: string; targetId: string | null }>
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const byType: Record<string, string[]> = {
    note: [],
    folder: [],
    reminder: [],
    event: [],
  };

  for (const it of items) {
    if (!it.targetId) continue;
    if (byType[it.targetType] && !byType[it.targetType].includes(it.targetId)) {
      byType[it.targetType].push(it.targetId);
    }
  }

  try {
    const db = await getDB();

    const queryTable = async (
      table: 'notes' | 'folders' | 'reminders' | 'events',
      col: 'title' | 'name',
      ids: string[]
    ) => {
      if (ids.length === 0) return;
      const placeholders = ids.map(() => '?').join(',');
      const rows = await db.getAllAsync<{ id: string; label: string }>(
        `SELECT id, ${col} as label FROM ${table} WHERE id IN (${placeholders})`,
        ids
      );
      for (const r of rows) {
        if (r?.id && r?.label) {
          map.set(`${table}:${r.id}`, r.label);
        }
      }
    };

    await Promise.all([
      queryTable('notes', 'title', byType.note),
      queryTable('folders', 'name', byType.folder),
      queryTable('reminders', 'title', byType.reminder),
      queryTable('events', 'title', byType.event),
    ]);
  } catch {
    // Ignorar fallo de lectura local
  }

  return map;
}

function getTargetLabel(targetType: string): string {
  switch (targetType) {
    case 'note':
      return 'Nota';
    case 'folder':
      return 'Carpeta';
    case 'reminder':
      return 'Recordatorio';
    case 'event':
      return 'Evento';
    default:
      return 'Elemento';
  }
}

export const QuotaDetailModal: React.FC<QuotaDetailModalProps> = ({ kind, onClose }) => {
  const router = useRouter();
  const { colors, accent, isDark } = useVeyraTheme();
  const session = useStore((s) => s.session);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [driveItems, setDriveItems] = useState<DriveItemRow[]>([]);
  const [sharedItems, setSharedItems] = useState<SharedItemRow[]>([]);

  useEffect(() => {
    if (!kind || !session?.user?.id) return;
    let cancelled = false;
    const userId = session.user.id;

    const load = async () => {
      setLoading(true);
      setErrorMsg(null);

      try {
        if (kind === 'drive') {
          const { data, error } = await (supabase as any)
            .from('attachments')
            .select('id, name, target_type, target_id, created_at')
            .eq('storage_owner_id', userId)
            .eq('provider', 'google_drive')
            .is('deleted_at', null)
            .order('created_at', { ascending: false });

          if (error) throw error;
          const rows = (data || []) as Array<{
            id: string;
            name: string;
            target_type: string;
            target_id: string | null;
          }>;

          const titles = await resolveLocalTitles(
            rows.map((r) => ({ targetType: r.target_type, targetId: r.target_id }))
          );

          if (!cancelled) {
            setDriveItems(
              rows.map((r) => {
                const tableKey =
                  r.target_type === 'note'
                    ? `notes:${r.target_id}`
                    : r.target_type === 'reminder'
                      ? `reminders:${r.target_id}`
                      : r.target_type === 'event'
                        ? `events:${r.target_id}`
                        : '';
                const resolved = tableKey ? titles.get(tableKey) : undefined;
                return {
                  id: r.id,
                  fileName: r.name || 'Archivo de Drive',
                  targetType: r.target_type,
                  targetId: r.target_id,
                  parentTitle: resolved
                    ? `${getTargetLabel(r.target_type)}: ${resolved}`
                    : r.target_type === 'legacy_unlinked'
                      ? 'Sin nota vinculada'
                      : `${getTargetLabel(r.target_type)} sin título`,
                };
              })
            );
          }
        } else if (kind === 'shared') {
          const nowIso = new Date().toISOString();
          const [collabRes, invRes] = await Promise.all([
            (supabase as any)
              .from('collaborations')
              .select('target_type, target_id')
              .eq('owner_id', userId),
            (supabase as any)
              .from('share_invitations')
              .select('target_type, target_id, expires_at, max_uses, uses_count')
              .eq('owner_id', userId)
              .eq('share_mode', 'collab')
              .eq('status', 'pending'),
          ]);

          if (collabRes.error) throw collabRes.error;
          if (invRes.error) throw invRes.error;

          const merged = new Map<
            string,
            { targetType: string; targetId: string; isActiveCollab: boolean }
          >();

          for (const c of collabRes.data || []) {
            if (!c?.target_type || !c?.target_id) continue;
            merged.set(`${c.target_type}:${c.target_id}`, {
              targetType: c.target_type,
              targetId: c.target_id,
              isActiveCollab: true,
            });
          }

          for (const si of invRes.data || []) {
            if (!si?.target_type || !si?.target_id) continue;
            if (si.expires_at && si.expires_at <= nowIso) continue;
            if (si.max_uses !== null && si.max_uses !== undefined && (si.uses_count ?? 0) >= si.max_uses) {
              continue;
            }
            const key = `${si.target_type}:${si.target_id}`;
            if (!merged.has(key)) {
              merged.set(key, {
                targetType: si.target_type,
                targetId: si.target_id,
                isActiveCollab: false,
              });
            }
          }

          const uniqueList = Array.from(merged.values());
          const titles = await resolveLocalTitles(uniqueList);

          if (!cancelled) {
            setSharedItems(
              uniqueList.map((it) => {
                const tableName =
                  it.targetType === 'note'
                    ? 'notes'
                    : it.targetType === 'folder'
                      ? 'folders'
                      : it.targetType === 'reminder'
                        ? 'reminders'
                        : 'events';
                const resolved = titles.get(`${tableName}:${it.targetId}`);
                return {
                  key: `${it.targetType}:${it.targetId}`,
                  targetType: it.targetType,
                  targetId: it.targetId,
                  title: resolved || `${getTargetLabel(it.targetType)} compartida`,
                  statusLabel: it.isActiveCollab ? 'Colaboración activa' : 'Invitación pendiente',
                  isActiveCollab: it.isActiveCollab,
                };
              })
            );
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(
            err?.message || 'No se pudo cargar el detalle. Verifica tu conexión a internet.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [kind, session?.user?.id]);

  const handleOpenNote = (noteId: string | null) => {
    if (!noteId) return;
    onClose();
    setTimeout(() => {
      router.push(`/notes/${noteId}` as any);
    }, 150);
  };

  const renderTypeIcon = (targetType: string) => {
    switch (targetType) {
      case 'note':
        return <FileText size={16} color="#8B5CF6" />;
      case 'folder':
        return <Folder size={16} color="#F59E0B" />;
      case 'reminder':
        return <Bell size={16} color="#3B82F6" />;
      case 'event':
        return <Calendar size={16} color="#10B981" />;
      default:
        return <Share2 size={16} color={accent.primary as any} />;
    }
  };

  const isDrive = kind === 'drive';
  const rowSurface = isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.035)';
  const closeBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)';

  return (
    <Modal visible={Boolean(kind)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.headerIcon,
                  {
                    backgroundColor: isDrive
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'rgba(245, 158, 11, 0.14)',
                  },
                ]}
              >
                {isDrive ? (
                  <HardDrive size={18} color="#10B981" />
                ) : (
                  <Share2 size={18} color="#F59E0B" />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>
                  {isDrive ? 'Archivos de Google Drive' : 'Recursos compartidos'}
                </Text>
                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                  {isDrive
                    ? 'Notas que tienen archivos vinculados'
                    : 'Elementos que ocupan tu cupo de colaboración'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: closeBg }]}
              activeOpacity={0.7}
            >
              <X size={16} color={colors.textSecondary as any} />
            </TouchableOpacity>
          </View>

          {/* Body */}
          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={accent.primary} />
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                Cargando detalles...
              </Text>
            </View>
          ) : errorMsg ? (
            <View style={styles.centerBox}>
              <Text style={[styles.emptyText, { color: '#EF4444' }]}>{errorMsg}</Text>
            </View>
          ) : isDrive ? (
            driveItems.length === 0 ? (
              <View style={styles.centerBox}>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  No tienes archivos de Google Drive vinculados.
                </Text>
              </View>
            ) : (
              <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
                {driveItems.map((item) => {
                  const canOpen = item.targetType === 'note' && Boolean(item.targetId);
                  return (
                    <TouchableOpacity
                      key={item.id}
                      disabled={!canOpen}
                      activeOpacity={0.7}
                      onPress={() => handleOpenNote(item.targetId)}
                      style={[styles.itemRow, { backgroundColor: rowSurface }]}
                    >
                      <View
                        style={[
                          styles.itemIcon,
                          { backgroundColor: 'rgba(16, 185, 129, 0.14)' },
                        ]}
                      >
                        <HardDrive size={15} color="#10B981" />
                      </View>
                      <View style={styles.itemTextCol}>
                        <Text
                          style={[styles.itemTitle, { color: colors.textPrimary }]}
                          numberOfLines={1}
                        >
                          {item.fileName}
                        </Text>
                        <Text
                          style={[styles.itemSub, { color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {item.parentTitle}
                        </Text>
                      </View>
                      {canOpen && <ChevronRight size={15} color={colors.textMuted as any} />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )
          ) : sharedItems.length === 0 ? (
            <View style={styles.centerBox}>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No tienes recursos compartidos activos.
              </Text>
            </View>
          ) : (
            <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
              {sharedItems.map((item) => {
                const canOpen = item.targetType === 'note';
                return (
                  <TouchableOpacity
                    key={item.key}
                    disabled={!canOpen}
                    activeOpacity={0.7}
                    onPress={() => handleOpenNote(item.targetId)}
                    style={[styles.itemRow, { backgroundColor: rowSurface }]}
                  >
                    <View
                      style={[
                        styles.itemIcon,
                        { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' },
                      ]}
                    >
                      {renderTypeIcon(item.targetType)}
                    </View>
                    <View style={styles.itemTextCol}>
                      <Text
                        style={[styles.itemTitle, { color: colors.textPrimary }]}
                        numberOfLines={1}
                      >
                        {item.title}
                      </Text>
                      <View style={styles.statusRow}>
                        {item.isActiveCollab ? (
                          <Users size={11} color="#10B981" />
                        ) : (
                          <Clock size={11} color="#F59E0B" />
                        )}
                        <Text
                          style={[
                            styles.itemSub,
                            { color: item.isActiveCollab ? '#10B981' : '#F59E0B' },
                          ]}
                          numberOfLines={1}
                        >
                          {getTargetLabel(item.targetType)} · {item.statusLabel}
                        </Text>
                      </View>
                    </View>
                    {canOpen && <ChevronRight size={15} color={colors.textMuted as any} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '72%',
    borderRadius: 20,
    padding: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    marginTop: 1,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 12.5,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  listScroll: {
    maxHeight: 340,
  },
  listContent: {
    gap: 8,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 13,
  },
  itemIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTextCol: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  itemSub: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
