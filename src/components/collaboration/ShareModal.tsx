import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    Modal,
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Share,
    ScrollView,
    Clipboard,
    TextInput,
} from 'react-native';
import {
    X,
    Share2,
    Users,
    Trash2,
    Shield,
    Check,
    LogOut,
    Copy,
    Clock,
    Calendar,
    FileText,
    Folder,
    CheckSquare,
    Link2,
    Activity,
    Search,
    Crown,
    Edit3,
    PlusCircle,
    CheckCircle2,
    UserPlus,
    RefreshCw,
} from '@tamagui/lucide-icons';
import { formatDistanceToNow } from 'date-fns';
import { es, enUS } from 'date-fns/locale';

import { useVeyraTheme } from '../../theme/useVeyraTheme';
import { VeyraSurface } from '../ui/VeyraSurface';
import { VeyraButton } from '../ui/VeyraButton';
import {
    CollaborationService,
    CollaborationLimitError,
    getCollaboratorLimit,
} from '../../services/collaborationService';
import {
    CollabTargetType,
    CollabRole,
    CollaboratorMember,
    ShareInvitation,
    CollaborationActivity,
} from '../../types/db';
import { useStore } from '../../store/useStore';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { toast } from '../../lib/toast';
import { supabase } from '../../lib/supabase';
import { APP_CONFIG } from '../../constants/appConfig';
import { NoteChangeDetail } from '../../utils/diffNoteChanges';

interface ShareModalProps {
    visible: boolean;
    onClose: () => void;
    targetType: CollabTargetType;
    targetId: string;
    targetTitle: string;
    isOwner?: boolean;
    onUpdated?: () => void;
}

type ShareTab = 'enlace' | 'miembros' | 'actividad';

const EXPIRATION_OPTIONS: Array<{ label: string; value: number | null }> = [
    { label: '24h', value: 24 },
    { label: '7 días', value: 168 },
    { label: '30 días', value: 720 },
    { label: 'Sin caducidad', value: null },
];

const MAX_USES_OPTIONS: Array<{ label: string; value: number | null }> = [
    { label: 'Ilimitado', value: null },
    { label: '1', value: 1 },
    { label: '5', value: 5 },
    { label: '10', value: 10 },
    { label: '25', value: 25 },
];

