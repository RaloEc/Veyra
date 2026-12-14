import React, { useRef, useImperativeHandle, forwardRef, useCallback, useEffect } from 'react';
import { View, StyleSheet, Platform, Alert, useWindowDimensions } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { getTiptapHtml } from './editor-web/htmlTemplate';
import { diagLog } from './diagLog';
import { supabase } from '../lib/supabase';
import { resolveAttachmentUri } from '../services/attachmentUriResolver';
import { getClientTimezone, useSubscriptionStore } from '../store/useSubscriptionStore';
import { toast } from '../lib/toast';

export interface VeyraTiptapEditorRef {
    applyRemoteUpdate: (base64Update: string, origin?: string) => void;
    applyRemoteAwareness: (base64Awareness: string, senderClientId?: string) => void;
    requestSyncStep1: () => void;
    handleSyncStep1: (base64RemoteSv: string, correlationId?: string, isReturnHandshake?: boolean) => void;
    removePeer: (remoteClientId?: number | string) => void;
    touchPeer: (remoteClientId?: number | string) => void;
    broadcastAwareness: () => void;
    destroyAwareness: () => void;
    restoreAwareness: () => void;
    setUser: (name: string, color: string, isEditing?: boolean, userId?: string) => void;
    setEditing: (isEditing: boolean) => void;
    toggleBold: () => void;
    toggleItalic: () => void;
    toggleUnderline: () => void;
    toggleStrike: () => void;
    setHeading: (level: number) => void;
    toggleBlockquote: () => void;
    toggleBulletList: () => void;
    toggleOrderedList: () => void;
    toggleTaskList: () => void;
    setAlign: (align: 'left' | 'center' | 'right' | 'justify') => void;
    setColor: (color: string) => void;
    setHighlight: (color: string) => void;
    setFont: (fontFamily: string) => void;
    setFontSize: (fontSize: string) => void;
    applyTextCase?: (mode: 'sentence' | 'lower' | 'upper' | 'title' | 'toggle') => void;
    increaseFontSize: () => void;
    decreaseFontSize: () => void;
    insertTable?: (rows?: number, cols?: number) => void;
    addRowAfter?: () => void;
    addRowBefore?: () => void;
    deleteRow?: () => void;
    addColumnAfter?: () => void;
    addColumnBefore?: () => void;
    deleteColumn?: () => void;
    mergeCells?: () => void;
    splitCell?: () => void;
    deleteTable?: () => void;
    toggleHeaderRow?: () => void;
    setCellColor?: (color: string) => void;
    setTableAlign?: (align: 'left' | 'center' | 'right') => void;
    applyTableFormula?: (presetId: string, snippet: string) => void;
    applyTableNumberFormat?: (config: { format: string; decimals?: number | null; currencySymbol?: string | null }) => void;
    adjustTableDecimals?: (delta: 1 | -1) => void;
    commitTableFormula?: () => void;
    cancelTableFormula?: () => void;
    openSlashMenu?: () => void;
    unsetFormat: () => void;
    undo: () => void;
    redo: () => void;
    insertImage: (url: string) => void;
    replaceImageSrc: (oldLocalUri: string, newRemoteUrl: string) => void;
    setImageSize: (percentage: number) => void;
    deleteImage: () => void;
    setImageAlign: (align: 'left' | 'center' | 'right') => void;
    setImageWrap: (wrap: 'inline' | 'behind' | 'front') => void;
    toggleImagePosMode: () => void;
    stepImageZOrder: (delta: 1 | -1) => void;
    resetImagePos: () => void;
    setImageCaption: (caption: string) => void;
    toggleCaption: () => void;
    setYoutubeSize: (percentage: number) => void;
    setYoutubeAlign: (align: 'left' | 'center' | 'right') => void;
    playYoutube: () => void;
    deleteYoutube: () => void;
    toggleYoutubeEmbed: () => void;
    injectJS: (code: string) => void;
    setPageId: (pageId: string) => void;
    setPageFormat?: (format: 'infinite' | 'a4', fromRemoteOrInit?: boolean) => void;
    setA4HeaderFooterConfig?: (config: any, fromRemoteOrInit?: boolean, noteTitle?: string, authorName?: string) => void;
    setNoteMetaContext?: (noteTitle: string, authorName: string) => void;
    scrollToA4Sheet?: (sheetIndex: number) => void;
    setA4Zoom?: (mode: 'fit' | 'zoom_in' | '100' | 'reset', explicitWidth?: number) => void;
    setCursorVisible: (visible: boolean) => void;
    getPreviewFromWebView: () => Promise<string>;
    getCurrentHtml: () => Promise<string>;
    getAllPagesHtml?: () => Promise<Array<{ id: string; content: string }>>;
    getA4ExportHtml?: (title?: string) => Promise<string>;
    setTheme: (theme: 'dark' | 'light' | 'amoled') => void;
    setNotePaperMode?: (mode: 'auto' | 'light') => void;
    focus: () => void;
    copy: (text?: string) => void;
    restoreSelection: () => void;
    pasteText: (text: string) => void;
    sendAction: (action: string, type?: string, data?: any) => void;
    registerToolbar: (listener: (items: any[]) => void) => void;
    flashSearchMatch?: (term: string) => void;
}

export interface EditorToolbarState {
    canUndo: boolean;
    canRedo: boolean;
    isBold: boolean;
    isItalic: boolean;
    isUnderline: boolean;
    isStrike: boolean;
    isH1: boolean;
    isH2: boolean;
    isBlockquote: boolean;
    isBulletList: boolean;
    isOrderedList: boolean;
    isTaskList: boolean;
    textAlign: 'left' | 'center' | 'right' | 'justify';
    textColor: string | null;
    highlightColor: string | null;
    fontFamily: string | null;
    fontSize: string | null;
    isTable?: boolean;
    canMergeCells?: boolean;
    canSplitCell?: boolean;
    tableAlign?: 'left' | 'center' | 'right';
    numberFormat?: string;
    cellFormula?: string | null;
    stats?: {
        words: number;
        characters: number;
        readingTimeMinutes: number;
    };
}

interface VeyraTiptapYjsEditorProps {
    isDark?: boolean;
    isAmoled?: boolean;
    accentColor?: string;
    userId?: string;
    userName?: string;
    userColor?: string;
    activePageId?: string;
    isEditing?: boolean;
    onYjsUpdate?: (base64Update: string) => void;
    onAwarenessUpdate?: (base64Awareness: string) => void;
    onSyncStep1?: (base64Sv: string, correlationId?: string | null, isReturnHandshake?: boolean) => void;
    onSyncStep2?: (base64Update: string, correlationId?: string | null) => void;
    onToolbarStateChange?: (state: EditorToolbarState) => void;
    onYjsLog?: (log: any) => void;
    onApplyUpdateAck?: (success: boolean) => void;
    onReady?: () => void;
    onAwarenessPeersChanged?: (peers: Array<{ clientId: number; userId?: string | null; name: string; color: string; hasCursor: boolean; isEditing?: boolean }>) => void;
    onPreviewUpdate?: (preview: string, origin?: string) => void;
    onActivitySnippet?: (snippet: string) => void;
    onActivitySnippetHtml?: (snippetHtml: string) => void;
    onContentRendered?: () => void;
    onImageClicked?: (
        url: string,
        rect?: { x: number; y: number; width: number; height: number; top?: number; bottom?: number; left?: number; right?: number },
        attrs?: {
            width?: number | null;
            caption?: string | null;
            textAlign?: string | null;
            wrap?: 'inline' | 'square' | 'tight' | 'through' | 'topBottom' | 'behind' | 'front';
            float?: 'left' | 'right';
            posMode?: 'paragraph' | 'page';
            offsetX?: number;
            offsetY?: number;
            zOrder?: number;
        }
    ) => void;
    onImageDismissed?: () => void;
    onYoutubeClicked?: (videoId: string, rect?: { x: number; y: number; width: number; height: number; top?: number; bottom?: number; left?: number; right?: number }, attrs?: { width?: number | null; textAlign?: string | null; embed?: boolean }) => void;
    onYoutubeDismissed?: () => void;
    onTextSelected?: (data: { hasText: boolean; rect?: { x: number; y: number; width: number; height: number }; text?: string; from?: number; to?: number; cursorOnly?: boolean }) => void;
    showSkeleton?: boolean;
    pageFormat?: 'infinite' | 'a4';
    notePaperMode?: 'auto' | 'light';
    a4HeaderFooterConfig?: any;
    noteTitle?: string;
    onTitleChanged?: (title: string) => void;
    onPageFormatChanged?: (format: 'infinite' | 'a4') => void;
    onA4HeaderFooterChanged?: (config: any) => void;
    onA4HeaderFooterTap?: (kind: 'header' | 'footer', pageNumber: number) => void;
    onA4SheetsUpdated?: (sheets: Array<{ index: number; title: string; snippet: string; wordCount: number }>, totalSheets: number) => void;
    onA4ActiveSheetChanged?: (activeSheetIndex: number) => void;
    onA4ZoomChanged?: (percent: number, isZoomed: boolean) => void;
}

