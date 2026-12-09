/**
 * image-nodeview.js - Vanilla ProseMirror NodeView para edición táctil de imágenes en móvil
 *
 * Características:
 * - Redimensionamiento táctil ultra fluido en tiempo real vía Touch Events sobre inner imageWrapper (60fps)
 * - Restricción estricta de redimensionamiento: SOLO activo en modo edición (inactivo e invisible en modo lectura)
 * - Soporte dual para touch (móviles) y pointer (desktop/mouse)
 * - Píldora de porcentaje flotante interactiva durante el arrastre
 * - Área de toque expandida en los handles para máxima ergonomía táctil
 * - Cero deltas Yjs durante el arrastre; commit atómico único en touchend / pointerup
 * - Supresión inmediata del foco de teclado en Android/iOS mediante captura en pointerdown
 * - Alineación visual en bloque vía flexbox data-align (left, center, right)
 * - Edición y alternancia de pie de foto (caption) interactiva (input en edición, div estático fuera)
 * - Aislamiento de mutaciones y eventos para no interferir con ProseMirror ni romper selección
 */

import { NodeSelection } from 'prosemirror-state';

const VEYRA_SCHEME = 'veyra-attachment://';
const BRIDGE_TIMEOUT_MS = 35000;

function ensureAttachmentBridge() {
    if (typeof window === 'undefined') return;
    if (!window.__veyraAttachmentCallbacks) {
        window.__veyraAttachmentCallbacks = {};
    }
    if (!window.__veyraResolveAttachmentCallback) {
        window.__veyraResolveAttachmentCallback = function (requestId, signedUrl, errorMsg) {
            const cb = window.__veyraAttachmentCallbacks && window.__veyraAttachmentCallbacks[requestId];
            if (cb) {
                delete window.__veyraAttachmentCallbacks[requestId];
                cb(signedUrl || null, errorMsg || null);
            }
        };
    }
}

export function applyResolvedImageSrc(imgEl, rawSrc, forceRefresh = false, hooks = null) {
    if (!imgEl) return;
    const srcStr = typeof rawSrc === 'string' ? rawSrc : '';

    if (!srcStr.startsWith(VEYRA_SCHEME)) {
        delete imgEl.dataset.veyraUri;
        delete imgEl.dataset.veyraRetried;
        if ((imgEl.getAttribute('src') || '') !== srcStr) {
            imgEl.src = srcStr;
        }
        return;
    }

    imgEl.dataset.veyraUri = srcStr;
    if (!forceRefresh) {
        delete imgEl.dataset.veyraRetried;
    }

    if (typeof window === 'undefined' || !window.ReactNativeWebView) {
        hooks?.onError?.('Bridge de WebView no disponible');
        return;
    }

    ensureAttachmentBridge();
    const requestId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    let settled = false;
    const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        delete window.__veyraAttachmentCallbacks[requestId];
        hooks?.onError?.('Tiempo de espera agotado al obtener URL firmada');
    }, BRIDGE_TIMEOUT_MS);

    window.__veyraAttachmentCallbacks[requestId] = (signedUrl, errorMsg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (imgEl.dataset.veyraUri !== srcStr) return;
        if (!signedUrl) {
            hooks?.onError?.(errorMsg || 'No se pudo cargar la imagen');
            return;
        }
        imgEl.src = signedUrl;
        hooks?.onResolved?.(signedUrl);
    };

    try {
        window.ReactNativeWebView.postMessage(
            JSON.stringify({
                type: 'RESOLVE_ATTACHMENT_URI',
                requestId,
                uri: srcStr,
                forceRefresh: Boolean(forceRefresh),
            })
        );
    } catch (err) {
        if (!settled) {
            settled = true;
            clearTimeout(timer);
            delete window.__veyraAttachmentCallbacks[requestId];
            hooks?.onError?.(err?.message || 'Error enviando solicitud al host');
        }
    }
}

