import Image from '@tiptap/extension-image';
import { createImageNodeView } from './image-nodeview.js';

const VALID_WRAP_MODES = new Set([
    'inline',
    'square',
    'tight',
    'through',
    'topBottom',
    'behind',
    'front',
]);

function parseNumberAttr(value, fallback, min = -2000, max = 5000) {
    if (value === null || value === '') return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, Math.round(parsed)));
}

function parseNullableIntAttr(value) {
    if (value === null || value === '') return null;
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export const CustomImage = Image.extend({
    name: 'image',

    addStorage() {
        return { editingCaptionPos: null };
    },

    addNodeView() {
        return ({ node, editor, getPos }) =>
            createImageNodeView(node, editor.view, getPos);
    },

    parseHTML() {
        return [
            // Regla 1: <figure data-text-align="X"><img ...></figure>
            {
                tag: 'figure[data-text-align]',
                getAttrs: (figure) => {
                    const img = figure.querySelector('img');
                    if (!img) return false;
                    let width = null;
                    const widthAttr = img.getAttribute('width') || img.getAttribute('data-width');
                    if (widthAttr) {
                        const parsed = parseInt(widthAttr, 10);
                        if (!isNaN(parsed) && parsed > 0 && parsed <= 100) width = parsed;
                    }
                    if (!width) {
                        const style = img.getAttribute('style') || '';
                        const match = style.match(/width:\s*(\d+)%/i);
                        if (match && match[1]) {
                            const parsed = parseInt(match[1], 10);
                            if (!isNaN(parsed) && parsed > 0 && parsed <= 100) width = parsed;
                        }
                    }
                    const caption =
                        img.getAttribute('data-caption') ||
                        figure.querySelector('figcaption')?.textContent?.trim() ||
                        null;
                    const textAlign = figure.getAttribute('data-text-align') || null;
                    const rawWrap = img.getAttribute('data-wrap') || figure.getAttribute('data-wrap');
                    const wrap = rawWrap && VALID_WRAP_MODES.has(rawWrap) ? rawWrap : 'inline';
                    const rawFloat = img.getAttribute('data-float') || figure.getAttribute('data-float');
                    const floatSide = rawFloat === 'right' ? 'right' : 'left';
                    const rawPosMode = img.getAttribute('data-pos-mode') || figure.getAttribute('data-pos-mode');
                    const posMode = rawPosMode === 'page' ? 'page' : 'paragraph';

                    return {
                        src: img.getAttribute('src'),
                        alt: img.getAttribute('alt') || null,
                        title: img.getAttribute('title') || null,
                        width,
                        caption,
                        textAlign,
                        wrap,
                        float: floatSide,
                        posMode,
                        offsetX: parseNumberAttr(img.getAttribute('data-offset-x'), 0, -1000, 3000),
                        offsetY: parseNumberAttr(img.getAttribute('data-offset-y'), 0, -2000, 10000),
                        distT: parseNumberAttr(img.getAttribute('data-dist-t'), 8, 0, 120),
                        distB: parseNumberAttr(img.getAttribute('data-dist-b'), 8, 0, 120),
                        distL: parseNumberAttr(img.getAttribute('data-dist-l'), 14, 0, 120),
                        distR: parseNumberAttr(img.getAttribute('data-dist-r'), 14, 0, 120),
                        zOrder: parseNumberAttr(img.getAttribute('data-z-order'), 0, -5, 5),
                        sheetIndex: parseNullableIntAttr(img.getAttribute('data-sheet-index')),
                        style: width ? `width: ${width}%; height: auto;` : (img.getAttribute('style') || null),
                    };
                },
                priority: 60,
            },
            // Regla 2: <img> directo (comportamiento actual)
            {
                tag: 'img[src]',
            },
        ];
    },

    addAttributes() {
        return {
            ...this.parent?.(),
            width: {
                default: null,
                parseHTML: element => {
                    const widthAttr = element.getAttribute('width') || element.getAttribute('data-width');
                    if (widthAttr) {
                        const parsed = parseInt(widthAttr, 10);
                        if (!isNaN(parsed) && parsed > 0 && parsed <= 100) {
                            return parsed;
                        }
                    }
                    const style = element.getAttribute('style') || '';
                    const match = style.match(/width:\s*(\d+)%/i);
                    if (match && match[1]) {
                        const parsed = parseInt(match[1], 10);
                        if (!isNaN(parsed) && parsed > 0 && parsed <= 100) {
                            return parsed;
                        }
                    }
                    return null;
                },
                renderHTML: attributes => {
                    if (!attributes.width) {
                        return {};
                    }
                    return {
                        width: String(attributes.width),
                        'data-width': String(attributes.width),
                    };
                }
            },
            caption: {
                default: null,
                parseHTML: element => {
                    return element.getAttribute('data-caption') || null;
                },
                renderHTML: attributes => {
                    if (!attributes.caption) {
                        return {};
                    }
                    return {
                        'data-caption': attributes.caption
                    };
                }
            },
            wrap: {
                default: 'inline',
                parseHTML: element => {
                    const raw = element.getAttribute('data-wrap');
                    return raw && VALID_WRAP_MODES.has(raw) ? raw : 'inline';
                },
                renderHTML: attributes => {
                    const val = attributes.wrap;
                    if (!val || val === 'inline') return {};
                    return { 'data-wrap': val };
                }
            },
            float: {
                default: 'left',
                parseHTML: element => {
                    const raw = element.getAttribute('data-float');
                    return raw === 'right' ? 'right' : 'left';
                },
                renderHTML: attributes => {
                    const val = attributes.float;
                    if (!val || val === 'left') return {};
                    return { 'data-float': val };
                }
            },
            posMode: {
                default: 'paragraph',
                parseHTML: element => {
                    const raw = element.getAttribute('data-pos-mode');
                    return raw === 'page' ? 'page' : 'paragraph';
                },
                renderHTML: attributes => {
                    const val = attributes.posMode;
                    if (!val || val === 'paragraph') return {};
                    return { 'data-pos-mode': val };
                }
            },
            offsetX: {
                default: 0,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-offset-x'), 0, -1000, 3000),
                renderHTML: attributes => {
                    const val = Number(attributes.offsetX || 0);
                    if (!val) return {};
                    return { 'data-offset-x': String(Math.round(val)) };
                }
            },
            offsetY: {
                default: 0,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-offset-y'), 0, -2000, 10000),
                renderHTML: attributes => {
                    const val = Number(attributes.offsetY || 0);
                    if (!val) return {};
                    return { 'data-offset-y': String(Math.round(val)) };
                }
            },
            distT: {
                default: 8,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-dist-t'), 8, 0, 120),
                renderHTML: attributes => {
                    const val = attributes.distT;
                    if (val == null || Number(val) === 8) return {};
                    return { 'data-dist-t': String(Math.round(Number(val))) };
                }
            },
            distB: {
                default: 8,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-dist-b'), 8, 0, 120),
                renderHTML: attributes => {
                    const val = attributes.distB;
                    if (val == null || Number(val) === 8) return {};
                    return { 'data-dist-b': String(Math.round(Number(val))) };
                }
            },
            distL: {
                default: 14,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-dist-l'), 14, 0, 120),
                renderHTML: attributes => {
                    const val = attributes.distL;
                    if (val == null || Number(val) === 14) return {};
                    return { 'data-dist-l': String(Math.round(Number(val))) };
                }
            },
            distR: {
                default: 14,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-dist-r'), 14, 0, 120),
                renderHTML: attributes => {
                    const val = attributes.distR;
                    if (val == null || Number(val) === 14) return {};
                    return { 'data-dist-r': String(Math.round(Number(val))) };
                }
            },
            zOrder: {
                default: 0,
                parseHTML: element => parseNumberAttr(element.getAttribute('data-z-order'), 0, -5, 5),
                renderHTML: attributes => {
                    const val = Number(attributes.zOrder || 0);
                    if (!val) return {};
                    return { 'data-z-order': String(Math.round(val)) };
                }
            },
            sheetIndex: {
                default: null,
                parseHTML: element => parseNullableIntAttr(element.getAttribute('data-sheet-index')),
                renderHTML: attributes => {
                    if (attributes.sheetIndex == null) return {};
                    return { 'data-sheet-index': String(attributes.sheetIndex) };
                }
            },
            style: {
                default: null,
                parseHTML: element => element.getAttribute('style'),
                renderHTML: attributes => {
                    // Si width existe, renderiza style con porcentaje para compatibilidad total
                    if (attributes.width) {
                        return { style: `width: ${attributes.width}%; height: auto;` };
                    }
                    if (attributes.style) {
                        return { style: attributes.style };
                    }
                    return {};
                }
            }
        };
    }
}).configure({
    inline: false,
    allowBase64: false
});