export const VeyraTiptapYjsEditor = forwardRef<VeyraTiptapEditorRef, VeyraTiptapYjsEditorProps>(
    (
        {
            isDark = true,
            isAmoled = false,
            accentColor = '#8B5CF6',
            userId,
            userName = 'Usuario Móvil',
            userColor = '#8B5CF6',
            activePageId,
            pageFormat = 'infinite',
            notePaperMode = 'auto',
            a4HeaderFooterConfig,
            noteTitle = '',
            isEditing = false,
            onYjsUpdate,
            onAwarenessUpdate,
            onSyncStep1,
            onSyncStep2,
            onToolbarStateChange,
            onYjsLog,
            onApplyUpdateAck,
            onReady,
            onAwarenessPeersChanged,
            onPreviewUpdate,
            onActivitySnippet,
            onActivitySnippetHtml,
            onContentRendered,
            onImageClicked,
            onImageDismissed,
            onYoutubeClicked,
            onYoutubeDismissed,
            onTextSelected,
            onTitleChanged,
            onPageFormatChanged,
            onA4HeaderFooterChanged,
            onA4HeaderFooterTap,
            onA4SheetsUpdated,
            onA4ActiveSheetChanged,
            onA4ZoomChanged,
        },
        ref
    ) => {
        const { width: windowWidth } = useWindowDimensions();
        const webViewRef = useRef<WebView>(null);
        const initialPageIdRef = useRef(activePageId);
        const initialIsDarkRef = useRef(isDark);
        const initialIsAmoledRef = useRef(isAmoled);
        const isEditingRef = useRef(isEditing);
        const userIdRef = useRef(userId);
        initialIsDarkRef.current = isDark;
        initialIsAmoledRef.current = isAmoled;
        isEditingRef.current = isEditing;
        userIdRef.current = userId;
        const initialPageFormatRef = useRef(pageFormat);
        const initialNotePaperModeRef = useRef(notePaperMode);
        const previewCallbacksRef = useRef<Array<(preview: string) => void>>([]);
        const htmlCallbacksRef = useRef<Array<(html: string) => void>>([]);
        const allPagesHtmlCallbacksRef = useRef<Array<(pages: Array<{ id: string; content: string }>) => void>>([]);
        const a4ExportHtmlCallbacksRef = useRef<Array<(html: string) => void>>([]);
        const toolbarListenersRef = useRef<Array<(items: any[]) => void>>([]);
        const html = React.useMemo(
            () =>
                getTiptapHtml({
                    isDark: initialIsDarkRef.current,
                    isAmoled: initialIsAmoledRef.current,
                    accentColor,
                    activePageId: initialPageIdRef.current,
                    pageFormat: initialPageFormatRef.current,
                    notePaperMode: initialNotePaperModeRef.current,
                }),
            [accentColor]
        );

        const executeInWebView = useCallback((code: string) => {
            if (webViewRef.current) {
                webViewRef.current.injectJavaScript(`${code}; true;`);
            }
        }, []);

        const noteTitleRef = useRef(noteTitle);
        noteTitleRef.current = noteTitle;
        const userNameRef = useRef(userName);
        userNameRef.current = userName;

        useEffect(() => {
            if (pageFormat) {
                executeInWebView(`try { if (window.veyraSetPageFormat) window.veyraSetPageFormat('${pageFormat}', true); } catch (e) {}`);
            }
        }, [pageFormat, executeInWebView]);

        useEffect(() => {
            executeInWebView(`try { if (window.veyraSetNoteMetaContext) window.veyraSetNoteMetaContext(${JSON.stringify(noteTitle || '')}, ${JSON.stringify(userName || '')}); } catch (e) {}`);
        }, [noteTitle, userName, executeInWebView]);

        useEffect(() => {
            if (a4HeaderFooterConfig) {
                executeInWebView(`try { if (window.veyraSetA4HeaderFooterConfig) window.veyraSetA4HeaderFooterConfig(${JSON.stringify(a4HeaderFooterConfig)}, true, ${JSON.stringify(noteTitleRef.current || '')}, ${JSON.stringify(userNameRef.current || '')}); } catch (e) {}`);
            }
        }, [a4HeaderFooterConfig, executeInWebView]);

        const sendAction = useCallback((action: string, _type?: string, data?: any) => {
            switch (action) {
                case 'bold':
                    executeInWebView('window.veyraToggleBold && window.veyraToggleBold()');
                    break;
                case 'italic':
                    executeInWebView('window.veyraToggleItalic && window.veyraToggleItalic()');
                    break;
                case 'underline':
                    executeInWebView('window.veyraToggleUnderline && window.veyraToggleUnderline()');
                    break;
                case 'strikeThrough':
                    executeInWebView('window.veyraToggleStrike && window.veyraToggleStrike()');
                    break;
                case 'heading1':
                    executeInWebView('window.veyraSetHeading && window.veyraSetHeading(1)');
                    break;
                case 'heading2':
                    executeInWebView('window.veyraSetHeading && window.veyraSetHeading(2)');
                    break;
                case 'setParagraph':
                    executeInWebView('window.veyraSetHeading && window.veyraSetHeading(0)');
                    break;
                case 'blockquote':
                case 'quote':
                case 'cita':
                    executeInWebView('window.veyraToggleBlockquote && window.veyraToggleBlockquote()');
                    break;
                case 'unorderedList':
                    executeInWebView('window.veyraToggleBulletList && window.veyraToggleBulletList()');
                    break;
                case 'orderedList':
                    executeInWebView('window.veyraToggleOrderedList && window.veyraToggleOrderedList()');
                    break;
                case 'checkboxList':
                    executeInWebView('window.veyraToggleTaskList && window.veyraToggleTaskList()');
                    break;
                case 'justifyLeft':
                    executeInWebView('window.veyraSetAlign && window.veyraSetAlign("left")');
                    break;
                case 'justifyCenter':
                    executeInWebView('window.veyraSetAlign && window.veyraSetAlign("center")');
                    break;
                case 'justifyRight':
                    executeInWebView('window.veyraSetAlign && window.veyraSetAlign("right")');
                    break;
                case 'justifyFull':
                    executeInWebView('window.veyraSetAlign && window.veyraSetAlign("justify")');
                    break;
                case 'foreColor':
                    executeInWebView(`window.veyraSetColor && window.veyraSetColor(${JSON.stringify(data)})`);
                    break;
                case 'hiliteColor':
                    executeInWebView(`window.veyraSetHighlight && window.veyraSetHighlight(${JSON.stringify(data)})`);
                    break;
                case 'setFontSize':
                    executeInWebView(`window.veyraSetFontSize && window.veyraSetFontSize(${JSON.stringify(data)})`);
                    break;
                case 'increaseFontSize':
                    executeInWebView('window.veyraIncreaseFontSize && window.veyraIncreaseFontSize()');
                    break;
                case 'decreaseFontSize':
                    executeInWebView('window.veyraDecreaseFontSize && window.veyraDecreaseFontSize()');
                    break;
                case 'removeFormat':
                    executeInWebView('window.veyraUnsetFormat && window.veyraUnsetFormat()');
                    break;
                case 'insertTable':
                    executeInWebView(`window.veyraInsertTable && window.veyraInsertTable(${Number(data?.rows || 3)}, ${Number(data?.cols || 3)})`);
                    break;
                case 'addRowAfter':
                    executeInWebView('window.veyraAddRowAfter && window.veyraAddRowAfter()');
                    break;
                case 'addRowBefore':
                    executeInWebView('window.veyraAddRowBefore && window.veyraAddRowBefore()');
                    break;
                case 'deleteRow':
                    executeInWebView('window.veyraDeleteRow && window.veyraDeleteRow()');
                    break;
                case 'addColumnAfter':
                    executeInWebView('window.veyraAddColumnAfter && window.veyraAddColumnAfter()');
                    break;
                case 'addColumnBefore':
                    executeInWebView('window.veyraAddColumnBefore && window.veyraAddColumnBefore()');
                    break;
                case 'deleteColumn':
                    executeInWebView('window.veyraDeleteColumn && window.veyraDeleteColumn()');
                    break;
                case 'mergeCells':
                    executeInWebView('window.veyraMergeCells && window.veyraMergeCells()');
                    break;
                case 'splitCell':
                    executeInWebView('window.veyraSplitCell && window.veyraSplitCell()');
                    break;
                case 'deleteTable':
                    executeInWebView('window.veyraDeleteTable && window.veyraDeleteTable()');
                    break;
                case 'toggleHeaderRow':
                    executeInWebView('window.veyraToggleHeaderRow && window.veyraToggleHeaderRow()');
                    break;
                case 'setCellColor':
                    executeInWebView(`window.veyraSetCellColor && window.veyraSetCellColor(${JSON.stringify(data)})`);
                    break;
                case 'setTableAlign':
                    executeInWebView(`window.veyraSetTableAlign && window.veyraSetTableAlign(${JSON.stringify(data)})`);
                    break;
                case 'applyTableFormula':
                    executeInWebView(`window.veyraTableApplyFormula && window.veyraTableApplyFormula(${JSON.stringify(data?.presetId || '')}, ${JSON.stringify(data?.snippet || '=')})`);
                    break;
                case 'applyTableNumberFormat':
                    executeInWebView(`window.veyraTableApplyNumberFormat && window.veyraTableApplyNumberFormat(${JSON.stringify(data || { format: 'general' })})`);
                    break;
                case 'adjustTableDecimals':
                    executeInWebView(`window.veyraTableAdjustDecimals && window.veyraTableAdjustDecimals(${JSON.stringify(data === -1 ? -1 : 1)})`);
                    break;
                case 'commitTableFormula':
                    executeInWebView('window.veyraTableCommitFormula && window.veyraTableCommitFormula()');
                    break;
                case 'cancelTableFormula':
                    executeInWebView('window.veyraTableCancelFormula && window.veyraTableCancelFormula()');
                    break;
                case 'openSlashMenu':
                    executeInWebView('window.veyraOpenSlashMenu && window.veyraOpenSlashMenu()');
                    break;
                case 'undo':
                    executeInWebView('window.veyraUndo && window.veyraUndo()');
                    break;
                case 'redo':
                    executeInWebView('window.veyraRedo && window.veyraRedo()');
                    break;
                case 'insertImage':
                    if (data) executeInWebView(`window.veyraInsertImage && window.veyraInsertImage(${JSON.stringify(data)})`);
                    break;
                case 'replaceImageSrc':
                    if (data?.oldLocalUri && data?.newRemoteUrl) {
                        executeInWebView(`window.veyraReplaceImageSrc && window.veyraReplaceImageSrc(${JSON.stringify(data.oldLocalUri)}, ${JSON.stringify(data.newRemoteUrl)})`);
                    }
                    break;
                default:
                    break;
            }
        }, [executeInWebView]);

        useImperativeHandle(ref, () => ({
            applyRemoteUpdate: (base64Update: string, origin = 'remote-broadcast') => {
                executeInWebView(`window.veyraApplyUpdate && window.veyraApplyUpdate(${JSON.stringify(base64Update)}, ${JSON.stringify(origin)})`);
            },
            applyRemoteAwareness: (base64Awareness: string, senderClientId?: string) => {
                const hasWebView = Boolean(webViewRef.current);
                console.log('🌉 [RN Bridge -> WebView] applyRemoteAwareness', {
                    hasWebView,
                    senderClientId,
                    base64Length: base64Awareness?.length || 0,
                });
                diagLog('awareness_bridge_call', {
                    hasWebView,
                    senderClientId,
                    bytes: base64Awareness?.length || 0,
                });
                const escapedSender = senderClientId ? JSON.stringify(senderClientId) : 'null';
                executeInWebView(`window.veyraApplyAwareness && window.veyraApplyAwareness(${JSON.stringify(base64Awareness)}, ${escapedSender})`);
            },
            requestSyncStep1: () => {
                executeInWebView(`window.veyraRequestSyncStep1 && window.veyraRequestSyncStep1()`);
            },
            handleSyncStep1: (base64RemoteSv: string, correlationId?: string, isReturnHandshake = false) => {
                const escapedCorr = correlationId ? JSON.stringify(correlationId) : 'null';
                executeInWebView(`window.veyraHandleSyncStep1 && window.veyraHandleSyncStep1(${JSON.stringify(base64RemoteSv)}, ${escapedCorr}, ${isReturnHandshake})`);
            },
            removePeer: (remoteClientId?: number | string) => {
                const arg = typeof remoteClientId === 'number' ? remoteClientId : (remoteClientId ? JSON.stringify(remoteClientId) : '');
                executeInWebView(`window.veyraRemovePeer && window.veyraRemovePeer(${arg})`);
            },
            touchPeer: (remoteClientId?: number | string) => {
                const arg = typeof remoteClientId === 'number' ? remoteClientId : (remoteClientId ? JSON.stringify(remoteClientId) : '');
                executeInWebView(`window.veyraTouchPeer && window.veyraTouchPeer(${arg})`);
            },
            broadcastAwareness: () => {
                executeInWebView(`window.veyraBroadcastAwareness && window.veyraBroadcastAwareness()`);
            },
            destroyAwareness: () => {
                executeInWebView(`window.veyraDestroyAwareness && window.veyraDestroyAwareness()`);
            },
            restoreAwareness: () => {
                executeInWebView(`window.veyraRestoreAwareness && window.veyraRestoreAwareness()`);
            },
            setUser: (name: string, color: string, isEditing?: boolean, uid?: string) => {
                executeInWebView(`window.veyraSetUser && window.veyraSetUser(${JSON.stringify(name)}, ${JSON.stringify(color)}, ${typeof isEditing === 'boolean' ? isEditing : 'undefined'}, ${JSON.stringify(uid || userId || null)})`);
            },
            setEditing: (editing: boolean) => {
                executeInWebView(`window.veyraSetEditing && window.veyraSetEditing(${Boolean(editing)})`);
            },
            toggleBold: () => {
                executeInWebView(`window.veyraToggleBold && window.veyraToggleBold()`);
            },
            toggleItalic: () => {
                executeInWebView(`window.veyraToggleItalic && window.veyraToggleItalic()`);
            },
            toggleUnderline: () => {
                executeInWebView(`window.veyraToggleUnderline && window.veyraToggleUnderline()`);
            },
            toggleStrike: () => {
                executeInWebView(`window.veyraToggleStrike && window.veyraToggleStrike()`);
            },
            setHeading: (level: number) => {
                executeInWebView(`window.veyraSetHeading && window.veyraSetHeading(${Number(level)})`);
            },
            toggleBlockquote: () => {
                executeInWebView(`window.veyraToggleBlockquote && window.veyraToggleBlockquote()`);
            },
            toggleBulletList: () => {
                executeInWebView(`window.veyraToggleBulletList && window.veyraToggleBulletList()`);
            },
            toggleOrderedList: () => {
                executeInWebView(`window.veyraToggleOrderedList && window.veyraToggleOrderedList()`);
            },
            toggleTaskList: () => {
                executeInWebView(`window.veyraToggleTaskList && window.veyraToggleTaskList()`);
            },
            setAlign: (align: 'left' | 'center' | 'right' | 'justify') => {
                executeInWebView(`window.veyraSetAlign && window.veyraSetAlign(${JSON.stringify(align)})`);
            },
            setColor: (color: string) => {
                executeInWebView(`window.veyraSetColor && window.veyraSetColor(${JSON.stringify(color)})`);
            },
            setHighlight: (color: string) => {
                executeInWebView(`window.veyraSetHighlight && window.veyraSetHighlight(${JSON.stringify(color)})`);
            },
            setFont: (fontFamily: string) => {
                executeInWebView(`window.veyraSetFont && window.veyraSetFont(${JSON.stringify(fontFamily)})`);
            },
            setFontSize: (fontSize: string) => {
                executeInWebView(`window.veyraSetFontSize && window.veyraSetFontSize(${JSON.stringify(fontSize)})`);
            },
            applyTextCase: (mode: 'sentence' | 'lower' | 'upper' | 'title' | 'toggle') => {
                executeInWebView(`window.veyraApplyTextCase && window.veyraApplyTextCase(${JSON.stringify(mode)})`);
            },
            increaseFontSize: () => {
                executeInWebView('window.veyraIncreaseFontSize && window.veyraIncreaseFontSize()');
            },
            decreaseFontSize: () => {
                executeInWebView('window.veyraDecreaseFontSize && window.veyraDecreaseFontSize()');
            },
            insertTable: (rows = 3, cols = 3) => {
                executeInWebView(`window.veyraInsertTable && window.veyraInsertTable(${Number(rows || 3)}, ${Number(cols || 3)})`);
            },
            addRowAfter: () => {
                executeInWebView('window.veyraAddRowAfter && window.veyraAddRowAfter()');
            },
            addRowBefore: () => {
                executeInWebView('window.veyraAddRowBefore && window.veyraAddRowBefore()');
            },
            deleteRow: () => {
                executeInWebView('window.veyraDeleteRow && window.veyraDeleteRow()');
            },
            addColumnAfter: () => {
                executeInWebView('window.veyraAddColumnAfter && window.veyraAddColumnAfter()');
            },
            addColumnBefore: () => {
                executeInWebView('window.veyraAddColumnBefore && window.veyraAddColumnBefore()');
            },
            deleteColumn: () => {
                executeInWebView('window.veyraDeleteColumn && window.veyraDeleteColumn()');
            },
            mergeCells: () => {
                executeInWebView('window.veyraMergeCells && window.veyraMergeCells()');
            },
            splitCell: () => {
                executeInWebView('window.veyraSplitCell && window.veyraSplitCell()');
            },
            deleteTable: () => {
                executeInWebView('window.veyraDeleteTable && window.veyraDeleteTable()');
            },
            toggleHeaderRow: () => {
                executeInWebView('window.veyraToggleHeaderRow && window.veyraToggleHeaderRow()');
            },
            setCellColor: (color: string) => {
                executeInWebView(`window.veyraSetCellColor && window.veyraSetCellColor(${JSON.stringify(color)})`);
            },
            setTableAlign: (align: 'left' | 'center' | 'right') => {
                executeInWebView(`window.veyraSetTableAlign && window.veyraSetTableAlign(${JSON.stringify(align)})`);
            },
            applyTableFormula: (presetId: string, snippet: string) => {
                executeInWebView(`window.veyraTableApplyFormula && window.veyraTableApplyFormula(${JSON.stringify(presetId)}, ${JSON.stringify(snippet)})`);
            },
            applyTableNumberFormat: (config: { format: string; decimals?: number | null; currencySymbol?: string | null }) => {
                executeInWebView(`window.veyraTableApplyNumberFormat && window.veyraTableApplyNumberFormat(${JSON.stringify(config)})`);
            },
            adjustTableDecimals: (delta: 1 | -1) => {
                executeInWebView(`window.veyraTableAdjustDecimals && window.veyraTableAdjustDecimals(${JSON.stringify(delta)})`);
            },
            commitTableFormula: () => {
                executeInWebView('window.veyraTableCommitFormula && window.veyraTableCommitFormula()');
            },
            cancelTableFormula: () => {
                executeInWebView('window.veyraTableCancelFormula && window.veyraTableCancelFormula()');
            },
            openSlashMenu: () => {
                executeInWebView('window.veyraOpenSlashMenu && window.veyraOpenSlashMenu()');
            },
            unsetFormat: () => {
                executeInWebView(`window.veyraUnsetFormat && window.veyraUnsetFormat()`);
            },
            undo: () => {
                executeInWebView(`window.veyraUndo && window.veyraUndo()`);
            },
            redo: () => {
                executeInWebView(`window.veyraRedo && window.veyraRedo()`);
            },
            insertImage: (url: string) => {
                executeInWebView(`window.veyraInsertImage && window.veyraInsertImage(${JSON.stringify(url)})`);
            },
            replaceImageSrc: (oldLocalUri: string, newRemoteUrl: string) => {
                executeInWebView(`window.veyraReplaceImageSrc && window.veyraReplaceImageSrc(${JSON.stringify(oldLocalUri)}, ${JSON.stringify(newRemoteUrl)})`);
            },
            setImageSize: (percentage: number) => {
                executeInWebView(`window.veyraSetImageSize && window.veyraSetImageSize(${Number(percentage)})`);
            },
            deleteImage: () => {
                executeInWebView(`window.veyraDeleteImage && window.veyraDeleteImage()`);
            },
            setImageAlign: (align: 'left' | 'center' | 'right') => {
                executeInWebView(`window.veyraSetImageAlign && window.veyraSetImageAlign(${JSON.stringify(align)})`);
            },
            setImageWrap: (wrap: 'inline' | 'behind' | 'front') => {
                executeInWebView(`window.veyraSetImageWrap && window.veyraSetImageWrap(${JSON.stringify(wrap)})`);
            },
            toggleImagePosMode: () => {
                executeInWebView(`window.veyraToggleImagePosMode && window.veyraToggleImagePosMode()`);
            },
            stepImageZOrder: (delta: 1 | -1) => {
                executeInWebView(`window.veyraStepImageZOrder && window.veyraStepImageZOrder(${Number(delta)})`);
            },
            resetImagePos: () => {
                executeInWebView(`window.veyraResetImagePos && window.veyraResetImagePos()`);
            },
            setImageCaption: (caption: string) => {
                executeInWebView(`window.veyraSetImageCaption && window.veyraSetImageCaption(${JSON.stringify(caption)})`);
            },
            toggleCaption: () => {
                executeInWebView(`window.veyraToggleCaption && window.veyraToggleCaption()`);
            },
            setYoutubeSize: (percentage: number) => {
                executeInWebView(`window.veyraSetYoutubeSize && window.veyraSetYoutubeSize(${Number(percentage)})`);
            },
            setYoutubeAlign: (align: 'left' | 'center' | 'right') => {
                executeInWebView(`window.veyraSetYoutubeAlign && window.veyraSetYoutubeAlign(${JSON.stringify(align)})`);
            },
            playYoutube: () => {
                executeInWebView(`window.veyraPlayYoutube && window.veyraPlayYoutube()`);
            },
            deleteYoutube: () => {
                executeInWebView(`window.veyraDeleteYoutube && window.veyraDeleteYoutube()`);
            },
            toggleYoutubeEmbed: () => {
                executeInWebView(`window.veyraToggleYoutubeEmbed && window.veyraToggleYoutubeEmbed()`);
            },
            injectJS: (code: string) => {
                executeInWebView(code);
            },
            sendAction,
            registerToolbar: (listener: (items: any[]) => void) => {
                toolbarListenersRef.current.push(listener);
            },
            setPageId: (pageId: string) => {
                if (typeof pageId === 'string' && pageId.trim() !== '') {
                    executeInWebView(`window.veyraSetPage && window.veyraSetPage(${JSON.stringify(pageId)})`);
                }
            },
            setCursorVisible: (visible: boolean) => {
                executeInWebView(`window.veyraSetCursorVisible && window.veyraSetCursorVisible(${Boolean(visible)})`);
            },
            getPreviewFromWebView: (): Promise<string> => {
                return new Promise((resolve) => {
                    let settled = false;
                    const timer = setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            resolve('');
                        }
                    }, 200);

                    const cb = (preview: string) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            resolve(preview);
                        }
                    };

                    previewCallbacksRef.current.push(cb);

                    executeInWebView(`
                        try {
                            if (window.veyraRequestPreview) {
                                window.veyraRequestPreview();
                            } else {
                                const preview = window.veyraGetPreview ? window.veyraGetPreview() : '';
                                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'PREVIEW_RESULT', preview }));
                            }
                        } catch (e) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'PREVIEW_RESULT', preview: '' }));
                        }
                    `);
                });
            },
            getCurrentHtml: (): Promise<string> => {
                return new Promise((resolve) => {
                    let settled = false;
                    const timer = setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            resolve('');
                        }
                    }, 500);

                    const cb = (html: string) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            resolve(html);
                        }
                    };

                    htmlCallbacksRef.current.push(cb);

                    try {
                        webViewRef.current?.postMessage(JSON.stringify({ type: 'GET_HTML' }));
                    } catch (_) { }

                    executeInWebView(`
                        try {
                            if (typeof handleNativeMessage === 'function') {
                                handleNativeMessage({ type: 'GET_HTML' });
                            } else {
                                window.ReactNativeWebView.postMessage(JSON.stringify({
                                    type: 'HTML_RESULT',
                                    html: (typeof editor !== 'undefined' && editor) ? editor.getHTML() : (window.veyraGetHTML ? window.veyraGetHTML() : '')
                                }));
                            }
                        } catch (e) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'HTML_RESULT', html: '' }));
                        }
                    `);
                });
            },
            setTheme: (theme: 'dark' | 'light' | 'amoled') => {
                executeInWebView(`
                    try {
                        if (window.veyraSetTheme) {
                            window.veyraSetTheme('${theme}');
                        } else {
                            const isAm = '${theme}' === 'amoled';
                            const isDk = '${theme}' === 'dark' || isAm;
                            document.documentElement.classList.remove('light', 'dark', 'amoled');
                            document.body.classList.remove('light', 'dark', 'amoled');
                            if (isAm) {
                                document.documentElement.classList.add('dark', 'amoled');
                                document.body.classList.add('dark', 'amoled');
                            } else if (isDk) {
                                document.documentElement.classList.add('dark');
                                document.body.classList.add('dark');
                            } else {
                                document.documentElement.classList.add('light');
                                document.body.classList.add('light');
                            }
                            const targetBg = isAm ? '#000000' : (isDk ? '#121212' : '#FFFFFF');
                            document.documentElement.style.setProperty('--bg-color', targetBg, 'important');
                            document.body.style.setProperty('--bg-color', targetBg, 'important');
                            document.documentElement.style.backgroundColor = targetBg;
                            document.body.style.backgroundColor = targetBg;
                        }
                    } catch (e) {}
                `);
            },
            setNotePaperMode: (mode: 'auto' | 'light') => {
                const shouldBeLight = isDark && mode === 'light' && pageFormat === 'a4';
                executeInWebView(`
                    try {
                        if (window.veyraSetNotePaperMode) {
                            window.veyraSetNotePaperMode('${shouldBeLight ? 'light' : 'auto'}');
                        } else {
                            if (${shouldBeLight}) {
                                document.documentElement.classList.add('sheet-light-mode');
                                document.body.classList.add('sheet-light-mode');
                            } else {
                                document.documentElement.classList.remove('sheet-light-mode');
                                document.body.classList.remove('sheet-light-mode');
                            }
                        }
                    } catch (e) {}
                `);
            },
            setPageFormat: (format: 'infinite' | 'a4', fromRemoteOrInit = false) => {
                executeInWebView(`
                    try {
                        if (window.veyraSetPageFormat) {
                            window.veyraSetPageFormat('${format}', ${Boolean(fromRemoteOrInit)});
                        } else {
                            const isA4 = '${format}' === 'a4';
                            if (isA4) {
                                document.documentElement.classList.add('a4-page-mode');
                                if (document.body) document.body.classList.add('a4-page-mode');
                            } else {
                                document.documentElement.classList.remove('a4-page-mode');
                                if (document.body) document.body.classList.remove('a4-page-mode');
                            }
                        }
                    } catch (e) {}
                `);
            },
            setA4HeaderFooterConfig: (config: any, fromRemoteOrInit = false, customTitle?: string, customAuthor?: string) => {
                executeInWebView(`
                    try {
                        if (window.veyraSetA4HeaderFooterConfig) {
                            window.veyraSetA4HeaderFooterConfig(${JSON.stringify(config)}, ${Boolean(fromRemoteOrInit)}, ${JSON.stringify(customTitle ?? noteTitle ?? '')}, ${JSON.stringify(customAuthor ?? userName ?? '')});
                        }
                    } catch (e) {}
                `);
            },
            setNoteMetaContext: (customTitle: string, customAuthor: string) => {
                executeInWebView(`
                    try {
                        if (window.veyraSetNoteMetaContext) {
                            window.veyraSetNoteMetaContext(${JSON.stringify(customTitle || '')}, ${JSON.stringify(customAuthor || '')});
                        }
                    } catch (e) {}
                `);
            },
            scrollToA4Sheet: (sheetIndex: number) => {
                executeInWebView(`
                    try {
                        if (window.veyraScrollToA4Sheet) {
                            window.veyraScrollToA4Sheet(${Number(sheetIndex) || 0});
                        }
                    } catch (e) {}
                `);
            },
            getAllPagesHtml: (): Promise<Array<{ id: string; content: string }>> => {
                return new Promise((resolve) => {
                    let settled = false;
                    const timer = setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            resolve([]);
                        }
                    }, 1200);

                    const cb = (pages: Array<{ id: string; content: string }>) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            resolve(pages);
                        }
                    };

                    allPagesHtmlCallbacksRef.current.push(cb);

                    executeInWebView(`
                        try {
                            if (typeof window.veyraGetAllPagesHtml === 'function') {
                                const pages = window.veyraGetAllPagesHtml();
                                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ALL_PAGES_HTML_RESULT', pages }));
                            } else {
                                const html = (typeof editor !== 'undefined' && editor) ? editor.getHTML() : '';
                                window.ReactNativeWebView.postMessage(JSON.stringify({
                                    type: 'ALL_PAGES_HTML_RESULT',
                                    pages: [{ id: 'default', content: html }]
                                }));
                            }
                        } catch (e) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ALL_PAGES_HTML_RESULT', pages: [] }));
                        }
                    `);
                });
            },
            getA4ExportHtml: (title?: string): Promise<string> => {
                return new Promise((resolve) => {
                    let settled = false;
                    const timer = setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            resolve('');
                        }
                    }, 4500);

                    const cb = (h: string) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            resolve(h);
                        }
                    };
                    a4ExportHtmlCallbacksRef.current.push(cb);

                    executeInWebView(`
                        try {
                            if (typeof window.veyraGetA4ExportHtml === 'function') {
                                const html = window.veyraGetA4ExportHtml(${JSON.stringify(title || '')});
                                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'A4_EXPORT_HTML_RESULT', html }));
                            } else {
                                window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'A4_EXPORT_HTML_RESULT', html: '' }));
                            }
                        } catch (e) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'A4_EXPORT_HTML_RESULT', html: '' }));
                        }
                    `);
                });
            },
            setA4Zoom: (mode: 'fit' | 'zoom_in' | '100' | 'reset', explicitWidth?: number) => {
                const w = typeof explicitWidth === 'number' && explicitWidth > 0 ? explicitWidth : windowWidth;
                executeInWebView(`
                    try {
                        if (window.veyraSetA4Zoom) {
                            window.veyraSetA4Zoom('${mode}', ${Number(w)});
                        }
                    } catch (e) {}
                `);
            },
            focus: () => {
                executeInWebView(`
                    try {
                        if (window.veyraFocus) {
                            window.veyraFocus();
                        } else if (window.editor) {
                            window.editor.commands.focus('end');
                        }
                    } catch (e) {}
                `);
            },
            copy: (text?: string) => {
                executeInWebView(`window.veyraCopy && window.veyraCopy(${JSON.stringify(text || '')})`);
            },
            restoreSelection: () => {
                executeInWebView('window.veyraRestoreSelection && window.veyraRestoreSelection()');
            },
            pasteText: (text: string) => {
                if (!webViewRef.current) return;
                const escaped = JSON.stringify(text);
                webViewRef.current.injectJavaScript(
                    `window.veyraPaste && window.veyraPaste(${escaped}); true;`
                );
            },
            flashSearchMatch: (term: string) => {
                const clean = (term || '').trim();
                if (!clean) return;
                const safeTerm = JSON.stringify(clean);
                const safeAccent = JSON.stringify(accentColor || '#2DD4BF');
                executeInWebView(`
                    try {
                        var term = ${safeTerm};
                        var accent = ${safeAccent};
                        var root = document.querySelector('.ProseMirror');
                        if (!root || !term) return;

                        var styleId = 'veyra-search-pulse-style';
                        var styleEl = document.getElementById(styleId);
                        if (!styleEl) {
                            styleEl = document.createElement('style');
                            styleEl.id = styleId;
                            document.head.appendChild(styleEl);
                        }
                        styleEl.textContent =
                            '@keyframes veyra-search-pulse {' +
                            '  0% { background-color: color-mix(in srgb, ' + accent + ' 16%, transparent); box-shadow: 0 0 0 0 color-mix(in srgb, ' + accent + ' 45%, transparent); }' +
                            '  45% { background-color: color-mix(in srgb, ' + accent + ' 42%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, ' + accent + ' 22%, transparent); }' +
                            '  100% { background-color: color-mix(in srgb, ' + accent + ' 14%, transparent); box-shadow: 0 0 0 0 color-mix(in srgb, ' + accent + ' 0%, transparent); }' +
                            '}' +
                            '.veyra-search-pulse-overlay {' +
                            '  position: fixed; pointer-events: none; z-index: 9999; border-radius: 4px;' +
                            '  animation: veyra-search-pulse 0.65s cubic-bezier(0.16, 1, 0.3, 1) 3;' +
                            '}';

                        var foldMap = { 'á':'a','à':'a','ä':'a','â':'a','é':'e','è':'e','ë':'e','ê':'e','í':'i','ì':'i','ï':'i','î':'i','ó':'o','ò':'o','ö':'o','ô':'o','ú':'u','ù':'u','ü':'u','û':'u','ñ':'n' };
                        function fold(s) {
                            var low = s.toLowerCase(), out = '';
                            for (var i = 0; i < low.length; i++) out += (foldMap[low[i]] || low[i]);
                            return out;
                        }

                        var needles = [fold(term)];
                        var words = fold(term).split(/\\s+/).filter(function(w){ return w.length >= 2; });
                        for (var wi = 0; wi < words.length; wi++) needles.push(words[wi]);

                        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
                        var matchedNode = null, matchIdx = -1, matchedLen = 0;
                        var node;
                        while ((node = walker.nextNode())) {
                            if (!node.nodeValue) continue;
                            var hay = fold(node.nodeValue);
                            for (var ni = 0; ni < needles.length; ni++) {
                                var idx = hay.indexOf(needles[ni]);
                                if (idx !== -1) {
                                    matchedNode = node;
                                    matchIdx = idx;
                                    matchedLen = needles[ni].length;
                                    break;
                                }
                            }
                            if (matchedNode) break;
                        }

                        if (!matchedNode) return;
                        var range = document.createRange();
                        range.setStart(matchedNode, matchIdx);
                        range.setEnd(matchedNode, Math.min(matchedNode.nodeValue.length, matchIdx + matchedLen));

                        var parentEl = matchedNode.parentElement;
                        if (parentEl && parentEl.scrollIntoView) {
                            parentEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        }

                        setTimeout(function() {
                            var rects = range.getClientRects();
                            var overlays = [];
                            for (var r = 0; r < rects.length; r++) {
                                var rect = rects[r];
                                if (rect.width <= 0 || rect.height <= 0) continue;
                                var ov = document.createElement('div');
                                ov.className = 'veyra-search-pulse-overlay';
                                ov.style.left = (rect.left - 2) + 'px';
                                ov.style.top = (rect.top - 1) + 'px';
                                ov.style.width = (rect.width + 4) + 'px';
                                ov.style.height = (rect.height + 2) + 'px';
                                document.body.appendChild(ov);
                                overlays.push(ov);
                            }
                            setTimeout(function() {
                                for (var k = 0; k < overlays.length; k++) {
                                    if (overlays[k].parentNode) overlays[k].parentNode.removeChild(overlays[k]);
                                }
                            }, 1950);
                        }, 260);
                    } catch (e) {}
                `);
            },
        }));

        useEffect(() => {
            executeInWebView(`
                try {
                    if (window.veyraSetScreenWidth) {
                        window.veyraSetScreenWidth(${Number(windowWidth)});
                    }
                } catch (e) {}
            `);
        }, [windowWidth, executeInWebView]);

        useEffect(() => {
            executeInWebView(`window.veyraSetCursorVisible && window.veyraSetCursorVisible(${Boolean(isEditing)})`);
            executeInWebView(`window.veyraSetEditing && window.veyraSetEditing(${Boolean(isEditing)})`);
            executeInWebView(`
                try {
                    var el = document.querySelector('.ProseMirror');
                    if (el) el.setAttribute('contenteditable', '${Boolean(isEditing)}');
                } catch (e) {}
            `);
        }, [isEditing, executeInWebView]);

        const handleMessage = useCallback(
            (event: WebViewMessageEvent) => {
                try {
                    const data = JSON.parse(event.nativeEvent.data);
                    switch (data.type) {
                        case 'HTML_RESULT':
                            const htmlCbs = htmlCallbacksRef.current;
                            htmlCallbacksRef.current = [];
                            htmlCbs.forEach(cb => cb(data.html || ''));
                            break;
                        case 'ALL_PAGES_HTML_RESULT':
                            const allCbs = allPagesHtmlCallbacksRef.current;
                            allPagesHtmlCallbacksRef.current = [];
                            allCbs.forEach(cb => cb(data.pages || []));
                            break;
                        case 'A4_EXPORT_HTML_RESULT':
                            const a4Cbs = a4ExportHtmlCallbacksRef.current;
                            a4ExportHtmlCallbacksRef.current = [];
                            a4Cbs.forEach(cb => cb(data.html || ''));
                            break;
                        case 'PREVIEW_RESULT':
                            const cbs = previewCallbacksRef.current;
                            previewCallbacksRef.current = [];
                            cbs.forEach(cb => cb(data.preview || ''));
                            break;
                        case 'AI_GENERATE_REQUEST': {
                            const { requestId, prompt, context } = data;
                            (async () => {
                                try {
                                    let { data: sessionData } = await supabase.auth.getSession();
                                    let activeSession = sessionData?.session;
                                    const expiresAtMs = (activeSession?.expires_at ?? 0) * 1000;
                                    if (!activeSession?.access_token || (expiresAtMs > 0 && expiresAtMs < Date.now() + 60_000)) {
                                        const { data: refreshed } = await supabase.auth.refreshSession();
                                        if (refreshed?.session) {
                                            activeSession = refreshed.session;
                                        }
                                    }

                                    let token = activeSession?.access_token;
                                    if (!token) {
                                        throw new Error('Inicia sesión para usar el asistente de IA en notas.');
                                    }

                                    const supabaseUrl =
                                        process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://rrwoompvuggcczggfgiq.supabase.co';
                                    const supabaseAnonKey =
                                        process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
                                        'sb_publishable_5y3OReimX6RP2Tcpl8Ailw_V52PADlk';

                                    const systemPrompt = `Eres el asistente de IA integrado en el editor de notas de Index.
El usuario te dará una orden que comienza tras el comando /ia.
Tu objetivo es responder SIEMPRE un JSON válido con la siguiente estructura:
{
  "type": "table" | "task_list" | "code" | "math" | "rich_text",
  "html": "<fragmento HTML válido y limpio listo para insertar en TipTap>",
  "summary": "Breve frase descriptiva"
}
Reglas:
- Si type = "table", estructura: <table><thead><tr><th><p>Columna</p></th></tr></thead><tbody><tr><td><p>Dato</p></td></tr></tbody></table>. Toda celda th y td DEBE tener <p>.
- FÓRMULAS Y FORMATOS EN TABLAS:
  * Puedes agregar fórmulas reales en celdas usando data-formula="=..." (ej. <td data-formula="=SUMA(B2:B5)"><p>0</p></td>). El editor recalcula automáticamente la fórmula.
  * Coordenadas: columnas A, B, C... y filas 1, 2, 3... (fila 1 suele ser el encabezado).
  * Rangos continuos SIEMPRE con dos puntos (ej. B2:B5, nunca B2;B5). El punto y coma ";" solo separa argumentos distintos (ej. =RESTA(B2; C2) o =SI(B2>0; "OK"; "No")).
  * Funciones disponibles (únicamente estas 10): SUMA, PROMEDIO, RESTA, PRODUCTO, MIN, MAX, CONTAR, ABS, REDONDEAR, SI.
  * Formatos numéricos en <td>: data-number-format="currency" (o "number", "accounting", "percent") y opcionalmente data-currency-symbol="$" y data-number-decimals="2".
- Si type = "task_list", estructura: <ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Tarea</p></li></ul>.
- Si type = "code", estructura: <pre><code class="language-{lang}">{código}</code></pre>.
- Si type = "rich_text", usa <h2>, <h3>, <p>, <strong>, <em>, <ul>, <ol>.
- Si se proporciona contexto, úsalo como referencia.
Responde únicamente con el JSON sin bloques de código markdown alrededor.`;

                                    let fullPromptText = prompt;
                                    if (context?.textBefore && context.textBefore.trim().length > 0) {
                                        fullPromptText = `Contexto del documento:\n"""\n${context.textBefore.trim()}\n"""\n\nOrden del usuario:\n${prompt}`;
                                    }

                                    const callAiEndpoint = (bearerToken: string) =>
                                        fetch(`${supabaseUrl}/functions/v1/ai`, {
                                            method: 'POST',
                                            headers: {
                                                'Content-Type': 'application/json',
                                                apikey: supabaseAnonKey,
                                                Authorization: `Bearer ${bearerToken}`,
                                            },
                                            body: JSON.stringify({
                                                action: 'generateStructured',
                                                model: 'gemini-2.0-flash',
                                                systemPrompt,
                                                timezone: getClientTimezone(),
                                                input: { text: fullPromptText },
                                            }),
                                        });

                                    let response = await callAiEndpoint(token);
                                    if (response.status === 401) {
                                        const { data: refreshed } = await supabase.auth.refreshSession();
                                        const freshToken = refreshed?.session?.access_token;
                                        if (freshToken && freshToken !== token) {
                                            token = freshToken;
                                            response = await callAiEndpoint(token);
                                        }
                                    }

                                    if (!response.ok) {
                                        const errText = await response.text();
                                        let errMsg = errText || 'Error en el servicio de IA';
                                        let errCode: string | undefined;
                                        let errUsage: any;
                                        try {
                                            const parsedErr = JSON.parse(errText);
                                            if (parsedErr?.error) errMsg = String(parsedErr.error);
                                            if (typeof parsedErr?.code === 'string') errCode = parsedErr.code;
                                            if (parsedErr?.usage) errUsage = parsedErr.usage;
                                        } catch {}

                                        if (
                                            errCode === 'AI_QUOTA_EXCEEDED' ||
                                            errCode === 'AI_MULTIMODAL_LIMIT' ||
                                            errCode === 'PRO_REQUIRED'
                                        ) {
                                            const subStore = useSubscriptionStore.getState();
                                            void subStore.refresh();
                                            subStore.openUpgradeModal({
                                                feature: errCode === 'AI_MULTIMODAL_LIMIT' ? 'ai_multimodal' : 'ai_credits',
                                                title:
                                                    errCode === 'PRO_REQUIRED'
                                                        ? 'Edición avanzada con Veyra Pro'
                                                        : 'Límite de IA alcanzado',
                                                description: errMsg,
                                                usageLabel: errUsage?.daily_limit
                                                    ? `${errUsage.daily_used ?? 0} / ${errUsage.daily_limit} créditos hoy`
                                                    : undefined,
                                            });
                                        }
                                        throw new Error(errMsg);
                                    }

                                    const json = await response.json();
                                    void useSubscriptionStore.getState().refresh();
                                    if (json?.usage?.warning_80pct && json?.usage?.tier !== 'pro') {
                                        toast.info(
                                            `Has usado ${json.usage.daily_used} de ${json.usage.daily_limit} créditos de IA hoy.`
                                        );
                                    }
                                    let parsed = json?.structured;
                                    if (typeof parsed === 'string') {
                                        try {
                                            parsed = JSON.parse(
                                                parsed.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
                                            );
                                        } catch { }
                                    }

                                    const html = parsed?.html || `<p>${parsed?.text || prompt}</p>`;
                                    executeInWebView(
                                        `window.veyraHandleAIResult && window.veyraHandleAIResult(${JSON.stringify(requestId)}, ${JSON.stringify({ success: true, html })})`
                                    );
                                } catch (err: any) {
                                    console.error('[VeyraTiptapYjsEditor] AI generate error:', err);
                                    executeInWebView(
                                        `window.veyraHandleAIResult && window.veyraHandleAIResult(${JSON.stringify(requestId)}, ${JSON.stringify({ success: false, error: err?.message || 'Error al conectar con la IA' })})`
                                    );
                                }
                            })();
                            break;
                        }
                        case 'EDITOR_READY': {
                            const curDark = Boolean(initialIsDarkRef.current);
                            const curAmoled = Boolean(curDark && initialIsAmoledRef.current);
                            const curEditing = Boolean(isEditingRef.current);
                            const curUserId = userIdRef.current || null;
                            const readyTheme = curAmoled ? 'amoled' : (curDark ? 'dark' : 'light');
                            executeInWebView(`window.veyraSetUser(${JSON.stringify(userName)}, ${JSON.stringify(userColor)}, ${curEditing}, ${JSON.stringify(curUserId)})`);
                            executeInWebView(`window.veyraSetCursorVisible && window.veyraSetCursorVisible(${curEditing})`);
                            executeInWebView(`window.veyraSetEditing && window.veyraSetEditing(${curEditing})`);
                            executeInWebView(`
                                try {
                                    if (window.veyraSetTheme) {
                                        window.veyraSetTheme('${readyTheme}');
                                    } else {
                                        document.documentElement.classList.remove('light', 'dark', 'amoled');
                                        document.body.classList.remove('light', 'dark', 'amoled');
                                        if (${curAmoled}) {
                                            document.documentElement.classList.add('dark', 'amoled');
                                            document.body.classList.add('dark', 'amoled');
                                        } else if (${curDark}) {
                                            document.documentElement.classList.add('dark');
                                            document.body.classList.add('dark');
                                        } else {
                                            document.documentElement.classList.add('light');
                                            document.body.classList.add('light');
                                        }
                                    }
                                    var el = document.querySelector('.ProseMirror');
                                    if (el) el.setAttribute('contenteditable', '${curEditing}');
                                } catch (e) {}
                            `);
                            onReady?.();
                            break;
                        }
                        case 'YJS_UPDATE':
                            onYjsUpdate?.(data.update);
                            break;
                        case 'AWARENESS_UPDATE':
                            onAwarenessUpdate?.(data.update);
                            break;
                        case 'YJS_SYNC_STEP_1':
                            onSyncStep1?.(data.sv, data.correlationId, data.isReturnHandshake);
                            break;
                        case 'YJS_SYNC_STEP_2':
                            onSyncStep2?.(data.update, data.correlationId);
                            break;
                        case 'YJS_LOG':
                            onYjsLog?.(data.log);
                            break;
                        case 'DIAG_LOG':
                            console.log(data.message, data.payload);
                            break;
                        case 'DIAG_LOG_REMOTE':
                            diagLog(data.event, data.payload);
                            break;
                        case 'APPLY_UPDATE_ACK':
                            onApplyUpdateAck?.(data.success);
                            break;
                        case 'RESOLVE_ATTACHMENT_URI': {
                            const { requestId, uri, forceRefresh } = data;
                            if (!requestId || !uri) break;
                            (async () => {
                                try {
                                    const signedUrl = await resolveAttachmentUri(uri, {
                                        forceRefresh: Boolean(forceRefresh),
                                    });
                                    executeInWebView(
                                        `window.__veyraResolveAttachmentCallback && window.__veyraResolveAttachmentCallback(${JSON.stringify(requestId)}, ${JSON.stringify(signedUrl)}, null)`
                                    );
                                } catch (err: any) {
                                    console.warn('[VeyraTiptapYjsEditor] RESOLVE_ATTACHMENT_URI failed:', {
                                        uri,
                                        forceRefresh: Boolean(forceRefresh),
                                        error: err?.message || String(err),
                                    });
                                    executeInWebView(
                                        `window.__veyraResolveAttachmentCallback && window.__veyraResolveAttachmentCallback(${JSON.stringify(requestId)}, null, ${JSON.stringify(err?.message || 'Error')})`
                                    );
                                }
                            })();
                            break;
                        }
                        case 'IMAGE_CLICKED':
                            if (data.url) {
                                onImageClicked?.(data.url, data.rect, data.attrs);
                            }
                            break;
                        case 'IMAGE_BLOCKED_BASE64':
                            Alert.alert(
                                'Imagen no permitida directamente',
                                'Para mantener la velocidad y optimización de tus notas, usa el botón de adjuntar imagen de la barra inferior en lugar de pegarla en crudo.',
                                [{ text: 'Entendido' }]
                            );
                            break;
                        case 'IMAGE_DISMISSED':
                            onImageDismissed?.();
                            break;
                        case 'YOUTUBE_CLICKED':
                            onYoutubeClicked?.(data.videoId, data.rect, data.attrs);
                            break;
                        case 'YOUTUBE_DISMISSED':
                            onYoutubeDismissed?.();
                            break;
                        case 'TOOLBAR_STATE_CHANGED': {
                            const fullState: EditorToolbarState = {
                                canUndo: Boolean(data.canUndo),
                                canRedo: Boolean(data.canRedo),
                                isBold: Boolean(data.isBold),
                                isItalic: Boolean(data.isItalic),
                                isUnderline: Boolean(data.isUnderline),
                                isStrike: Boolean(data.isStrike),
                                isH1: Boolean(data.isH1),
                                isH2: Boolean(data.isH2),
                                isBlockquote: Boolean(data.isBlockquote),
                                isBulletList: Boolean(data.isBulletList),
                                isOrderedList: Boolean(data.isOrderedList),
                                isTaskList: Boolean(data.isTaskList),
                                textAlign: data.textAlign || 'left',
                                textColor: data.textColor || null,
                                highlightColor: data.highlightColor || null,
                                fontFamily: data.fontFamily || null,
                                fontSize: data.fontSize || null,
                                isTable: Boolean(data.isTable),
                                canMergeCells: Boolean(data.canMergeCells),
                                canSplitCell: Boolean(data.canSplitCell),
                                tableAlign: data.tableAlign || 'left',
                                numberFormat: data.numberFormat || 'general',
                                cellFormula: data.cellFormula || null,
                                stats: data.stats || undefined,
                            };
                            onToolbarStateChange?.(fullState);

                            const items: any[] = [];
                            if (fullState.isTable) {
                                items.push('table');
                                items.push({
                                    type: 'tableState',
                                    isTable: true,
                                    canMergeCells: fullState.canMergeCells,
                                    canSplitCell: fullState.canSplitCell,
                                    tableAlign: data.tableAlign || 'left',
                                    numberFormat: data.numberFormat || 'general',
                                    cellFormula: data.cellFormula || null,
                                });
                            }
                            if (fullState.isBold) items.push('bold');
                            if (fullState.isItalic) items.push('italic');
                            if (fullState.isUnderline) items.push('underline');
                            if (fullState.isStrike) items.push('strikeThrough');
                            if (fullState.isH1) items.push('heading1');
                            if (fullState.isH2) items.push('heading2');
                            if (fullState.isBlockquote) {
                                items.push('blockquote');
                                items.push('quote');
                            }
                            if (fullState.isBulletList) items.push('unorderedList');
                            if (fullState.isOrderedList) items.push('orderedList');
                            if (fullState.isTaskList) items.push('checkboxList');
                            if (fullState.textAlign === 'center') items.push('justifyCenter');
                            else if (fullState.textAlign === 'right') items.push('justifyRight');
                            else if (fullState.textAlign === 'justify') items.push('justifyFull');
                            else items.push('justifyLeft');
                            if (fullState.textColor) items.push({ type: 'foreColor', value: fullState.textColor });
                            if (fullState.highlightColor) items.push({ type: 'hiliteColor', value: fullState.highlightColor });
                            if (fullState.fontSize) items.push({ type: 'fontSize', value: fullState.fontSize });
                            toolbarListenersRef.current.forEach(cb => {
                                try { cb(items); } catch (_) { }
                            });
                            break;
                        }
                        case 'CONTENT_CHANGED':
                        case 'SELECTION_CHANGED':
                            onToolbarStateChange?.({
                                canUndo: Boolean(data.canUndo),
                                canRedo: Boolean(data.canRedo),
                                isBold: Boolean(data.isBold),
                                isItalic: Boolean(data.isItalic),
                                isUnderline: Boolean(data.isUnderline),
                                isStrike: Boolean(data.isStrike),
                                isH1: Boolean(data.isH1),
                                isH2: Boolean(data.isH2),
                                isBlockquote: Boolean(data.isBlockquote),
                                isBulletList: Boolean(data.isBulletList),
                                isOrderedList: Boolean(data.isOrderedList),
                                isTaskList: Boolean(data.isTaskList),
                                textAlign: data.textAlign || 'left',
                                textColor: data.textColor || null,
                                highlightColor: data.highlightColor || null,
                                fontFamily: data.fontFamily || null,
                                fontSize: data.fontSize || null,
                                isTable: Boolean(data.isTable),
                                canMergeCells: Boolean(data.canMergeCells),
                                canSplitCell: Boolean(data.canSplitCell),
                            });
                            break;
                        case 'PREVIEW_UPDATE':
                            onPreviewUpdate?.(data.preview || '', data.origin || 'local');
                            break;
                        case 'ACTIVITY_SNIPPET':
                            onActivitySnippet?.(data.snippet || '');
                            break;
                        case 'ACTIVITY_SNIPPET_HTML':
                            onActivitySnippetHtml?.(data.snippetHtml || '');
                            break;
                        case 'AWARENESS_PEERS_CHANGED':
                            onAwarenessPeersChanged?.(data.peers || []);
                            break;
                        case 'CONTENT_RENDERED':
                            console.log('[WebView-CONTENT_RENDERED] Señal recibida de WebView');
                            onContentRendered?.();
                            break;
                        case 'WIDTH_MEASURE':
                            console.log('[WebView-WIDTH_MEASURE]', data);
                            break;
                        case 'TEXT_SELECTED':
                            onTextSelected?.(data);
                            break;
                        case 'TITLE_CHANGED':
                            if (typeof data.title === 'string') {
                                onTitleChanged?.(data.title);
                            }
                            break;
                        case 'PAGE_FORMAT_CHANGED':
                            if (data.pageFormat === 'a4' || data.pageFormat === 'infinite') {
                                onPageFormatChanged?.(data.pageFormat);
                            }
                            break;
                        case 'A4_HEADER_FOOTER_CHANGED':
                            if (data.config && typeof data.config === 'object') {
                                onA4HeaderFooterChanged?.(data.config);
                            }
                            break;
                        case 'A4_HEADER_FOOTER_TAP':
                            onA4HeaderFooterTap?.(data.kind === 'footer' ? 'footer' : 'header', Number(data.pageNumber) || 1);
                            break;
                        case 'A4_SHEETS_UPDATED':
                            if (Array.isArray(data.sheets)) {
                                onA4SheetsUpdated?.(data.sheets, Number(data.totalSheets) || data.sheets.length || 1);
                            }
                            break;
                        case 'A4_ACTIVE_SHEET_CHANGED':
                            onA4ActiveSheetChanged?.(Number(data.activeSheetIndex) || 0);
                            break;
                        case 'A4_ZOOM_UPDATED':
                            if (typeof data.zoomPercent === 'number') {
                                onA4ZoomChanged?.(data.zoomPercent, Boolean(data.isZoomed));
                            }
                            break;
                    }
                } catch (e) {
                    // Ignorar mensajes no JSON
                }
            },
            [userName, userColor, onReady, onYjsUpdate, onAwarenessUpdate, onSyncStep1, onSyncStep2, onToolbarStateChange, onYjsLog, onApplyUpdateAck, onAwarenessPeersChanged, onPreviewUpdate, onActivitySnippet, onActivitySnippetHtml, onContentRendered, onTextSelected, onPageFormatChanged, onA4HeaderFooterChanged, onA4HeaderFooterTap, onA4SheetsUpdated, onA4ActiveSheetChanged, onA4ZoomChanged, executeInWebView]
        );

        // Sincronizar cambios de nombre o color hacia el WebView en tiempo real
        useEffect(() => {
            executeInWebView(`window.veyraSetUser && window.veyraSetUser(${JSON.stringify(userName)}, ${JSON.stringify(userColor)})`);
        }, [userName, userColor, executeInWebView]);

        // Registro de montaje inicial del editor
        useEffect(() => {
            diagLog('editor_mount', { activePageId: initialPageIdRef.current || 'default' });
        }, []);

        // Binding exclusivo al fragmento activo de la página (sin recrear el editor ni el canal)
        useEffect(() => {
            if (activePageId) {
                executeInWebView(`window.veyraSetPage && window.veyraSetPage(${JSON.stringify(activePageId)})`);
            }
        }, [activePageId, executeInWebView]);

        // Sincronizar dinámicamente cambio de modo oscuro / claro / amoled sin recargar el WebView
        useEffect(() => {
            const effectiveAmoled = Boolean(isDark && isAmoled);
            const themeClass = effectiveAmoled ? 'amoled' : (isDark ? 'dark' : 'light');
            executeInWebView(`
                try {
                    if (window.veyraSetTheme) {
                        window.veyraSetTheme('${themeClass}');
                    } else {
                        const isAm = ${effectiveAmoled ? 'true' : 'false'};
                        const isDk = ${isDark ? 'true' : 'false'};
                        document.documentElement.classList.remove('light', 'dark', 'amoled');
                        document.body.classList.remove('light', 'dark', 'amoled');
                        if (isAm) {
                            document.documentElement.classList.add('dark', 'amoled');
                            document.body.classList.add('dark', 'amoled');
                        } else if (isDk) {
                            document.documentElement.classList.add('dark');
                            document.body.classList.add('dark');
                        } else {
                            document.documentElement.classList.add('light');
                            document.body.classList.add('light');
                        }
                        const targetBg = isAm ? '#000000' : (isDk ? '#121212' : '#FFFFFF');
                        document.documentElement.style.setProperty('--bg-color', targetBg, 'important');
                        document.body.style.setProperty('--bg-color', targetBg, 'important');
                        document.documentElement.style.backgroundColor = targetBg;
                        document.body.style.backgroundColor = targetBg;
                    }
                } catch (e) {}
            `);
        }, [isDark, isAmoled, executeInWebView]);

        // Sincronizar dinámicamente cambio de modo de papel (hoja blanca en modo oscuro solo en A4)
        useEffect(() => {
            const shouldBeLight = isDark && notePaperMode === 'light' && pageFormat === 'a4';
            executeInWebView(`
                try {
                    if (window.veyraSetNotePaperMode) {
                        window.veyraSetNotePaperMode('${shouldBeLight ? 'light' : 'auto'}');
                    } else {
                        if (${shouldBeLight}) {
                            document.documentElement.classList.add('sheet-light-mode');
                            document.body.classList.add('sheet-light-mode');
                        } else {
                            document.documentElement.classList.remove('sheet-light-mode');
                            document.body.classList.remove('sheet-light-mode');
                        }
                    }
                } catch (e) {}
            `);
        }, [notePaperMode, pageFormat, isDark, executeInWebView]);

        return (
            <View style={[styles.container, Boolean(isDark && isAmoled) && { backgroundColor: '#000000' }]}>
                <WebView
                    ref={webViewRef}
                    source={{ html, baseUrl: 'https://veyra.app' }}
                    originWhitelist={['https://*']}
                    allowFileAccess={false}
                    allowUniversalAccessFromFileURLs={false}
                    allowFileAccessFromFileURLs={false}
                    mixedContentMode="never"
                    javaScriptEnabled={true}
                    domStorageEnabled={true}
                    allowsFullscreenVideo={true}
                    mediaPlaybackRequiresUserAction={false}
                    /* onShouldStartLoadWithRequest no se define para permitir que la navegación
                       y reproducción inline dentro de subframes (ej. iframe de YouTube) ocurra
                       sin bloqueos o interrupciones indebidas. */
                    textZoom={100}
                    overScrollMode="never"
                    nestedScrollEnabled={true}
                    keyboardDisplayRequiresUserAction={false}
                    hideKeyboardAccessoryView={true}
                    contextMenuHidden={true}
                    showsVerticalScrollIndicator={false}
                    showsHorizontalScrollIndicator={false}
                    scalesPageToFit={true}
                    useWideViewPort={true}
                    onLoadEnd={() => {
                        const effectiveAmoled = Boolean(isDark && isAmoled);
                        const themeClass = effectiveAmoled ? 'amoled' : (isDark ? 'dark' : 'light');
                        executeInWebView(`
                            try {
                                if (window.veyraSetTheme) {
                                    window.veyraSetTheme('${themeClass}');
                                } else {
                                    const isAm = ${effectiveAmoled ? 'true' : 'false'};
                                    const isDk = ${isDark ? 'true' : 'false'};
                                    document.documentElement.classList.remove('light', 'dark', 'amoled');
                                    document.body.classList.remove('light', 'dark', 'amoled');
                                    if (isAm) {
                                        document.documentElement.classList.add('dark', 'amoled');
                                        document.body.classList.add('dark', 'amoled');
                                    } else if (isDk) {
                                        document.documentElement.classList.add('dark');
                                        document.body.classList.add('dark');
                                    } else {
                                        document.documentElement.classList.add('light');
                                        document.body.classList.add('light');
                                    }
                                    const targetBg = isAm ? '#000000' : (isDk ? '#121212' : '#FFFFFF');
                                    document.documentElement.style.setProperty('--bg-color', targetBg, 'important');
                                    document.body.style.setProperty('--bg-color', targetBg, 'important');
                                    document.documentElement.style.backgroundColor = targetBg;
                                    document.body.style.backgroundColor = targetBg;
                                }
                                if (window.veyraSetPageFormat) {
                                    window.veyraSetPageFormat('${pageFormat}', true);
                                } else {
                                    const isA4 = '${pageFormat}' === 'a4';
                                    if (isA4) {
                                        document.documentElement.classList.add('a4-page-mode');
                                        if (document.body) document.body.classList.add('a4-page-mode');
                                    } else {
                                        document.documentElement.classList.remove('a4-page-mode');
                                        if (document.body) document.body.classList.remove('a4-page-mode');
                                    }
                                }
                            } catch (e) {}
                        `);
                    }}
                    onMessage={handleMessage}
                    style={{ backgroundColor: Boolean(isDark && isAmoled) ? '#000000' : 'transparent', width: '100%', height: '100%' }}
                    containerStyle={[styles.webViewContainer, Boolean(isDark && isAmoled) && { backgroundColor: '#000000' }]}
                    androidLayerType={Platform.OS === 'android' ? 'hardware' : undefined}
                    scrollEnabled={true}
                    setBuiltInZoomControls={true}
                    setDisplayZoomControls={false}
                    bounces={true}
                    {...({
                        setSupportZoom: true,
                        maximumZoomScale: 4.0,
                        minimumZoomScale: 0.25,
                        bouncesZoom: true,
                    } as any)}
                />
            </View>
        );
    }
);

const styles = StyleSheet.create({
    container: {
        flex: 1,
        width: '100%',
        backgroundColor: 'transparent',
    },
    webViewContainer: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    webView: {
        flex: 1,
        backgroundColor: 'transparent',
    },
});