function clampNumber(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

/**
 * Calcula un punto de inserción válido entre bloques completos (sin partir párrafos),
 * exactamente alineado con la lógica de Veyra WEB.
 */
function resolveImageDropTarget(view, clientX, clientY, sourcePos, sourceSize, isFloatMode) {
    const { doc, schema } = view.state;
    const imageType = schema.nodes.image;
    const pmEl = view.dom;
    const pmRect = pmEl.getBoundingClientRect();
    const floatSide = clientX < pmRect.left + pmRect.width / 2 ? 'left' : 'right';

    if (!imageType) return null;

    const coords = view.posAtCoords({ left: clientX, top: clientY });
    if (coords && typeof coords.pos === 'number') {
        try {
            const $pos = doc.resolve(coords.pos);
            for (let d = $pos.depth; d >= 0; d--) {
                const container = $pos.node(d);
                const cName = container.type.name;
                if (
                    d === 0 ||
                    cName === 'blockquote' ||
                    cName === 'listItem' ||
                    cName === 'taskItem' ||
                    cName === 'tableCell' ||
                    cName === 'tableHeader'
                ) {
                    if (d < $pos.depth) {
                        const childIdx = $pos.index(d);
                        const childBefore = $pos.before(d + 1);
                        const childAfter = $pos.after(d + 1);
                        const domNode = view.nodeDOM(childBefore);
                        let placeBefore = true;
                        let rect = pmRect;
                        if (domNode && typeof domNode.getBoundingClientRect === 'function') {
                            rect = domNode.getBoundingClientRect();
                            placeBefore = clientY < rect.top + rect.height / 2;
                        }
                        const targetIdx = placeBefore ? childIdx : childIdx + 1;
                        const insertPos = placeBefore ? childBefore : childAfter;
                        if (container.canReplaceWith(targetIdx, targetIdx, imageType)) {
                            return {
                                insertPos,
                                lineTop: placeBefore ? rect.top : rect.bottom,
                                lineLeft: rect.left,
                                lineWidth: rect.width,
                                floatSide,
                            };
                        }
                    }
                }
            }
        } catch (_) {
            // Fallback a hijos directos
        }
    }

    let best = null;
    let bestDist = Infinity;
    let offset = 0;

    doc.forEach((child, childOffset, idx) => {
        const childPos = childOffset;
        const domNode = view.nodeDOM(childPos);
        if (domNode && typeof domNode.getBoundingClientRect === 'function' && doc.canReplaceWith(idx, idx, imageType)) {
            const r = domNode.getBoundingClientRect();
            const dTop = Math.abs(clientY - r.top);
            if (dTop < bestDist) {
                bestDist = dTop;
                best = {
                    insertPos: childPos,
                    lineTop: r.top,
                    lineLeft: pmRect.left,
                    lineWidth: pmRect.width,
                    floatSide,
                };
            }
            const dBot = Math.abs(clientY - r.bottom);
            if (dBot < bestDist && doc.canReplaceWith(idx + 1, idx + 1, imageType)) {
                bestDist = dBot;
                best = {
                    insertPos: childPos + child.nodeSize,
                    lineTop: r.bottom,
                    lineLeft: pmRect.left,
                    lineWidth: pmRect.width,
                    floatSide,
                };
            }
        }
        offset = childPos + child.nodeSize;
    });

    if (!best && doc.canReplaceWith(doc.childCount, doc.childCount, imageType)) {
        best = {
            insertPos: offset,
            lineTop: pmRect.bottom,
            lineLeft: pmRect.left,
            lineWidth: pmRect.width,
            floatSide,
        };
    }

    return best;
}

function resolveAnchorBlockPos(view, anchorY, sourcePos, sourceSize) {
    const { doc, schema } = view.state;
    const imageType = schema.nodes.image;
    const pmEl = view.dom;
    const pmRect = pmEl.getBoundingClientRect();

    if (!imageType) return { insertPos: sourcePos, blockRect: null };

    let bestPos = sourcePos;
    let bestRect = null;
    let bestDist = Infinity;

    doc.forEach((_child, childOffset, idx) => {
        if (childOffset === sourcePos) return;
        if (!doc.canReplaceWith(idx, idx, imageType)) return;
        const domNode = view.nodeDOM(childOffset);
        if (!domNode || typeof domNode.getBoundingClientRect !== 'function') return;
        const r = domNode.getBoundingClientRect();
        const dist = Math.abs(anchorY - r.top);
        if (dist < bestDist) {
            bestDist = dist;
            bestPos = childOffset;
            bestRect = r;
        }
    });

    if (bestPos === sourcePos + sourceSize) {
        bestPos = sourcePos;
    }

    return { insertPos: bestPos, blockRect: bestRect || pmRect };
}

function createImageDragGhost(sourceWrapper, clientX, clientY) {
    const rect = sourceWrapper.getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'veyra-image-drag-ghost';
    const img = sourceWrapper.querySelector('img');
    if (img) {
        const cloneImg = img.cloneNode(true);
        cloneImg.style.width = '100%';
        cloneImg.style.height = 'auto';
        cloneImg.style.display = 'block';
        cloneImg.style.borderRadius = '6px';
        ghost.appendChild(cloneImg);
    }
    const previewW = Math.min(190, Math.max(88, rect.width * 0.55));
    ghost.style.position = 'fixed';
    ghost.style.width = `${previewW}px`;
    ghost.style.left = `${clientX - previewW / 2}px`;
    ghost.style.top = `${clientY - 24}px`;
    ghost.style.pointerEvents = 'none';
    ghost.style.zIndex = '9999';
    document.body.appendChild(ghost);
    return ghost;
}

export class ImageNodeView {
    constructor(node, view, getPos) {
        this.node = node;
        this.view = view;
        this.getPos = getPos;
        this.isEditingCaption = false;
        this.isSelected = false;

        this.initDOM();
        this.initSelectionEvents();
        this.initResizeEvents();
        this.initMoveEvents();
    }

    isEditable() {
        if (this.view && this.view.editable === false) return false;
        if (typeof document !== 'undefined') {
            if (document.body && document.body.classList.contains('is-readonly')) return false;
            const pm = this.dom && this.dom.closest ? this.dom.closest('.ProseMirror') : null;
            if (pm && pm.getAttribute('contenteditable') === 'false') return false;
        }
        return true;
    }

    getResolvedPos() {
        return typeof this.getPos === 'function' ? this.getPos() : this.getPos;
    }

    notifyNativeRect(targetPos) {
        const pos = typeof targetPos === 'number' ? targetPos : this.getResolvedPos();
        if (typeof window.__veyraEmitImageClicked === 'function') {
            window.__veyraEmitImageClicked(pos, this.dom);
        }
    }

    initDOM() {
        // <figure class="veyra-image-node">
        this.dom = document.createElement('figure');
        this.dom.className = 'veyra-image-node';
        this.dom.dataset.selected = 'false';
        this.dom.style.userSelect = 'none';
        this.dom.style.webkitUserSelect = 'none';
        this.dom._nodeView = this;

        const editable = this.isEditable();
        this.dom.dataset.editable = String(editable);
        this.dom.classList.toggle('is-readonly', !editable);

        // Botón "⚓ Imagen" para volver a seleccionar imágenes "Detrás del texto"
        this.behindSelectBtn = document.createElement('button');
        this.behindSelectBtn.type = 'button';
        this.behindSelectBtn.className = 'veyra-image-behind-select-btn';
        this.behindSelectBtn.innerHTML = '<span>⚓</span><span>Imagen</span>';
        this.behindSelectBtn.style.display = 'none';
        this.behindSelectBtn.setAttribute('contenteditable', 'false');
        this.dom.appendChild(this.behindSelectBtn);

        // Indicador de ancla ⚓ cuando una imagen libre seleccionada sigue al párrafo
        this.anchorBadge = document.createElement('div');
        this.anchorBadge.className = 'veyra-image-anchor-badge';
        this.anchorBadge.textContent = '⚓';
        this.anchorBadge.style.display = 'none';
        this.anchorBadge.setAttribute('contenteditable', 'false');
        this.dom.appendChild(this.anchorBadge);

        // Caja contenedora móvil/posicionable (<div class="veyra-image-box">)
        this.imageBox = document.createElement('div');
        this.imageBox.className = 'veyra-image-box';
        this.imageBox.style.position = 'relative';
        this.imageBox.style.maxWidth = '100%';
        this.imageBox.style.minWidth = '0';
        this.imageBox.style.boxSizing = 'border-box';
        this.dom.appendChild(this.imageBox);

        // <div class="veyra-image-wrapper"> (100% del imageBox para abrazar exactamente la <img>)
        this.imageWrapper = document.createElement('div');
        this.imageWrapper.className = 'veyra-image-wrapper';
        this.imageWrapper.style.position = 'relative';
        this.imageWrapper.style.width = '100%';
        this.imageWrapper.style.maxWidth = '100%';
        this.imageWrapper.style.minWidth = '0';
        this.imageWrapper.style.boxSizing = 'border-box';
        this.imageWrapper.style.borderRadius = '8px';
        this.imageBox.appendChild(this.imageWrapper);

        // <img> inside imageWrapper
        this.img = document.createElement('img');
        if (this.node.attrs.alt) {
            this.img.alt = this.node.attrs.alt;
        }
        this.img.draggable = false;
        this.img.style.width = '100%';
        this.img.style.height = 'auto';
        this.img.style.display = 'block';
        this.img.style.userSelect = 'none';
        this.img.style.webkitUserSelect = 'none';
        this.img.style.webkitTouchCallout = 'none';
        this.img.style.webkitTapHighlightColor = 'transparent';
        this.img.style.pointerEvents = 'auto';
        this.img.style.transition = 'opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1)';

        this.errorOverlay = document.createElement('div');
        this.errorOverlay.className = 'veyra-image-error-overlay';
        this.errorOverlay.style.display = 'none';
        this.errorOverlay.style.flexDirection = 'column';
        this.errorOverlay.style.alignItems = 'center';
        this.errorOverlay.style.justifyContent = 'center';
        this.errorOverlay.style.gap = '8px';
        this.errorOverlay.style.minHeight = '112px';
        this.errorOverlay.style.padding = '16px';
        this.errorOverlay.style.borderRadius = '8px';
        this.errorOverlay.style.border = '1px dashed rgba(148, 163, 184, 0.45)';
        this.errorOverlay.style.background = 'rgba(148, 163, 184, 0.08)';
        this.errorOverlay.style.textAlign = 'center';

        this.errorTextEl = document.createElement('div');
        this.errorTextEl.style.fontSize = '12px';
        this.errorTextEl.style.color = '#94A3B8';
        this.errorTextEl.textContent = 'No se pudo cargar la imagen';

        this.retryBtn = document.createElement('button');
        this.retryBtn.type = 'button';
        this.retryBtn.className = 'veyra-image-retry-btn';
        this.retryBtn.textContent = 'Reintentar';
        this.retryBtn.style.padding = '6px 12px';
        this.retryBtn.style.fontSize = '12px';
        this.retryBtn.style.fontWeight = '600';
        this.retryBtn.style.borderRadius = '6px';
        this.retryBtn.style.border = '1px solid rgba(139, 92, 246, 0.45)';
        this.retryBtn.style.background = 'rgba(139, 92, 246, 0.14)';
        this.retryBtn.style.color = '#A78BFA';
        this.retryBtn.style.cursor = 'pointer';

        const handleRetryTap = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const rawSrc = this.node?.attrs?.src || this.img?.dataset?.veyraUri || '';
            if (rawSrc) {
                delete this.img.dataset.veyraRetried;
                this.resolveCurrentSrc(rawSrc, true);
            }
        };
        this.retryBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.retryBtn.addEventListener('click', handleRetryTap);

        this.errorOverlay.appendChild(this.errorTextEl);
        this.errorOverlay.appendChild(this.retryBtn);

        const onLoad = () => {
            this.hideErrorState();
            this.imageWrapper.classList.remove('is-loading');
            this.img.style.removeProperty('display');
            this.img.style.opacity = (this.node?.attrs?.wrap === 'behind') ? '0.9' : '1';
            this.syncBehindOverlayGeometry();
        };
        const onError = () => {
            const veyraUri = this.img.dataset.veyraUri;
            if (veyraUri && !this.img.dataset.veyraRetried) {
                this.img.dataset.veyraRetried = '1';
                this.resolveCurrentSrc(veyraUri, true);
                return;
            }
            if (veyraUri) {
                this.showErrorState('No se pudo cargar la imagen');
            } else {
                onLoad();
            }
        };
        this.img.addEventListener('load', onLoad);
        this.img.addEventListener('error', onError);

        this.imageWrapper.appendChild(this.img);
        this.imageWrapper.appendChild(this.errorOverlay);

        this.resolveCurrentSrc(this.node.attrs.src || '', false);

        // Píldora indicadora de porcentaje flotante en resize
        this.pill = document.createElement('div');
        this.pill.className = 'veyra-resize-pill';
        this.imageWrapper.appendChild(this.pill);

        // Botón táctil Mover (para arrastrar sin pelear con el scroll)
        this.moveHandle = document.createElement('div');
        this.moveHandle.className = 'veyra-image-move-handle';
        this.moveHandle.setAttribute('contenteditable', 'false');
        this.moveHandle.innerHTML = '<span>✥</span><span>Mover</span>';
        this.imageWrapper.appendChild(this.moveHandle);

        // 4 resize handles en las 4 esquinas
        this.handles = ['nw', 'ne', 'sw', 'se'].map(pos => {
            const h = document.createElement('div');
            h.className = `resize-handle resize-${pos}`;
            h.dataset.direction = pos;
            this.imageWrapper.appendChild(h);
            return h;
        });

        // Overlay interactivo sobre el texto cuando está "Detrás" y seleccionada
        this.behindOverlay = document.createElement('div');
        this.behindOverlay.className = 'veyra-image-behind-overlay';
        this.behindOverlay.setAttribute('contenteditable', 'false');
        this.behindOverlay.style.display = 'none';
        this.dom.appendChild(this.behindOverlay);

        // <div class="veyra-figcaption-container"> dentro de imageBox (se mueve junto con la imagen)
        this.captionContainer = document.createElement('div');
        this.captionContainer.className = 'veyra-figcaption-container';
        this.captionContainer.style.width = '100%';
        this.imageBox.appendChild(this.captionContainer);

        this.updateLayout();
        this.renderCaption();
    }

    syncBehindOverlayGeometry() {
        if (!this.behindOverlay) return;
        const wrap = this.node?.attrs?.wrap || 'inline';
        const editable = this.isEditable();
        if (wrap === 'behind' && this.isSelected && editable && !this.isEditingCaption) {
            const offsetX = Number(this.node.attrs.offsetX || 0);
            const offsetY = Number(this.node.attrs.offsetY || 0);
            const w = this.node.attrs.width || 100;
            const h = this.imageWrapper?.offsetHeight || 0;
            this.behindOverlay.style.display = 'block';
            this.behindOverlay.style.position = 'absolute';
            this.behindOverlay.style.left = `${offsetX}px`;
            this.behindOverlay.style.top = `${offsetY}px`;
            this.behindOverlay.style.width = `${w}%`;
            this.behindOverlay.style.height = h > 0 ? `${h}px` : 'auto';
            this.behindOverlay.style.zIndex = '30';
            this.behindOverlay.style.pointerEvents = 'none';
        } else {
            this.behindOverlay.style.display = 'none';
        }
    }

    syncControlsParent(isBehind) {
        const target = isBehind ? this.behindOverlay : this.imageWrapper;
        if (!target) return;
        if (this.pill && this.pill.parentElement !== target) {
            target.appendChild(this.pill);
        }
        if (this.moveHandle && this.moveHandle.parentElement !== target) {
            target.appendChild(this.moveHandle);
        }
        this.handles.forEach((h) => {
            if (h.parentElement !== target) {
                target.appendChild(h);
            }
        });
    }

    updateLayout() {
        const attrs = this.node?.attrs || {};
        const wrap = attrs.wrap || 'inline';
        const floatSide = attrs.float === 'right' ? 'right' : 'left';
        const posMode = attrs.posMode === 'page' ? 'page' : 'paragraph';
        const offsetX = Number(attrs.offsetX || 0);
        const offsetY = Number(attrs.offsetY || 0);
        const distT = attrs.distT != null ? Number(attrs.distT) : 8;
        const distB = attrs.distB != null ? Number(attrs.distB) : 8;
        const distL = attrs.distL != null ? Number(attrs.distL) : 14;
        const distR = attrs.distR != null ? Number(attrs.distR) : 14;
        const zOrder = Number(attrs.zOrder || 0);
        const w = typeof attrs.width === 'number' ? attrs.width : 100;
        const a = attrs.textAlign || 'center';
        const editable = this.isEditable();

        const isFreeWrap = wrap === 'behind' || wrap === 'front';
        const isFloatWrap = wrap === 'square' || wrap === 'tight' || wrap === 'through';

        this.dom.dataset.align = a;
        this.dom.dataset.wrap = wrap;
        this.dom.dataset.posMode = posMode;
        if (isFloatWrap) {
            this.dom.dataset.float = floatSide;
        } else {
            delete this.dom.dataset.float;
        }

        this.syncControlsParent(wrap === 'behind');

        if (isFreeWrap) {
            this.dom.style.margin = '0';
            this.dom.style.height = '0px';
            this.dom.style.clear = 'none';
            this.dom.style.cssFloat = 'none';
            this.dom.style.removeProperty('width');
            this.dom.style.position = posMode === 'page' ? 'static' : 'relative';

            this.imageBox.style.position = 'absolute';
            this.imageBox.style.left = `${offsetX}px`;
            this.imageBox.style.top = `${offsetY}px`;
            this.imageBox.style.width = `${w}%`;
            this.imageBox.style.marginLeft = '0px';
            this.imageBox.style.marginRight = '0px';
            this.imageBox.style.zIndex = wrap === 'behind' ? String(-1 + zOrder) : String(25 + zOrder);
            this.imageBox.style.pointerEvents = wrap === 'behind' ? 'none' : 'auto';
            this.img.style.pointerEvents = wrap === 'behind' ? 'none' : 'auto';
            if (!this.imageWrapper.classList.contains('is-loading')) {
                this.img.style.opacity = wrap === 'behind' ? '0.9' : '1';
            }

            if (wrap === 'behind' && !this.isSelected) {
                this.behindSelectBtn.style.display = 'inline-flex';
                this.behindSelectBtn.style.position = 'absolute';
                this.behindSelectBtn.style.left = `${offsetX + 6}px`;
                this.behindSelectBtn.style.top = `${offsetY + 6}px`;
                this.behindSelectBtn.style.zIndex = '35';
                this.behindSelectBtn.style.pointerEvents = 'auto';
            } else {
                this.behindSelectBtn.style.display = 'none';
            }

            this.anchorBadge.style.display =
                this.isSelected && editable && posMode === 'paragraph' ? 'inline-flex' : 'none';

            this.syncBehindOverlayGeometry();
        } else if (isFloatWrap) {
            this.behindSelectBtn.style.display = 'none';
            this.anchorBadge.style.display = 'none';
            this.behindOverlay.style.display = 'none';

            this.dom.style.height = '';
            this.dom.style.position = 'relative';
            this.dom.style.clear = 'none';
            this.dom.style.cssFloat = floatSide;
            this.dom.style.setProperty('width', `${w}%`, 'important');
            this.dom.style.margin =
                floatSide === 'left'
                    ? `${distT}px ${distR}px ${distB}px 0px`
                    : `${distT}px 0px ${distB}px ${distL}px`;

            this.imageBox.style.position = 'relative';
            this.imageBox.style.left = '';
            this.imageBox.style.top = '';
            this.imageBox.style.width = '100%';
            this.imageBox.style.marginLeft = '0px';
            this.imageBox.style.marginRight = '0px';
            this.imageBox.style.zIndex = '';
            this.imageBox.style.pointerEvents = 'auto';
            this.img.style.pointerEvents = 'auto';
            if (!this.imageWrapper.classList.contains('is-loading')) {
                this.img.style.opacity = '1';
            }
        } else {
            // inline / topBottom
            this.behindSelectBtn.style.display = 'none';
            this.anchorBadge.style.display = 'none';
            this.behindOverlay.style.display = 'none';

            this.dom.style.height = '';
            this.dom.style.position = 'relative';
            this.dom.style.clear = 'both';
            this.dom.style.cssFloat = 'none';
            this.dom.style.margin = '12px 0';
            this.dom.style.removeProperty('width');

            let marginLeft = '0%';
            if (a === 'center') {
                marginLeft = ((100 - w) / 2) + '%';
            } else if (a === 'right') {
                marginLeft = (100 - w) + '%';
            }

            this.imageBox.style.position = 'relative';
            this.imageBox.style.left = '';
            this.imageBox.style.top = '';
            this.imageBox.style.width = `${w}%`;
            this.imageBox.style.marginLeft = marginLeft;
            this.imageBox.style.marginRight = 'auto';
            this.imageBox.style.zIndex = '';
            this.imageBox.style.pointerEvents = 'auto';
            this.img.style.pointerEvents = 'auto';
            if (!this.imageWrapper.classList.contains('is-loading')) {
                this.img.style.opacity = '1';
            }
        }
    }

    updateDimensionsAndAlignment(width, align) {
        if (typeof width === 'number') {
            this.node.attrs.width = width;
        }
        if (align) {
            this.node.attrs.textAlign = align;
        }
        this.updateLayout();
    }

    initSelectionEvents() {
        const forceNodeSelection = (pos) => {
            if (typeof pos === 'number' && this.view && this.view.state) {
                try {
                    const NodeSel = NodeSelection || this.view.state.selection.constructor;
                    const tr = this.view.state.tr.setSelection(
                        NodeSel.create(this.view.state.doc, pos)
                    );
                    this.view.dispatch(tr);
                } catch (_) {}
            }
            const blurActive = () => {
                const active = document.activeElement;
                if (active && active.isContentEditable && !active.closest('.veyra-image-node')) {
                    active.blur();
                }
            };
            blurActive();
            setTimeout(blurActive, 0);
            setTimeout(blurActive, 50);
        };

        const selectBehindFromBtn = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            const pos = this.getResolvedPos();
            if (this.isEditable()) {
                forceNodeSelection(pos);
            }
            requestAnimationFrame(() => this.notifyNativeRect(pos));
        };

        this.behindSelectBtn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        this.behindSelectBtn.addEventListener('click', selectBehindFromBtn);

        const selectNodeAtPos = (e) => {
            const target = e.target;
            if (
                target.closest('.veyra-figcaption-input') ||
                target.closest('.resize-handle') ||
                target.closest('.veyra-figcaption-text') ||
                target.closest('.veyra-image-move-handle') ||
                target.closest('.veyra-image-behind-select-btn') ||
                target.closest('.veyra-image-anchor-badge')
            ) {
                return;
            }

            if ((this.node?.attrs?.wrap || 'inline') === 'behind') {
                return;
            }

            if (target !== this.img && target !== this.imageWrapper && (!this.imageWrapper || !this.imageWrapper.contains(target))) {
                return;
            }

            e.preventDefault();
            e.stopImmediatePropagation();
            forceNodeSelection(this.getResolvedPos());
        };

        // CAPTURE phase exclusivamente en el IMG y en el imageWrapper
        this.img.addEventListener('pointerdown', selectNodeAtPos, { capture: true });
        this.imageWrapper.addEventListener('pointerdown', selectNodeAtPos, { capture: true });
    }

    initResizeEvents() {
        this.handles.forEach(handle => {
            let isDragging = false;

            const startResize = (e, clientX) => {
                if (!this.isEditable()) return;

                e.preventDefault();
                e.stopPropagation();

                isDragging = true;
                this.dom.classList.add('is-resizing');

                const dir = handle.dataset.direction;
                const startX = clientX;
                const startWidthPx = this.imageBox.offsetWidth || this.imageWrapper.offsetWidth;
                const pmEl = this.dom.closest('.ProseMirror') || this.dom.parentElement;
                const containerWidthPx =
                    (this.node?.attrs?.wrap === 'behind' || this.node?.attrs?.wrap === 'front')
                        ? (pmEl?.clientWidth || window.innerWidth || 360)
                        : (this.dom.offsetWidth || pmEl?.clientWidth || window.innerWidth || 360);
                const wrap = this.node?.attrs?.wrap || 'inline';
                const isFreeWrap = wrap === 'behind' || wrap === 'front';
                const isFloatWrap = wrap === 'square' || wrap === 'tight' || wrap === 'through';
                const textAlign = this.dom.dataset.align || this.node.attrs.textAlign || 'center';
                const isRightHandle = dir === 'ne' || dir === 'se';
                const startOffsetX = Number(this.node?.attrs?.offsetX || 0);
                const multiplier = !isFreeWrap && !isFloatWrap && textAlign === 'center' ? 2 : 1;

                let currentPct = this.node.attrs.width || Math.round((startWidthPx / containerWidthPx) * 100);
                let lastAppliedPct = currentPct;
                let finalLeftOffset = startOffsetX;

                if (this.pill) {
                    this.pill.textContent = currentPct + '%';
                }

                const handleMove = (x) => {
                    if (!isDragging || !this.isEditable()) return;
                    const deltaX = x - startX;
                    const effectiveDelta = isRightHandle ? deltaX : -deltaX;
                    const newWidthPx = startWidthPx + (effectiveDelta * multiplier);
                    let pct = (newWidthPx / containerWidthPx) * 100;
                    pct = Math.max(15, Math.min(100, pct));
                    currentPct = Math.round(pct);
                    lastAppliedPct = currentPct;

                    if (isFreeWrap) {
                        const actualWidthPx = (currentPct / 100) * containerWidthPx;
                        const shiftX = !isRightHandle ? Math.round(startWidthPx - actualWidthPx) : 0;
                        finalLeftOffset = Math.round(startOffsetX + shiftX);
                        this.imageBox.style.width = `${currentPct}%`;
                        this.imageBox.style.left = `${finalLeftOffset}px`;
                        if (wrap === 'behind' && this.behindOverlay) {
                            this.behindOverlay.style.width = `${currentPct}%`;
                            this.behindOverlay.style.left = `${finalLeftOffset}px`;
                            const h = this.imageWrapper.offsetHeight || 0;
                            if (h > 0) this.behindOverlay.style.height = `${h}px`;
                        }
                    } else if (isFloatWrap) {
                        this.dom.style.setProperty('width', `${currentPct}%`, 'important');
                    } else {
                        let marginLeft = '0%';
                        if (textAlign === 'center') {
                            marginLeft = ((100 - currentPct) / 2) + '%';
                        } else if (textAlign === 'right') {
                            marginLeft = (100 - currentPct) + '%';
                        }
                        this.imageBox.style.width = `${currentPct}%`;
                        this.imageBox.style.marginLeft = marginLeft;
                    }

                    if (this.pill) {
                        this.pill.textContent = currentPct + '%';
                    }
                };

                const finishResize = () => {
                    if (!isDragging) return;
                    isDragging = false;

                    cleanup();

                    const nextAttrs = {
                        ...this.node.attrs,
                        width: lastAppliedPct,
                        style: `width: ${lastAppliedPct}%; height: auto;`,
                    };
                    if (isFreeWrap && !isRightHandle) {
                        nextAttrs.offsetX = finalLeftOffset;
                    }

                    this.node.attrs.width = lastAppliedPct;
                    if (isFreeWrap && !isRightHandle) {
                        this.node.attrs.offsetX = finalLeftOffset;
                    }
                    this.dom.classList.remove('is-resizing');
                    this.updateLayout();

                    const pos = this.getResolvedPos();
                    if (typeof pos === 'number' && this.view && this.view.state) {
                        const tr = this.view.state.tr.setNodeMarkup(pos, undefined, nextAttrs);
                        this.view.dispatch(tr);
                    }
                    requestAnimationFrame(() => this.notifyNativeRect(pos));
                };

                const onTouchMove = (moveEvt) => {
                    moveEvt.preventDefault();
                    if (moveEvt.touches && moveEvt.touches.length > 0) {
                        handleMove(moveEvt.touches[0].clientX);
                    }
                };

                const onTouchEnd = (endEvt) => {
                    endEvt.preventDefault();
                    finishResize();
                };

                const onPointerMove = (moveEvt) => {
                    moveEvt.preventDefault();
                    handleMove(moveEvt.clientX);
                };

                const onPointerUp = (upEvt) => {
                    try {
                        handle.releasePointerCapture(upEvt.pointerId);
                    } catch (_) {}
                    finishResize();
                };

                const cleanup = () => {
                    window.removeEventListener('touchmove', onTouchMove, { capture: true, passive: false });
                    window.removeEventListener('touchend', onTouchEnd, { capture: true });
                    window.removeEventListener('touchcancel', onTouchEnd, { capture: true });

                    window.removeEventListener('pointermove', onPointerMove);
                    window.removeEventListener('pointerup', onPointerUp);
                    window.removeEventListener('pointercancel', onPointerUp);
                };

                window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
                window.addEventListener('touchend', onTouchEnd, { capture: true });
                window.addEventListener('touchcancel', onTouchEnd, { capture: true });

                window.addEventListener('pointermove', onPointerMove);
                window.addEventListener('pointerup', onPointerUp);
                window.addEventListener('pointercancel', onPointerUp);
            };

            handle.addEventListener('touchstart', (e) => {
                if (!this.isEditable()) return;
                if (e.touches && e.touches.length > 0) {
                    startResize(e, e.touches[0].clientX);
                }
            }, { passive: false });

            handle.addEventListener('pointerdown', (e) => {
                if (!this.isEditable()) return;
                if (e.pointerType === 'touch') {
                    return;
                }
                try {
                    handle.setPointerCapture(e.pointerId);
                } catch (_) {}
                startResize(e, e.clientX);
            });
        });
    }

    initMoveEvents() {
        const startMove = (e, startClientX, startClientY) => {
            if (!this.isEditable() || this.isEditingCaption) return;
            const sourcePos = this.getResolvedPos();
            if (typeof sourcePos !== 'number') return;

            const sourceNode = this.view.state.doc.nodeAt(sourcePos);
            if (!sourceNode || sourceNode.type.name !== 'image') return;

            e.preventDefault();
            e.stopPropagation();

            const wrap = sourceNode.attrs.wrap || 'inline';
            const posMode = sourceNode.attrs.posMode === 'page' ? 'page' : 'paragraph';
            const floatSide = sourceNode.attrs.float === 'right' ? 'right' : 'left';
            const isFreeWrap = wrap === 'behind' || wrap === 'front';
            const isFloatWrap = wrap === 'square' || wrap === 'tight' || wrap === 'through';
            const startOffsetX = Number(sourceNode.attrs.offsetX || 0);
            const startOffsetY = Number(sourceNode.attrs.offsetY || 0);

            let draggingStarted = false;
            let ghostEl = null;
            let dropLineEl = null;
            let dropLabelEl = null;
            let currentDrop = null;
            let moveRaf = null;
            let latestX = startClientX;
            let latestY = startClientY;

            const clearIndicators = () => {
                if (dropLineEl) {
                    dropLineEl.remove();
                    dropLineEl = null;
                }
                if (dropLabelEl) {
                    dropLabelEl.remove();
                    dropLabelEl = null;
                }
            };

            const updateFlowVisuals = (cx, cy) => {
                if (ghostEl) {
                    ghostEl.style.left = `${cx - ghostEl.offsetWidth / 2}px`;
                    ghostEl.style.top = `${cy - 24}px`;
                }
                const resolved = resolveImageDropTarget(
                    this.view,
                    cx,
                    cy,
                    sourcePos,
                    sourceNode.nodeSize,
                    isFloatWrap
                );
                currentDrop = resolved;
                if (!resolved) {
                    clearIndicators();
                    return;
                }
                if (!dropLineEl) {
                    dropLineEl = document.createElement('div');
                    dropLineEl.className = 'veyra-image-drop-line';
                    document.body.appendChild(dropLineEl);
                }
                dropLineEl.style.left = `${resolved.lineLeft}px`;
                dropLineEl.style.width = `${Math.max(60, resolved.lineWidth)}px`;
                dropLineEl.style.top = `${resolved.lineTop - 1}px`;

                if (isFloatWrap && resolved.floatSide) {
                    if (!dropLabelEl) {
                        dropLabelEl = document.createElement('div');
                        dropLabelEl.className = 'veyra-image-drop-badge';
                        document.body.appendChild(dropLabelEl);
                    }
                    dropLabelEl.textContent =
                        resolved.floatSide === 'left' ? 'Ajustar a la izquierda' : 'Ajustar a la derecha';
                    dropLabelEl.style.top = `${Math.max(8, resolved.lineTop - 26)}px`;
                    dropLabelEl.style.left =
                        resolved.floatSide === 'left'
                            ? `${resolved.lineLeft}px`
                            : `${resolved.lineLeft + Math.max(60, resolved.lineWidth) - 135}px`;
                } else if (dropLabelEl) {
                    dropLabelEl.remove();
                    dropLabelEl = null;
                }
            };

            const updateFreeVisuals = (cx, cy) => {
                const dx = cx - startClientX;
                const dy = cy - startClientY;
                const pmEl = this.dom.closest('.ProseMirror');
                let nextX = Math.round(startOffsetX + dx);
                const nextY = Math.round(startOffsetY + dy);

                if (pmEl && this.imageBox) {
                    const keepVisible = Math.min(64, this.imageBox.offsetWidth || 64);
                    const maxLeft = pmEl.clientWidth - keepVisible;
                    const minLeft = -(this.imageBox.offsetWidth || 0) + keepVisible;
                    nextX = clampNumber(nextX, minLeft, maxLeft);
                }

                if (this.imageBox) {
                    this.imageBox.style.left = `${nextX}px`;
                    this.imageBox.style.top = `${nextY}px`;
                }
                if (wrap === 'behind' && this.behindOverlay) {
                    this.behindOverlay.style.left = `${nextX}px`;
                    this.behindOverlay.style.top = `${nextY}px`;
                }
            };

            const handleMove = (cx, cy) => {
                latestX = cx;
                latestY = cy;
                if (!draggingStarted) {
                    if (Math.hypot(cx - startClientX, cy - startClientY) < 5) return;
                    draggingStarted = true;
                    this.dom.classList.add('is-moving');
                    document.body.classList.add('veyra-image-dragging-active');
                    if (!isFreeWrap && this.imageWrapper) {
                        ghostEl = createImageDragGhost(this.imageWrapper, cx, cy);
                    }
                }
                if (isFreeWrap) {
                    if (moveRaf !== null) return;
                    moveRaf = requestAnimationFrame(() => {
                        moveRaf = null;
                        updateFreeVisuals(latestX, latestY);
                    });
                } else {
                    updateFlowVisuals(latestX, latestY);
                }
            };

            const cleanup = () => {
                window.removeEventListener('touchmove', onTouchMove, { capture: true, passive: false });
                window.removeEventListener('touchend', onTouchEnd, { capture: true });
                window.removeEventListener('touchcancel', onTouchCancel, { capture: true });
                window.removeEventListener('pointermove', onPointerMove, true);
                window.removeEventListener('pointerup', onPointerUp, true);
                window.removeEventListener('pointercancel', onPointerCancel, true);
                if (moveRaf !== null) {
                    cancelAnimationFrame(moveRaf);
                    moveRaf = null;
                }
                clearIndicators();
                if (ghostEl) {
                    ghostEl.remove();
                    ghostEl = null;
                }
                this.dom.classList.remove('is-moving');
                document.body.classList.remove('veyra-image-dragging-active');
            };

            const finishMove = (finalX, finalY, cancelled = false) => {
                const didDrag = draggingStarted;
                const dropInfo = currentDrop;
                cleanup();

                if (!didDrag) return;
                if (cancelled) {
                    if (isFreeWrap) {
                        this.updateLayout();
                    }
                    requestAnimationFrame(() => this.notifyNativeRect(sourcePos));
                    return;
                }

                const { state } = this.view;
                const freshSource = state.doc.nodeAt(sourcePos);
                if (!freshSource || freshSource.type.name !== 'image') return;
                const NodeSel = NodeSelection || state.selection.constructor;

                if (isFreeWrap) {
                    const pmEl = this.dom.closest('.ProseMirror');
                    const dx = finalX - startClientX;
                    const dy = finalY - startClientY;
                    let finalOffsetX = Math.round(startOffsetX + dx);
                    let finalOffsetY = Math.round(startOffsetY + dy);

                    if (pmEl && this.imageBox) {
                        const keepVisible = Math.min(64, this.imageBox.offsetWidth || 64);
                        const maxLeft = pmEl.clientWidth - keepVisible;
                        const minLeft = -(this.imageBox.offsetWidth || 0) + keepVisible;
                        finalOffsetX = clampNumber(finalOffsetX, minLeft, maxLeft);
                    }

                    if (posMode === 'page' || !pmEl || !this.imageBox) {
                        const tr = state.tr.setNodeMarkup(sourcePos, undefined, {
                            ...freshSource.attrs,
                            offsetX: finalOffsetX,
                            offsetY: finalOffsetY,
                        });
                        try {
                            tr.setSelection(NodeSel.create(tr.doc, sourcePos));
                        } catch (_) {}
                        this.view.dispatch(tr);
                        requestAnimationFrame(() => this.notifyNativeRect(sourcePos));
                        return;
                    }

                    const boxRect = this.imageBox.getBoundingClientRect();
                    const { insertPos, blockRect } = resolveAnchorBlockPos(
                        this.view,
                        boxRect.top,
                        sourcePos,
                        freshSource.nodeSize
                    );

                    if (blockRect && insertPos !== sourcePos && insertPos !== sourcePos + freshSource.nodeSize) {
                        const newOffsetX = Math.round(boxRect.left - pmEl.getBoundingClientRect().left);
                        const newOffsetY = Math.round(boxRect.top - blockRect.top);
                        const movedNode = freshSource.type.create({
                            ...freshSource.attrs,
                            offsetX: newOffsetX,
                            offsetY: newOffsetY,
                        });
                        const tr = state.tr;
                        let newPos;
                        if (insertPos > sourcePos) {
                            tr.insert(insertPos, movedNode);
                            tr.delete(sourcePos, sourcePos + freshSource.nodeSize);
                            newPos = insertPos - freshSource.nodeSize;
                        } else {
                            tr.delete(sourcePos, sourcePos + freshSource.nodeSize);
                            tr.insert(insertPos, movedNode);
                            newPos = insertPos;
                        }
                        try {
                            tr.setSelection(NodeSel.create(tr.doc, newPos));
                        } catch (_) {}
                        this.view.dispatch(tr);
                        requestAnimationFrame(() => this.notifyNativeRect(newPos));
                    } else {
                        const tr = state.tr.setNodeMarkup(sourcePos, undefined, {
                            ...freshSource.attrs,
                            offsetX: finalOffsetX,
                            offsetY: finalOffsetY,
                        });
                        try {
                            tr.setSelection(NodeSel.create(tr.doc, sourcePos));
                        } catch (_) {}
                        this.view.dispatch(tr);
                        requestAnimationFrame(() => this.notifyNativeRect(sourcePos));
                    }
                    return;
                }

                // Modo flujo (inline / topBottom / float): mover entre bloques completos
                const target =
                    dropInfo ||
                    resolveImageDropTarget(
                        this.view,
                        finalX,
                        finalY,
                        sourcePos,
                        freshSource.nodeSize,
                        isFloatWrap
                    );
                if (!target) return;

                const { insertPos, floatSide: nextFloatSide } = target;
                const sourceEnd = sourcePos + freshSource.nodeSize;
                const nextAttrs = { ...freshSource.attrs };
                if (isFloatWrap && nextFloatSide) {
                    nextAttrs.float = nextFloatSide;
                    nextAttrs.textAlign = nextFloatSide;
                }

                const tr = state.tr;
                if (insertPos === sourcePos || insertPos === sourceEnd) {
                    if (isFloatWrap && nextFloatSide && nextFloatSide !== floatSide) {
                        tr.setNodeMarkup(sourcePos, undefined, nextAttrs);
                        try {
                            tr.setSelection(NodeSel.create(tr.doc, sourcePos));
                        } catch (_) {}
                        this.view.dispatch(tr);
                    }
                    requestAnimationFrame(() => this.notifyNativeRect(sourcePos));
                    return;
                }

                const movedNode = freshSource.type.create(nextAttrs);
                let newPos;
                if (insertPos > sourcePos) {
                    tr.insert(insertPos, movedNode);
                    tr.delete(sourcePos, sourceEnd);
                    newPos = insertPos - freshSource.nodeSize;
                } else {
                    tr.delete(sourcePos, sourceEnd);
                    tr.insert(insertPos, movedNode);
                    newPos = insertPos;
                }
                try {
                    tr.setSelection(NodeSel.create(tr.doc, newPos));
                } catch (_) {}
                this.view.dispatch(tr);
                requestAnimationFrame(() => this.notifyNativeRect(newPos));
            };

            const onTouchMove = (moveEvt) => {
                moveEvt.preventDefault();
                if (moveEvt.touches && moveEvt.touches.length > 0) {
                    handleMove(moveEvt.touches[0].clientX, moveEvt.touches[0].clientY);
                }
            };
            const onTouchEnd = (endEvt) => {
                endEvt.preventDefault();
                const touch = endEvt.changedTouches && endEvt.changedTouches[0];
                finishMove(touch ? touch.clientX : latestX, touch ? touch.clientY : latestY, false);
            };
            const onTouchCancel = () => {
                finishMove(latestX, latestY, true);
            };
            const onPointerMove = (moveEvt) => {
                moveEvt.preventDefault();
                handleMove(moveEvt.clientX, moveEvt.clientY);
            };
            const onPointerUp = (upEvt) => {
                finishMove(upEvt.clientX, upEvt.clientY, false);
            };
            const onPointerCancel = () => {
                finishMove(latestX, latestY, true);
            };

            window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
            window.addEventListener('touchend', onTouchEnd, { capture: true });
            window.addEventListener('touchcancel', onTouchCancel, { capture: true });
            window.addEventListener('pointermove', onPointerMove, true);
            window.addEventListener('pointerup', onPointerUp, true);
            window.addEventListener('pointercancel', onPointerCancel, true);
        };

        this.moveHandle.addEventListener('touchstart', (e) => {
            if (!this.isEditable()) return;
            if (e.touches && e.touches.length > 0) {
                startMove(e, e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: false });

        this.moveHandle.addEventListener('pointerdown', (e) => {
            if (!this.isEditable() || e.pointerType === 'touch') return;
            startMove(e, e.clientX, e.clientY);
        });
    }

    renderCaption() {
        this.captionContainer.innerHTML = '';
        const caption = this.node.attrs.caption;
        const hasContent = typeof caption === 'string' && caption.trim().length > 0;

        if (this.isEditingCaption && this.isEditable()) {
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'veyra-figcaption-input';
            input.placeholder = 'Escribe un pie de foto...';
            input.value = caption || '';

            input.addEventListener('blur', () => {
                this.commitCaption(input.value);
            });

            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    input.blur();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    this.cancelCaption();
                }
            });

            this.captionContainer.appendChild(input);

            setTimeout(() => {
                input.focus();
                const len = input.value.length;
                input.setSelectionRange(len, len);
            }, 0);
        } else if (hasContent) {
            const textDiv = document.createElement('div');
            textDiv.className = 'veyra-figcaption-text';
            textDiv.textContent = caption;

            if (this.isEditable()) {
                textDiv.style.cursor = 'text';
                textDiv.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.toggleCaption();
                });
            }

            this.captionContainer.appendChild(textDiv);
        }
    }

    commitCaption(value) {
        if (!this.isEditable()) {
            this.isEditingCaption = false;
            this.renderCaption();
            this.updateLayout();
            return;
        }

        const trimmed = (value || '').trim();
        const newCaption = trimmed.length > 0 ? trimmed : null;
        const currentCaption = this.node.attrs.caption || null;

        if (newCaption !== currentCaption) {
            const pos = this.getResolvedPos();
            if (typeof pos === 'number' && this.view && this.view.state) {
                const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
                    ...this.node.attrs,
                    caption: newCaption
                });
                this.view.dispatch(tr);
            }
        }
        this.isEditingCaption = false;
        this.renderCaption();
        this.updateLayout();
        requestAnimationFrame(() => this.notifyNativeRect());
    }

    cancelCaption() {
        this.isEditingCaption = false;
        this.renderCaption();
        this.updateLayout();
        requestAnimationFrame(() => this.notifyNativeRect());
    }

    toggleCaption() {
        if (!this.isEditable()) return;
        if (this.isEditingCaption) {
            this.cancelCaption();
        } else {
            this.isEditingCaption = true;
            this.renderCaption();
            this.updateLayout();
            requestAnimationFrame(() => this.notifyNativeRect());
        }
    }

    applyWidth(pct) {
        this.node.attrs.width = pct || 100;
        this.updateLayout();
    }

    applyAlign(align) {
        this.node.attrs.textAlign = align || 'center';
        this.updateLayout();
    }

    update(node) {
        if (node.type.name !== 'image') return false;
        this.node = node;

        const editable = this.isEditable();
        this.dom.dataset.editable = String(editable);
        this.dom.classList.toggle('is-readonly', !editable);

        const currentRawSrc = this.img.dataset.veyraUri || this.img.getAttribute('src') || '';
        const nextRawSrc = node.attrs.src || '';
        if (currentRawSrc !== nextRawSrc) {
            this.resolveCurrentSrc(nextRawSrc, false);
        }
        if (node.attrs.alt) {
            this.img.alt = node.attrs.alt;
        } else {
            this.img.removeAttribute('alt');
        }

        if (!this.dom.classList.contains('is-resizing') && !this.dom.classList.contains('is-moving')) {
            this.updateLayout();
        }

        if (!this.isEditingCaption) {
            this.renderCaption();
        }
        return true;
    }

    showErrorState(errMsg) {
        if (this.imageWrapper) {
            this.imageWrapper.classList.remove('is-loading');
        }
        if (this.img) {
            this.img.style.setProperty('display', 'none', 'important');
        }
        if (this.errorTextEl && errMsg) {
            this.errorTextEl.textContent = 'No se pudo cargar la imagen';
        }
        if (this.errorOverlay) {
            this.errorOverlay.style.display = 'flex';
        }
    }

    hideErrorState() {
        if (this.errorOverlay) {
            this.errorOverlay.style.display = 'none';
        }
        if (this.img) {
            this.img.style.removeProperty('display');
        }
    }

    resolveCurrentSrc(rawSrc, forceRefresh = false) {
        const srcStr = typeof rawSrc === 'string' ? rawSrc : '';
        this.hideErrorState();
        if (srcStr.startsWith(VEYRA_SCHEME) || !this.img.complete) {
            this.imageWrapper.classList.add('is-loading');
            this.img.style.opacity = '0';
        } else {
            this.imageWrapper.classList.remove('is-loading');
            this.img.style.opacity = (this.node?.attrs?.wrap === 'behind') ? '0.9' : '1';
        }

        applyResolvedImageSrc(this.img, srcStr, forceRefresh, {
            onError: (errMsg) => {
                if ((this.img?.dataset?.veyraUri || '') !== srcStr) return;
                this.showErrorState(errMsg);
            },
        });
    }

    selectNode() {
        this.isSelected = true;
        const editable = this.isEditable();
        this.dom.dataset.selected = 'true';
        this.dom.dataset.editable = String(editable);
        this.dom.classList.add('is-selected');
        this.dom.classList.toggle('is-readonly', !editable);
        this.updateLayout();
    }

    deselectNode() {
        this.isSelected = false;
        this.dom.dataset.selected = 'false';
        this.dom.classList.remove('is-selected');
        if (this.isEditingCaption) {
            this.cancelCaption();
        }
        this.updateLayout();
    }

    stopEvent(event) {
        const target = event.target;
        if (target) {
            if (
                target.closest &&
                (target.closest('.veyra-figcaption-input') ||
                    target.closest('.resize-handle') ||
                    target.closest('.veyra-image-move-handle') ||
                    target.closest('.veyra-image-behind-select-btn') ||
                    target.closest('.veyra-image-anchor-badge') ||
                    target.closest('.veyra-image-behind-overlay') ||
                    target.closest('.veyra-image-error-overlay') ||
                    target.closest('.veyra-image-retry-btn'))
            ) {
                return true;
            }
            if (
                target.classList &&
                (target.classList.contains('veyra-figcaption-input') ||
                    target.classList.contains('resize-handle') ||
                    target.classList.contains('veyra-image-move-handle') ||
                    target.classList.contains('veyra-image-behind-select-btn') ||
                    target.classList.contains('veyra-image-anchor-badge') ||
                    target.classList.contains('veyra-image-behind-overlay') ||
                    target.classList.contains('veyra-image-error-overlay') ||
                    target.classList.contains('veyra-image-retry-btn'))
            ) {
                return true;
            }
        }
        return false;
    }

    ignoreMutation() {
        return true;
    }

    destroy() {
    }
}

export const createImageNodeView = (node, view, getPos) => new ImageNodeView(node, view, getPos);