export const ShareModal: React.FC<ShareModalProps> = ({
    visible,
    onClose,
    targetType,
    targetId,
    targetTitle,
    isOwner = true,
    onUpdated,
}) => {
    const { colors, accent, semantics, isDark } = useVeyraTheme();
    const session = useStore((state) => state.session);
    const language = useStore((state) => state.language);
    const isSubscriptionPro = useSubscriptionStore((s) => s.isPremium);
    const subscriptionUsage = useSubscriptionStore((s) => s.usage);
    const refreshSubscription = useSubscriptionStore((s) => s.refresh);
    const openUpgradeModal = useSubscriptionStore((s) => s.openUpgradeModal);
    const dateLocale = language === 'es' ? es : enUS;

    const [actualIsOwner, setActualIsOwner] = useState(isOwner);
    useEffect(() => {
        setActualIsOwner(isOwner);
    }, [isOwner]);

    const isEvent = targetType === 'event';
    const [activeTab, setActiveTab] = useState<ShareTab>(isOwner ? 'enlace' : 'miembros');

    const [selectedRole, setSelectedRole] = useState<CollabRole>(
        targetType === 'reminder' ? 'viewer' : 'editor'
    );
    const [expiresInHours, setExpiresInHours] = useState<number | null>(168);
    const [maxUses, setMaxUses] = useState<number | null>(null);

    const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [generatingLink, setGeneratingLink] = useState(false);
    const [isConvertingToYjs, setIsConvertingToYjs] = useState(false);

    const [collaborators, setCollaborators] = useState<CollaboratorMember[]>([]);
    const [activeInvitations, setActiveInvitations] = useState<ShareInvitation[]>([]);
    const [ownerInfo, setOwnerInfo] = useState<{ id: string; name: string; email?: string } | null>(null);
    const [activities, setActivities] = useState<CollaborationActivity[]>([]);
    const [loadingActivity, setLoadingActivity] = useState(false);

    const [memberSearch, setMemberSearch] = useState('');
    const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
    const [lastInviteCode, setLastInviteCode] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [revokingInvId, setRevokingInvId] = useState<string | null>(null);

    const [maxCollaborators, setMaxCollaborators] = useState<number>(() =>
        getCollaboratorLimit(targetType, 'free')
    );

    const isLimitReached = collaborators.length >= maxCollaborators;

    const loadAllData = useCallback(async () => {
        if (!targetId || isEvent) return;
        setLoading(true);
        try {
            const [list, guestRole, perms, invitations, owner] = await Promise.all([
                CollaborationService.getCollaborators(targetType, targetId),
                CollaborationService.getGuestPermission(targetType, targetId),
                CollaborationService.getUserPermission(targetType, targetId),
                CollaborationService.getActiveInvitations(targetType, targetId),
                CollaborationService.getOwnerInfo(targetType, targetId),
            ]);
            setCollaborators(list);
            setActiveInvitations(invitations);
            setOwnerInfo(owner);
            if (guestRole) setSelectedRole(guestRole);
            const resolvedIsOwner = perms ? perms.isOwner : isOwner;
            setActualIsOwner(resolvedIsOwner);

            const tierOwnerId = owner?.id || session?.user?.id;
            if (tierOwnerId) {
                const tier = await CollaborationService.resolveUserTier(tierOwnerId);
                setMaxCollaborators(getCollaboratorLimit(targetType, tier));
            }
        } catch (e) {
            console.warn('[ShareModal] Error loading data:', e);
        } finally {
            setLoading(false);
        }
    }, [targetType, targetId, isEvent, isOwner, session?.user?.id]);

    const loadActivity = useCallback(async () => {
        if (!targetId || isEvent) return;
        setLoadingActivity(true);
        try {
            const list = await CollaborationService.getActivity(targetType, targetId, 40);
            setActivities(list);
        } catch (e) {
            console.warn('[ShareModal] Error loading activity:', e);
        } finally {
            setLoadingActivity(false);
        }
    }, [targetType, targetId, isEvent]);

    useEffect(() => {
        if (visible) {
            setActiveTab(isOwner ? 'enlace' : 'miembros');
            setLastInviteUrl(null);
            setLastInviteCode(null);
            setCopiedId(null);
            setMemberSearch('');
            loadAllData();
            loadActivity();
            if (session?.user?.id) {
                CollaborationService.ensureActorIdentity(
                    targetType,
                    targetId,
                    targetTitle,
                    isOwner
                ).catch(() => {});
            }
        }
    }, [visible, isOwner, targetType, targetId, targetTitle, session?.user?.id, loadAllData, loadActivity]);

    // Suscripción en tiempo real a cambios en `collaborations` y `share_invitations` mientras el modal está abierto
    useEffect(() => {
        if (!visible || !targetId || isEvent) return;

        const channel = supabase
            .channel(`share_modal_live_${targetId}`)
            .on('broadcast', { event: 'LIVE_NOTE_CHANGE' }, ({ payload }) => {
                if (!payload) return;
                if (payload.changeType === 'PERMISSIONS_UPDATE') {
                    loadAllData();
                }
            })
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'collaborations',
                    filter: `target_id=eq.${targetId}`,
                },
                () => {
                    loadAllData();
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'share_invitations',
                    filter: `target_id=eq.${targetId}`,
                },
                () => {
                    loadAllData();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel).catch(() => {});
        };
    }, [visible, targetId, isEvent, loadAllData]);

    const ensureNoteYjsMode = async (noteId: string): Promise<boolean> => {
        if (targetType !== 'note') return true;
        try {
            const { getDB } = await import('../../db');
            const db = await getDB();
            const localNote = await db.getFirstAsync<any>('SELECT * FROM notes WHERE id = ?', [noteId]);
            if (!localNote) return true;

            const currentSyncMode = localNote.sync_mode || 'rest';
            if (currentSyncMode === 'yjs') {
                return true;
            }

            setIsConvertingToYjs(true);

            const userId = session?.user?.id;
            if (!userId) return false;

            const { SyncService } = await import('../../services/syncService');
            const remote = SyncService.localNoteToRemote({ ...localNote, is_shared: 1 }, userId);
            await supabase.from('notes').upsert(remote, { onConflict: 'id' });

            let rpcSuccess = false;
            try {
                const { data: rpcData, error: rpcErr } = await supabase.rpc('activate_note_yjs_mode', {
                    p_note_id: noteId,
                });
                if (!rpcErr && rpcData?.success !== false) {
                    rpcSuccess = true;
                }
            } catch {}

            if (!rpcSuccess) {
                const { executePilotActivation } = await import('../../poc-yjs/pilotActivationStrategy');
                const { YjsLocalPersistence } = await import('../../poc-yjs/yjsLocalPersistence');
                const { withDB } = await import('../../db');
                const targetLocalPersistence = new YjsLocalPersistence({
                    execAsync: async (sql: string) => withDB((d) => d.execAsync(sql)),
                    runAsync: async (sql: string, params?: any[]) => withDB((d) => d.runAsync(sql, params)),
                    getAllAsync: async (sql: string, params?: any[]) => withDB((d) => d.getAllAsync(sql, params)),
                    getFirstAsync: async (sql: string, params?: any[]) => withDB((d) => d.getFirstAsync(sql, params)),
                    withTransactionAsync: async (action: () => Promise<void>) =>
                        withDB((d) => (d.withTransactionAsync ? d.withTransactionAsync(action) : action())),
                });

                const result = await executePilotActivation(
                    supabase,
                    targetLocalPersistence,
                    { ...localNote, is_shared: 1 },
                    userId
                );
                if (result.success) {
                    rpcSuccess = true;
                }
            }

            if (rpcSuccess) {
                const { NoteService } = await import('../../services/noteService');
                await NoteService.setNoteSyncMode(noteId, 'yjs');
                await db.runAsync('UPDATE notes SET is_shared = 1, sync_mode = ? WHERE id = ?', [
                    'yjs',
                    noteId,
                ]);
                const { useNotesStore } = await import('../../store/useNotesStore');
                await useNotesStore.getState().updateNote(noteId, { sync_mode: 'yjs', is_shared: 1 });
                useNotesStore.setState((state) => ({
                    notes: state.notes.map((n) =>
                        n.id === noteId ? { ...n, sync_mode: 'yjs', is_shared: 1 } : n
                    ),
                }));
                return true;
            }

            return false;
        } catch (err) {
            console.warn('[ShareModal] Error al convertir nota a Yjs:', err);
            return false;
        } finally {
            setIsConvertingToYjs(false);
        }
    };

    const preSyncResourceToSupabase = async () => {
        if (!session?.user?.id) return;
        try {
            const { getDB } = await import('../../db');
            const { SyncService } = await import('../../services/syncService');
            const db = await getDB();
            const userId = session.user.id;

            if (targetType === 'event') {
                const localEvent = await db.getFirstAsync<any>('SELECT * FROM events WHERE id = ?', [
                    targetId,
                ]);
                if (localEvent) {
                    const remote = SyncService.localEventToRemote(localEvent, userId);
                    await supabase.from('events').upsert(remote, { onConflict: 'id' });
                }
            } else if (targetType === 'note') {
                const localNote = await db.getFirstAsync<any>('SELECT * FROM notes WHERE id = ?', [
                    targetId,
                ]);
                if (localNote) {
                    await db.runAsync('UPDATE notes SET is_shared = 1 WHERE id = ?', [targetId]);
                    const { useNotesStore } = await import('../../store/useNotesStore');
                    useNotesStore.setState((state) => ({
                        notes: state.notes.map((n) =>
                            n.id === targetId ? { ...n, is_shared: 1 } : n
                        ),
                    }));
                    const remote = SyncService.localNoteToRemote(
                        { ...localNote, is_shared: 1 },
                        userId
                    );
                    await supabase.from('notes').upsert(remote, { onConflict: 'id' });
                }
            } else if (targetType === 'reminder') {
                const localReminder = await db.getFirstAsync<any>(
                    'SELECT * FROM reminders WHERE id = ?',
                    [targetId]
                );
                if (localReminder) {
                    const remote = SyncService.localReminderToRemote(localReminder, userId);
                    await supabase.from('reminders').upsert(remote, { onConflict: 'id' });
                }
            } else if (targetType === 'folder') {
                const localFolder = await db.getFirstAsync<any>('SELECT * FROM folders WHERE id = ?', [
                    targetId,
                ]);
                if (localFolder) {
                    await db.runAsync('UPDATE folders SET is_shared = 1 WHERE id = ?', [targetId]);
                    const { useFoldersStore } = await import('../../store/useFoldersStore');
                    useFoldersStore.setState((state) => ({
                        folders: state.folders.map((f) =>
                            f.id === targetId ? { ...f, is_shared: 1 } : f
                        ),
                    }));
                    const remote = SyncService.localFolderToRemote(
                        { ...localFolder, is_shared: 1 },
                        userId
                    );
                    await supabase.from('folders').upsert(remote, { onConflict: 'id' });

                    const folderNotes = await db.getAllAsync<any>(
                        'SELECT * FROM notes WHERE folder_id = ? AND deleted = 0',
                        [targetId]
                    );
                    if (folderNotes && folderNotes.length > 0) {
                        await db.runAsync(
                            'UPDATE notes SET is_shared = 1 WHERE folder_id = ? AND deleted = 0',
                            [targetId]
                        );
                        const { useNotesStore } = await import('../../store/useNotesStore');
                        useNotesStore.setState((state) => ({
                            notes: state.notes.map((n) =>
                                n.folder_id === targetId ? { ...n, is_shared: 1 } : n
                            ),
                        }));
                        const remoteNotes = folderNotes.map((n) =>
                            SyncService.localNoteToRemote({ ...n, is_shared: 1 }, userId)
                        );
                        await supabase.from('notes').upsert(remoteNotes, { onConflict: 'id' });
                    }
                }
            }
        } catch (preSyncErr) {
            console.warn('[ShareModal] Error al pre-sincronizar en Supabase:', preSyncErr);
        }
    };

    const handleCreateShare = async () => {
        if (!session?.user?.id) {
            toast.warning('Sesión requerida', {
                description: 'Debes iniciar sesión para invitar a otros usuarios.',
            });
            return;
        }

        setGeneratingLink(true);
        try {
            if (targetType === 'note') {
                await ensureNoteYjsMode(targetId);
            }
            await preSyncResourceToSupabase();

            const role = isEvent ? 'viewer' : selectedRole;
            const { invitation, inviteUrl } = await CollaborationService.createInvitation(
                targetType,
                targetId,
                targetTitle,
                role,
                true,
                isEvent ? undefined : { expiresInHours, maxUses }
            );

            setLastInviteUrl(inviteUrl);
            setLastInviteCode(invitation.invite_code);
            Clipboard.setString(inviteUrl);
            setCopiedId('latest');
            setTimeout(() => setCopiedId((prev) => (prev === 'latest' ? null : prev)), 2500);

            if (isEvent) {
                const shareMessage = `📅 Te comparto el evento "${targetTitle}" en Kuraly.\n\n🔑 Código de invitación: ${invitation.invite_code}\n(Pégalo en Kuraly > Unirse con código)\n\n👉 O abre directamente:\n${inviteUrl}`;
                await Share.share({
                    title: `Evento: ${targetTitle}`,
                    message: shareMessage,
                    url: inviteUrl,
                });
            } else {
                await loadAllData();
                await loadActivity();
            }

            void refreshSubscription();
            if (onUpdated) onUpdated();
        } catch (error: any) {
            if (error instanceof CollaborationLimitError) {
                void refreshSubscription();
                openUpgradeModal({
                    feature: 'collaboration',
                    title:
                        error.code === 'SHARED_RESOURCES_LIMIT_EXCEEDED'
                            ? 'Límite de recursos compartidos alcanzado'
                            : 'Límite de colaboradores alcanzado',
                    description: error.message,
                    usageLabel:
                        error.code === 'SHARED_RESOURCES_LIMIT_EXCEEDED' &&
                        subscriptionUsage.collaboration.max_shared_resources !== null
                            ? `${subscriptionUsage.collaboration.active_shared_resources} / ${subscriptionUsage.collaboration.max_shared_resources} recursos compartidos activos`
                            : `${collaborators.length} / ${maxCollaborators} colaboradores`,
                });
                return;
            }
            toast.error(error?.message || 'No se pudo crear la invitación.');
        } finally {
            setGeneratingLink(false);
        }
    };

    const handleNativeShare = async (url: string, code: string) => {
        try {
            const shareMessage = `¡Hola! Te invito a colaborar en "${targetTitle}" en Kuraly.\n\n🔑 Código de invitación: ${code}\n(Pégalo en Kuraly > Unirse con código)\n\n👉 O abre directamente:\n${url}`;
            await Share.share({
                title: `Colaborar en ${targetTitle}`,
                message: shareMessage,
                url,
            });
        } catch (e) {
            console.warn('[ShareModal] Error sharing natively:', e);
        }
    };

    const handleCopyText = (text: string, idKey: string) => {
        Clipboard.setString(text);
        setCopiedId(idKey);
        setTimeout(() => setCopiedId((prev) => (prev === idKey ? null : prev)), 2000);
    };

    const handleRevokeInvitation = (inv: ShareInvitation) => {
        Alert.alert(
            'Revocar enlace',
            `¿Deseas revocar el código ${inv.invite_code}? Quienes no se hayan unido aún no podrán usarlo.`,
            [
                { text: 'Cancelar', style: 'cancel' },
                {
                    text: 'Revocar',
                    style: 'destructive',
                    onPress: async () => {
                        setRevokingInvId(inv.id);
                        try {
                            await CollaborationService.revokeInvitation(inv.id);
                            setActiveInvitations((prev) => prev.filter((item) => item.id !== inv.id));
                            if (lastInviteCode === inv.invite_code) {
                                setLastInviteUrl(null);
                                setLastInviteCode(null);
                            }
                            void refreshSubscription();
                            if (onUpdated) onUpdated();
                        } catch (e: any) {
                            toast.error(e?.message || 'No se pudo revocar el enlace');
                        } finally {
                            setRevokingInvId(null);
                        }
                    },
                },
            ]
        );
    };

    const handleToggleMemberRole = async (member: CollaboratorMember) => {
        if (!actualIsOwner || updatingRoleId) return;
        const newRole: CollabRole = member.role === 'editor' ? 'viewer' : 'editor';
        setUpdatingRoleId(member.collaboration_id);
        try {
            await CollaborationService.updateRole(member.collaboration_id, newRole, {
                targetType,
                targetId,
                memberId: member.member_id,
            });
            setCollaborators((prev) =>
                prev.map((m) =>
                    m.collaboration_id === member.collaboration_id ? { ...m, role: newRole } : m
                )
            );
            if (onUpdated) onUpdated();
        } catch (err: any) {
            console.warn('[ShareModal] Error updating member role:', err);
            toast.error(err?.message || 'No se pudo actualizar el rol del miembro.');
        } finally {
            setUpdatingRoleId(null);
        }
    };

    const handleRevokeMember = (member: CollaboratorMember) => {
        const displayName = member.full_name || member.name || member.email || 'este usuario';
        Alert.alert(
            'Revocar acceso',
            `¿Estás seguro de que deseas eliminar a ${displayName}? Perderá acceso a este elemento.`,
            [
                { text: 'Cancelar', style: 'cancel' },
                {
                    text: 'Revocar',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await CollaborationService.revokeAccess(member.collaboration_id);
                            await loadAllData();
                            void refreshSubscription();
                            if (onUpdated) onUpdated();
                        } catch (e: any) {
                            toast.error(e?.message || 'No se pudo revocar el acceso');
                        }
                    },
                },
            ]
        );
    };

    const handleLeave = () => {
        Alert.alert(
            'Abandonar colaboración',
            '¿Deseas dejar de colaborar en este recurso compartido?',
            [
                { text: 'Cancelar', style: 'cancel' },
                {
                    text: 'Abandonar',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await CollaborationService.leaveCollaboration(targetType, targetId);
                            onClose();
                            if (onUpdated) onUpdated();
                        } catch (e: any) {
                            toast.error(e?.message || 'No se pudo abandonar');
                        }
                    },
                },
            ]
        );
    };

    const handleLeaveEvent = () => {
        Alert.alert(
            'Eliminar de mi calendario',
            '¿Deseas dejar de sincronizar y eliminar este evento compartido de tu calendario?',
            [
                { text: 'Cancelar', style: 'cancel' },
                {
                    text: 'Eliminar',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await CollaborationService.leaveCollaboration(targetType, targetId);
                            onClose();
                            if (onUpdated) onUpdated();
                        } catch (e: any) {
                            toast.error(e?.message || 'No se pudo eliminar el evento');
                        }
                    },
                },
            ]
        );
    };

    const getTargetTypeName = () => {
        switch (targetType) {
            case 'folder':
                return 'Carpeta';
            case 'reminder':
                return 'Recordatorio';
            case 'note':
                return 'Nota';
            case 'event':
                return 'Evento';
            default:
                return 'Elemento';
        }
    };

    const statusLabel = useMemo(() => {
        if (collaborators.length > 0) {
            return `${collaborators.length + 1} personas`;
        }
        if (activeInvitations.length > 0) {
            return 'Con enlace activo';
        }
        return 'Privado';
    }, [collaborators.length, activeInvitations.length]);

    const filteredCollaborators = useMemo(() => {
        const q = memberSearch.trim().toLowerCase();
        if (!q) return collaborators;
        return collaborators.filter((m) => {
            const name = (m.full_name || m.name || '').toLowerCase();
            const email = (m.email || '').toLowerCase();
            return name.includes(q) || email.includes(q);
        });
    }, [collaborators, memberSearch]);

    const getInitials = (name?: string, email?: string) => {
        const raw = (name || email || '?').trim();
        if (!raw) return '?';
        const parts = raw.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return (parts[0][0] + parts[1][0]).toUpperCase();
        }
        return raw.slice(0, 2).toUpperCase();
    };

    const formatExpiration = (expiresAt: string | null) => {
        if (!expiresAt) return 'Sin caducidad';
        const diffMs = new Date(expiresAt).getTime() - Date.now();
        if (diffMs <= 0) return 'Expirado';
        const diffHours = Math.ceil(diffMs / 3600000);
        if (diffHours < 24) return `Expira en ${diffHours}h`;
        const diffDays = Math.ceil(diffHours / 24);
        return `Expira en ${diffDays}d`;
    };

    const parseActivityDetail = (raw?: string | null): NoteChangeDetail | null => {
        if (!raw || typeof raw !== 'string') return null;
        const trimmed = raw.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (parsed && (parsed.type === 'note_diff' || parsed.summary)) {
                    return parsed as NoteChangeDetail;
                }
            } catch {}
        }
        return null;
    };

    const getActivityMeta = (action: CollaborationActivity['action'], diffDetail?: NoteChangeDetail | null) => {
        if (action === 'edited' && diffDetail?.summary) {
            return {
                label: diffDetail.summary,
                color: '#3B82F6',
                icon: <Edit3 size={13} color="#3B82F6" />,
            };
        }
        switch (action) {
            case 'completed':
                return {
                    label: 'Completó',
                    color: semantics.success.primary,
                    icon: <CheckCircle2 size={13} color={semantics.success.primary as any} />,
                };
            case 'edited':
                return {
                    label: 'Editó',
                    color: '#3B82F6',
                    icon: <Edit3 size={13} color="#3B82F6" />,
                };
            case 'added':
                return {
                    label: 'Agregó',
                    color: accent.primary,
                    icon: <PlusCircle size={13} color={accent.primary as any} />,
                };
            case 'deleted':
                return {
                    label: 'Eliminó',
                    color: semantics.critical.primary,
                    icon: <Trash2 size={13} color={semantics.critical.primary as any} />,
                };
            default:
                return {
                    label: 'Actualizó',
                    color: colors.textSecondary,
                    icon: <UserPlus size={13} color={colors.textSecondary as any} />,
                };
        }
    };

    const capacityRatio = Math.min(1, maxCollaborators > 0 ? collaborators.length / maxCollaborators : 0);

    return (
        <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
            <View style={styles.overlay}>
                <VeyraSurface style={[styles.modalCard, { borderColor: colors.borderSubtle }]}>
                    {/* Header */}
                    <View style={[styles.header, { borderBottomColor: colors.borderSubtle }]}>
                        <View style={styles.headerLeft}>
                            <View
                                style={[
                                    styles.headerIconSquircle,
                                    {
                                        backgroundColor: `${accent.primary}15`,
                                        borderColor: `${accent.primary}28`,
                                    },
                                ]}
                            >
                                {targetType === 'note' ? (
                                    <FileText size={20} color={accent.primary as any} strokeWidth={2.2} />
                                ) : targetType === 'folder' ? (
                                    <Folder size={20} color={accent.primary as any} strokeWidth={2.2} />
                                ) : targetType === 'reminder' ? (
                                    <CheckSquare size={20} color={accent.primary as any} strokeWidth={2.2} />
                                ) : (
                                    <Calendar size={20} color={accent.primary as any} strokeWidth={2.2} />
                                )}
                            </View>

                            <View style={styles.headerTitleBox}>
                                <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                                    Compartir {getTargetTypeName()}
                                </Text>
                                <View style={styles.headerSubtitleRow}>
                                    <Text
                                        style={[styles.targetTitleText, { color: colors.textSecondary }]}
                                        numberOfLines={1}
                                    >
                                        {targetTitle || 'Sin título'}
                                    </Text>
                                    <View
                                        style={[
                                            styles.dotSeparator,
                                            { backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.18)' },
                                        ]}
                                    />
                                    <View
                                        style={[
                                            styles.statusPill,
                                            {
                                                backgroundColor:
                                                    collaborators.length > 0 || activeInvitations.length > 0
                                                        ? `${accent.primary}18`
                                                        : isDark
                                                        ? 'rgba(255,255,255,0.08)'
                                                        : 'rgba(0,0,0,0.05)',
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.statusPillText,
                                                {
                                                    color:
                                                        collaborators.length > 0 || activeInvitations.length > 0
                                                            ? accent.primary
                                                            : colors.textMuted,
                                                },
                                            ]}
                                        >
                                            {statusLabel}
                                        </Text>
                                    </View>
                                </View>
                            </View>
                        </View>

                        <TouchableOpacity
                            style={[
                                styles.closeButton,
                                { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)' },
                            ]}
                            onPress={onClose}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                            <X size={16} color={colors.textSecondary as any} strokeWidth={2.4} />
                        </TouchableOpacity>
                    </View>

                    {/* Barra de capacidad (recursos colaborativos) */}
                    {!isEvent && (
                        <View
                            style={[
                                styles.capacityContainer,
                                {
                                    borderBottomColor: colors.borderSubtle,
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)',
                                },
                            ]}
                        >
                            <View style={styles.capacityHeaderRow}>
                                <Text style={[styles.capacityLabel, { color: colors.textSecondary }]}>
                                    Capacidad de colaboradores
                                </Text>
                                <Text
                                    style={[
                                        styles.capacityValue,
                                        { color: isLimitReached ? '#F59E0B' : colors.textPrimary },
                                    ]}
                                >
                                    {`${collaborators.length} / ${maxCollaborators}`}
                                </Text>
                            </View>
                            <View
                                style={[
                                    styles.capacityTrack,
                                    { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)' },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.capacityFill,
                                        {
                                            width: `${Math.round(capacityRatio * 100)}%`,
                                            backgroundColor: isLimitReached ? '#F59E0B' : accent.primary,
                                        },
                                    ]}
                                />
                            </View>
                        </View>
                    )}

                    {/* 3 Pestañas: Enlace | Miembros | Actividad */}
                    {!isEvent && (
                        <View style={[styles.tabBar, { borderBottomColor: colors.borderSubtle }]}>
                            {(['enlace', 'miembros', 'actividad'] as ShareTab[]).map((tabKey) => {
                                const isActive = activeTab === tabKey;
                                const label =
                                    tabKey === 'enlace'
                                        ? 'Enlace'
                                        : tabKey === 'miembros'
                                        ? `Miembros (${collaborators.length + 1})`
                                        : 'Actividad';
                                const IconComp =
                                    tabKey === 'enlace' ? Link2 : tabKey === 'miembros' ? Users : Activity;
                                return (
                                    <TouchableOpacity
                                        key={tabKey}
                                        style={[
                                            styles.tabItem,
                                            isActive && { borderBottomColor: accent.primary, borderBottomWidth: 2 },
                                        ]}
                                        onPress={() => setActiveTab(tabKey)}
                                        activeOpacity={0.75}
                                    >
                                        <IconComp
                                            size={14}
                                            color={(isActive ? accent.primary : colors.textMuted) as any}
                                        />
                                        <Text
                                            style={[
                                                styles.tabText,
                                                { color: isActive ? accent.primary : colors.textSecondary },
                                            ]}
                                        >
                                            {label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}

                    <ScrollView style={styles.scrollBody} showsVerticalScrollIndicator={false}>
                        {isEvent ? (
                            actualIsOwner ? (
                                <View style={styles.eventShareCard}>
                                    <View style={[styles.eventIconWrap, { backgroundColor: accent.primary + '16' }]}>
                                        <Calendar size={24} color={accent.primary as any} />
                                    </View>
                                    <Text style={[styles.eventTitle, { color: colors.textPrimary }]}>
                                        Compartir este evento
                                    </Text>
                                    <Text style={[styles.eventDescription, { color: colors.textSecondary }]}>
                                        Los invitados podrán añadir este evento a su calendario y mantenerse sincronizados.
                                    </Text>
                                    <View style={{ width: '100%', marginTop: 8 }}>
                                        <VeyraButton
                                            label={generatingLink ? 'Preparando enlace...' : 'Compartir evento'}
                                            variant="primary"
                                            loading={generatingLink}
                                            iconLeft={<Share2 size={16} color="#FFFFFF" />}
                                            onPress={handleCreateShare}
                                        />
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.eventShareCard}>
                                    <View style={[styles.eventIconWrap, { backgroundColor: accent.primary + '16' }]}>
                                        <Calendar size={24} color={accent.primary as any} />
                                    </View>
                                    <Text style={[styles.eventTitle, { color: colors.textPrimary }]}>
                                        Evento sincronizado
                                    </Text>
                                    <Text style={[styles.eventDescription, { color: colors.textSecondary }]}>
                                        Este evento se mantiene sincronizado con el calendario del organizador.
                                    </Text>
                                    <TouchableOpacity
                                        style={[styles.minimalLeaveBtn, { borderColor: semantics.critical.primary }]}
                                        onPress={handleLeaveEvent}
                                        activeOpacity={0.7}
                                    >
                                        <Trash2 size={14} color={semantics.critical.primary as any} />
                                        <Text style={[styles.minimalLeaveBtnText, { color: semantics.critical.primary }]}>
                                            Eliminar de mi calendario
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            )
                        ) : activeTab === 'enlace' ? (
                            actualIsOwner ? (
                                <View style={styles.tabContent}>
                                    {!isSubscriptionPro &&
                                        subscriptionUsage.collaboration.max_shared_resources !== null && (
                                            <TouchableOpacity
                                                activeOpacity={0.75}
                                                onPress={() =>
                                                    openUpgradeModal({
                                                        feature: 'collaboration',
                                                        title: 'Colaboración ilimitada con Veyra Pro',
                                                        description:
                                                            'Comparte todos tus recursos sin tope de 5 activos y amplía el límite de colaboradores por elemento.',
                                                        usageLabel: `${subscriptionUsage.collaboration.active_shared_resources} / ${subscriptionUsage.collaboration.max_shared_resources} recursos compartidos`,
                                                    })
                                                }
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 7,
                                                    borderRadius: 8,
                                                    backgroundColor: colors.surfaceElevated,
                                                    marginBottom: 10,
                                                }}
                                            >
                                                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                                                    Recursos compartidos activos
                                                </Text>
                                                <Text
                                                    style={{
                                                        fontSize: 11.5,
                                                        fontWeight: '700',
                                                        color:
                                                            subscriptionUsage.collaboration.active_shared_resources >=
                                                            subscriptionUsage.collaboration.max_shared_resources
                                                                ? '#F59E0B'
                                                                : colors.textPrimary,
                                                    }}
                                                >
                                                    {subscriptionUsage.collaboration.active_shared_resources} /{' '}
                                                    {subscriptionUsage.collaboration.max_shared_resources}
                                                </Text>
                                            </TouchableOpacity>
                                        )}

                                    {/* Selector de Rol */}
                                    <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                                        Rol para invitados
                                    </Text>
                                    <View style={styles.chipRow}>
                                        {(['editor', 'viewer'] as CollabRole[]).map((roleOpt) => {
                                            const active = selectedRole === roleOpt;
                                            return (
                                                <TouchableOpacity
                                                    key={roleOpt}
                                                    style={[
                                                        styles.chipBtn,
                                                        {
                                                            borderColor: active ? accent.primary : colors.borderSubtle,
                                                            backgroundColor: active
                                                                ? `${accent.primary}16`
                                                                : 'transparent',
                                                        },
                                                    ]}
                                                    onPress={() => setSelectedRole(roleOpt)}
                                                    activeOpacity={0.75}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.chipText,
                                                            { color: active ? accent.primary : colors.textPrimary },
                                                        ]}
                                                    >
                                                        {roleOpt === 'editor' ? 'Editor' : 'Lector'}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    {/* Selector de Caducidad */}
                                    <Text style={[styles.sectionLabel, { color: colors.textSecondary, marginTop: 12 }]}>
                                        Caducidad del enlace
                                    </Text>
                                    <View style={styles.chipRow}>
                                        {EXPIRATION_OPTIONS.map((opt) => {
                                            const active = expiresInHours === opt.value;
                                            return (
                                                <TouchableOpacity
                                                    key={String(opt.value)}
                                                    style={[
                                                        styles.chipBtn,
                                                        {
                                                            borderColor: active ? accent.primary : colors.borderSubtle,
                                                            backgroundColor: active
                                                                ? `${accent.primary}16`
                                                                : 'transparent',
                                                        },
                                                    ]}
                                                    onPress={() => setExpiresInHours(opt.value)}
                                                    activeOpacity={0.75}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.chipText,
                                                            { color: active ? accent.primary : colors.textPrimary },
                                                        ]}
                                                    >
                                                        {opt.label}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    {/* Selector de Límite de Usos */}
                                    <Text style={[styles.sectionLabel, { color: colors.textSecondary, marginTop: 12 }]}>
                                        Límite de usos
                                    </Text>
                                    <View style={styles.chipRow}>
                                        {MAX_USES_OPTIONS.map((opt) => {
                                            const active = maxUses === opt.value;
                                            return (
                                                <TouchableOpacity
                                                    key={String(opt.value)}
                                                    style={[
                                                        styles.chipBtn,
                                                        {
                                                            borderColor: active ? accent.primary : colors.borderSubtle,
                                                            backgroundColor: active
                                                                ? `${accent.primary}16`
                                                                : 'transparent',
                                                        },
                                                    ]}
                                                    onPress={() => setMaxUses(opt.value)}
                                                    activeOpacity={0.75}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.chipText,
                                                            { color: active ? accent.primary : colors.textPrimary },
                                                        ]}
                                                    >
                                                        {opt.label}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    {/* Botón Generar Enlace */}
                                    <TouchableOpacity
                                        style={[
                                            styles.primaryShareBtn,
                                            { backgroundColor: accent.primary, marginTop: 14 },
                                            isLimitReached && { opacity: 0.45 },
                                        ]}
                                        onPress={handleCreateShare}
                                        disabled={generatingLink || isConvertingToYjs || isLimitReached}
                                        activeOpacity={0.85}
                                    >
                                        {generatingLink || isConvertingToYjs ? (
                                            <ActivityIndicator size="small" color="#FFFFFF" />
                                        ) : (
                                            <>
                                                <Link2 size={16} color="#FFFFFF" />
                                                <Text style={styles.primaryShareBtnText}>
                                                    Generar y copiar enlace
                                                </Text>
                                            </>
                                        )}
                                    </TouchableOpacity>

                                    {/* Último enlace generado + botón compartir nativo */}
                                    {lastInviteUrl && lastInviteCode && (
                                        <View
                                            style={[
                                                styles.generatedCard,
                                                {
                                                    borderColor: `${accent.primary}45`,
                                                    backgroundColor: `${accent.primary}10`,
                                                },
                                            ]}
                                        >
                                            <View style={styles.generatedTopRow}>
                                                <Text
                                                    style={[styles.generatedCodeText, { color: accent.primary }]}
                                                    numberOfLines={1}
                                                >
                                                    {copiedId === 'latest'
                                                        ? `¡Enlace copiado! (${lastInviteCode})`
                                                        : `Código: ${lastInviteCode}`}
                                                </Text>
                                                <View style={styles.generatedActionsRow}>
                                                    <TouchableOpacity
                                                        style={[
                                                            styles.smallIconBtn,
                                                            { backgroundColor: `${accent.primary}20` },
                                                        ]}
                                                        onPress={() => handleCopyText(lastInviteUrl, 'latest')}
                                                    >
                                                        {copiedId === 'latest' ? (
                                                            <Check size={14} color={accent.primary as any} />
                                                        ) : (
                                                            <Copy size={14} color={accent.primary as any} />
                                                        )}
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        style={[
                                                            styles.smallShareBtn,
                                                            { backgroundColor: accent.primary },
                                                        ]}
                                                        onPress={() =>
                                                            handleNativeShare(lastInviteUrl, lastInviteCode)
                                                        }
                                                    >
                                                        <Share2 size={13} color="#FFFFFF" />
                                                        <Text style={styles.smallShareBtnText}>Compartir</Text>
                                                    </TouchableOpacity>
                                                </View>
                                            </View>
                                        </View>
                                    )}

                                    {/* Listado de enlaces activos */}
                                    <View style={styles.activeLinksSection}>
                                        <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                                            Enlaces activos ({activeInvitations.length})
                                        </Text>
                                        {loading ? (
                                            <ActivityIndicator
                                                size="small"
                                                color={accent.primary}
                                                style={{ marginVertical: 12 }}
                                            />
                                        ) : activeInvitations.length === 0 ? (
                                            <Text style={[styles.emptyHint, { color: colors.textMuted }]}>
                                                No hay enlaces de invitación activos.
                                            </Text>
                                        ) : (
                                            activeInvitations.map((inv) => {
                                                const invUrl = `${APP_CONFIG.baseUrl}/join?code=${inv.invite_code}`;
                                                const usesText = `${inv.uses_count ?? 0}/${inv.max_uses ?? '∞'} usos`;
                                                return (
                                                    <View
                                                        key={inv.id}
                                                        style={[
                                                            styles.invCard,
                                                            {
                                                                borderColor: colors.borderSubtle,
                                                                backgroundColor: isDark
                                                                    ? 'rgba(255,255,255,0.03)'
                                                                    : 'rgba(0,0,0,0.02)',
                                                            },
                                                        ]}
                                                    >
                                                        <View style={styles.invInfoCol}>
                                                            <View style={styles.invTopRow}>
                                                                <Text
                                                                    style={[styles.invCode, { color: colors.textPrimary }]}
                                                                >
                                                                    {inv.invite_code}
                                                                </Text>
                                                                <View
                                                                    style={[
                                                                        styles.invRolePill,
                                                                        { backgroundColor: `${accent.primary}18` },
                                                                    ]}
                                                                >
                                                                    <Text
                                                                        style={[
                                                                            styles.invRoleText,
                                                                            { color: accent.primary },
                                                                        ]}
                                                                    >
                                                                        {inv.role === 'editor' ? 'Editor' : 'Lector'}
                                                                    </Text>
                                                                </View>
                                                            </View>
                                                            <View style={styles.invMetaRow}>
                                                                <Clock size={11} color={colors.textMuted as any} />
                                                                <Text
                                                                    style={[
                                                                        styles.invMetaText,
                                                                        { color: colors.textSecondary },
                                                                    ]}
                                                                >
                                                                    {`${formatExpiration(inv.expires_at)} · ${usesText}`}
                                                                </Text>
                                                            </View>
                                                        </View>
                                                        <View style={styles.invActions}>
                                                            <TouchableOpacity
                                                                style={[
                                                                    styles.smallIconBtn,
                                                                    {
                                                                        backgroundColor: isDark
                                                                            ? 'rgba(255,255,255,0.08)'
                                                                            : 'rgba(0,0,0,0.05)',
                                                                    },
                                                                ]}
                                                                onPress={() => handleCopyText(invUrl, inv.id)}
                                                            >
                                                                {copiedId === inv.id ? (
                                                                    <Check size={14} color={accent.primary as any} />
                                                                ) : (
                                                                    <Copy size={14} color={colors.textSecondary as any} />
                                                                )}
                                                            </TouchableOpacity>
                                                            <TouchableOpacity
                                                                style={[
                                                                    styles.smallIconBtn,
                                                                    { backgroundColor: `${semantics.critical.primary}15` },
                                                                ]}
                                                                onPress={() => handleRevokeInvitation(inv)}
                                                                disabled={revokingInvId === inv.id}
                                                            >
                                                                {revokingInvId === inv.id ? (
                                                                    <ActivityIndicator
                                                                        size="small"
                                                                        color={semantics.critical.primary}
                                                                    />
                                                                ) : (
                                                                    <Trash2
                                                                        size={14}
                                                                        color={semantics.critical.primary as any}
                                                                    />
                                                                )}
                                                            </TouchableOpacity>
                                                        </View>
                                                    </View>
                                                );
                                            })
                                        )}
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.emptyBox}>
                                    <Shield size={26} color={colors.textMuted as any} />
                                    <Text style={[styles.emptyHint, { color: colors.textSecondary, textAlign: 'center' }]}>
                                        Solo el propietario puede generar o revocar enlaces de invitación.
                                    </Text>
                                </View>
                            )
                        ) : activeTab === 'miembros' ? (
                            <View style={styles.tabContent}>
                                {/* Tarjeta del Propietario */}
                                <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                                    Propietario
                                </Text>
                                <View
                                    style={[
                                        styles.memberCard,
                                        {
                                            borderColor: `${accent.primary}35`,
                                            backgroundColor: `${accent.primary}0B`,
                                        },
                                    ]}
                                >
                                    <View style={[styles.avatarCircle, { backgroundColor: accent.primary }]}>
                                        <Text style={styles.avatarText}>
                                            {getInitials(ownerInfo?.name, ownerInfo?.email)}
                                        </Text>
                                    </View>
                                    <View style={styles.memberInfo}>
                                        <Text style={[styles.memberName, { color: colors.textPrimary }]} numberOfLines={1}>
                                            {ownerInfo?.name || 'Propietario'}
                                        </Text>
                                        {ownerInfo?.email ? (
                                            <Text
                                                style={[styles.memberSub, { color: colors.textSecondary }]}
                                                numberOfLines={1}
                                            >
                                                {ownerInfo.email}
                                            </Text>
                                        ) : null}
                                    </View>
                                    <View style={[styles.ownerBadge, { backgroundColor: `${accent.primary}20` }]}>
                                        <Crown size={11} color={accent.primary as any} />
                                        <Text style={[styles.ownerBadgeText, { color: accent.primary }]}>Dueño</Text>
                                    </View>
                                </View>

                                {/* Buscador de colaboradores */}
                                {collaborators.length > 0 && (
                                    <View
                                        style={[
                                            styles.searchBox,
                                            {
                                                borderColor: colors.borderSubtle,
                                                backgroundColor: isDark
                                                    ? 'rgba(255,255,255,0.04)'
                                                    : 'rgba(0,0,0,0.03)',
                                            },
                                        ]}
                                    >
                                        <Search size={14} color={colors.textMuted as any} />
                                        <TextInput
                                            style={[styles.searchInput, { color: colors.textPrimary }]}
                                            placeholder="Buscar por nombre o email..."
                                            placeholderTextColor={colors.textMuted}
                                            value={memberSearch}
                                            onChangeText={setMemberSearch}
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                        />
                                        {memberSearch.length > 0 && (
                                            <TouchableOpacity onPress={() => setMemberSearch('')}>
                                                <X size={14} color={colors.textMuted as any} />
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                )}

                                {/* Lista de colaboradores */}
                                <Text style={[styles.sectionLabel, { color: colors.textSecondary, marginTop: 12 }]}>
                                    Colaboradores ({collaborators.length})
                                </Text>
                                {loading ? (
                                    <ActivityIndicator
                                        size="small"
                                        color={accent.primary}
                                        style={{ marginVertical: 14 }}
                                    />
                                ) : filteredCollaborators.length === 0 ? (
                                    <Text style={[styles.emptyHint, { color: colors.textMuted }]}>
                                        {collaborators.length === 0
                                            ? 'Aún no hay otros colaboradores.'
                                            : 'Ningún colaborador coincide con tu búsqueda.'}
                                    </Text>
                                ) : (
                                    filteredCollaborators.map((member) => {
                                        const displayName =
                                            member.full_name || member.name || member.email || 'Colaborador';
                                        const isUpdating = updatingRoleId === member.collaboration_id;
                                        return (
                                            <View
                                                key={member.collaboration_id}
                                                style={[
                                                    styles.memberCard,
                                                    {
                                                        borderColor: colors.borderSubtle,
                                                        backgroundColor: isDark
                                                            ? 'rgba(255,255,255,0.03)'
                                                            : 'rgba(0,0,0,0.02)',
                                                    },
                                                ]}
                                            >
                                                <View
                                                    style={[
                                                        styles.avatarCircle,
                                                        {
                                                            backgroundColor: isDark
                                                                ? 'rgba(255,255,255,0.12)'
                                                                : 'rgba(0,0,0,0.1)',
                                                        },
                                                    ]}
                                                >
                                                    <Text style={[styles.avatarText, { color: colors.textPrimary }]}>
                                                        {getInitials(member.full_name || member.name, member.email)}
                                                    </Text>
                                                </View>
                                                <View style={styles.memberInfo}>
                                                    <Text
                                                        style={[styles.memberName, { color: colors.textPrimary }]}
                                                        numberOfLines={1}
                                                    >
                                                        {displayName}
                                                    </Text>
                                                    {member.email && member.email !== displayName ? (
                                                        <Text
                                                            style={[styles.memberSub, { color: colors.textSecondary }]}
                                                            numberOfLines={1}
                                                        >
                                                            {member.email}
                                                        </Text>
                                                    ) : null}
                                                </View>

                                                <TouchableOpacity
                                                    style={[
                                                        styles.memberRoleBadge,
                                                        {
                                                            borderColor:
                                                                member.role === 'editor'
                                                                    ? `${accent.primary}45`
                                                                    : colors.borderSubtle,
                                                            backgroundColor:
                                                                member.role === 'editor'
                                                                    ? `${accent.primary}15`
                                                                    : 'transparent',
                                                        },
                                                    ]}
                                                    onPress={() => handleToggleMemberRole(member)}
                                                    disabled={!actualIsOwner || isUpdating}
                                                    activeOpacity={0.7}
                                                >
                                                    {isUpdating ? (
                                                        <ActivityIndicator size="small" color={accent.primary} />
                                                    ) : (
                                                        <Text
                                                            style={[
                                                                styles.memberRoleBadgeText,
                                                                {
                                                                    color:
                                                                        member.role === 'editor'
                                                                            ? accent.primary
                                                                            : colors.textSecondary,
                                                                },
                                                            ]}
                                                        >
                                                            {member.role === 'editor' ? 'Editor' : 'Lector'}
                                                        </Text>
                                                    )}
                                                </TouchableOpacity>

                                                {actualIsOwner && (
                                                    <TouchableOpacity
                                                        style={styles.revokeBtn}
                                                        onPress={() => handleRevokeMember(member)}
                                                    >
                                                        <Trash2
                                                            size={15}
                                                            color={semantics.critical.primary as any}
                                                        />
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        );
                                    })
                                )}

                                {/* Botón Abandonar si no es propietario */}
                                {!actualIsOwner && (
                                    <TouchableOpacity
                                        style={[
                                            styles.leaveBtn,
                                            {
                                                borderColor: semantics.critical.primary,
                                                backgroundColor: `${semantics.critical.primary}10`,
                                            },
                                        ]}
                                        onPress={handleLeave}
                                        activeOpacity={0.75}
                                    >
                                        <LogOut size={15} color={semantics.critical.primary as any} />
                                        <Text style={[styles.leaveBtnText, { color: semantics.critical.primary }]}>
                                            Abandonar colaboración
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        ) : (
                            /* Pestaña Actividad */
                            <View style={styles.tabContent}>
                                <View style={styles.activityHeaderRow}>
                                    <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                                        Historial reciente
                                    </Text>
                                    <TouchableOpacity
                                        onPress={loadActivity}
                                        disabled={loadingActivity}
                                        style={styles.refreshBtn}
                                    >
                                        <RefreshCw size={13} color={accent.primary as any} />
                                        <Text style={[styles.refreshText, { color: accent.primary }]}>
                                            Actualizar
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {loadingActivity ? (
                                    <ActivityIndicator
                                        size="small"
                                        color={accent.primary}
                                        style={{ marginVertical: 20 }}
                                    />
                                ) : activities.length === 0 ? (
                                    <View style={styles.emptyBox}>
                                        <Clock size={26} color={colors.textMuted as any} />
                                        <Text style={[styles.emptyHint, { color: colors.textSecondary }]}>
                                            Aún no hay actividad registrada.
                                        </Text>
                                    </View>
                                ) : (
                                    activities.map((item) => {
                                        const diff = parseActivityDetail(item.details);
                                        const meta = getActivityMeta(item.action, diff);
                                        return (
                                            <View
                                                key={item.id}
                                                style={[
                                                    styles.activityRow,
                                                    { borderBottomColor: colors.borderSubtle },
                                                ]}
                                            >
                                                <View
                                                    style={[
                                                        styles.activityIconWrap,
                                                        { backgroundColor: `${meta.color}18` },
                                                    ]}
                                                >
                                                    {meta.icon}
                                                </View>
                                                <View style={styles.activityTextCol}>
                                                    <Text
                                                        style={[styles.activityTitle, { color: colors.textPrimary }]}
                                                        numberOfLines={2}
                                                    >
                                                        <Text style={{ fontWeight: '700' }}>
                                                            {item.actor_name || 'Usuario'}
                                                        </Text>{' '}
                                                        {diff ? meta.label : `${meta.label.toLowerCase()} ${item.item_title || ''}`}
                                                    </Text>
                                                    {!diff && item.details ? (
                                                        <Text
                                                            style={[
                                                                styles.activityDetail,
                                                                { color: colors.textSecondary },
                                                            ]}
                                                            numberOfLines={2}
                                                        >
                                                            {item.details}
                                                        </Text>
                                                    ) : null}
                                                    <Text style={[styles.activityTime, { color: colors.textMuted }]}>
                                                        {formatDistanceToNow(new Date(item.created_at), {
                                                            addSuffix: true,
                                                            locale: dateLocale,
                                                        })}
                                                    </Text>
                                                </View>
                                            </View>
                                        );
                                    })
                                )}
                            </View>
                        )}
                    </ScrollView>
                </VeyraSurface>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.55)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 16,
    },
    modalCard: {
        width: '100%',
        maxWidth: 440,
        maxHeight: '86%',
        borderRadius: 22,
        borderWidth: 1,
        overflow: 'hidden',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        gap: 11,
        marginRight: 8,
    },
    headerIconSquircle: {
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitleBox: {
        flex: 1,
    },
    headerTitle: {
        fontSize: 16,
        fontWeight: '700',
    },
    headerSubtitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 2,
        gap: 6,
    },
    targetTitleText: {
        fontSize: 12,
        maxWidth: 150,
    },
    dotSeparator: {
        width: 3,
        height: 3,
        borderRadius: 1.5,
    },
    statusPill: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
    },
    statusPillText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    closeButton: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
    },
    capacityContainer: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    capacityHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 6,
    },
    capacityLabel: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    capacityValue: {
        fontSize: 11.5,
        fontWeight: '700',
    },
    capacityTrack: {
        height: 5,
        borderRadius: 999,
        overflow: 'hidden',
    },
    capacityFill: {
        height: '100%',
        borderRadius: 999,
    },
    tabBar: {
        flexDirection: 'row',
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    tabItem: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        paddingVertical: 11,
    },
    tabText: {
        fontSize: 12.5,
        fontWeight: '600',
    },
    scrollBody: {
        maxHeight: 460,
    },
    tabContent: {
        padding: 16,
    },
    sectionLabel: {
        fontSize: 11.5,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.4,
        marginBottom: 7,
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 7,
    },
    chipBtn: {
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 9,
        borderWidth: 1,
    },
    chipText: {
        fontSize: 12,
        fontWeight: '600',
    },
    primaryShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        borderRadius: 12,
    },
    primaryShareBtnText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
    },
    generatedCard: {
        marginTop: 12,
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    generatedTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    generatedCodeText: {
        flex: 1,
        fontSize: 12.5,
        fontWeight: '700',
    },
    generatedActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    smallIconBtn: {
        width: 30,
        height: 30,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    smallShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        height: 30,
        borderRadius: 8,
    },
    smallShareBtnText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    activeLinksSection: {
        marginTop: 18,
    },
    invCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
    },
    invInfoCol: {
        flex: 1,
        marginRight: 8,
    },
    invTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        marginBottom: 4,
    },
    invCode: {
        fontSize: 13.5,
        fontWeight: '700',
        letterSpacing: 0.4,
    },
    invRolePill: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
    },
    invRoleText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    invMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    invMetaText: {
        fontSize: 11.5,
    },
    invActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    memberCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
    },
    avatarCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    avatarText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    memberInfo: {
        flex: 1,
        marginRight: 8,
    },
    memberName: {
        fontSize: 13.5,
        fontWeight: '600',
    },
    memberSub: {
        fontSize: 11,
        marginTop: 1,
    },
    ownerBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    ownerBadgeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 10,
        height: 38,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 6,
    },
    searchInput: {
        flex: 1,
        fontSize: 13,
        paddingVertical: 0,
    },
    memberRoleBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    memberRoleBadgeText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    revokeBtn: {
        padding: 6,
        marginLeft: 4,
    },
    leaveBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 7,
        marginTop: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    leaveBtnText: {
        fontSize: 13,
        fontWeight: '700',
    },
    activityHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    refreshBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    refreshText: {
        fontSize: 12,
        fontWeight: '600',
    },
    activityRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    activityIconWrap: {
        width: 28,
        height: 28,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 2,
    },
    activityTextCol: {
        flex: 1,
    },
    activityTitle: {
        fontSize: 13,
        lineHeight: 18,
    },
    activityDetail: {
        fontSize: 12,
        marginTop: 2,
    },
    activityTime: {
        fontSize: 11,
        marginTop: 3,
    },
    emptyBox: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 28,
        gap: 8,
    },
    emptyHint: {
        fontSize: 12.5,
        paddingVertical: 6,
    },
    eventShareCard: {
        alignItems: 'center',
        paddingVertical: 18,
        paddingHorizontal: 16,
    },
    eventIconWrap: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    eventTitle: {
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 6,
        textAlign: 'center',
    },
    eventDescription: {
        fontSize: 13,
        lineHeight: 18,
        textAlign: 'center',
        marginBottom: 16,
    },
    minimalLeaveBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 12,
        borderWidth: 1,
    },
    minimalLeaveBtnText: {
        fontSize: 12,
        fontWeight: '600',
    },
});
