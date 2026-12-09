import { useStore } from '../store/useStore';
import { useResolvedTheme } from './useResolvedTheme';

export type AccentTheme = 'teal' | 'blue' | 'purple' | 'red' | 'green' | 'amber' | 'pink';

export const VALID_ACCENT_THEMES: readonly AccentTheme[] = ['teal', 'blue', 'purple', 'red', 'green', 'amber', 'pink'];
export const FREE_ACCENT_THEMES: readonly AccentTheme[] = ['teal'];

export function isAccentThemePro(theme: AccentTheme): boolean {
    return !FREE_ACCENT_THEMES.includes(theme);
}

export function isValidAccentTheme(value: unknown): value is AccentTheme {
    return typeof value === 'string' && VALID_ACCENT_THEMES.includes(value as AccentTheme);
}

export interface AccentPalette {
    primary: string;       // Color principal del acento
    primaryMuted: string;  // Versión suave para fondos
    primaryBg: string;     // Fondo muy tenue
}

const ACCENT_PALETTES: Record<AccentTheme, { light: AccentPalette; dark: AccentPalette }> = {
    teal: {
        light: { primary: '#0D9488', primaryMuted: '#5EEAD4', primaryBg: 'rgba(13, 148, 136, 0.08)' },
        dark: { primary: '#2DD4BF', primaryMuted: '#0F766E', primaryBg: 'rgba(45, 212, 191, 0.12)' },
    },
    purple: {
        light: { primary: '#8B5CF6', primaryMuted: '#C4B5FD', primaryBg: 'rgba(139, 92, 246, 0.08)' },
        dark: { primary: '#A78BFA', primaryMuted: '#7C3AED', primaryBg: 'rgba(167, 139, 250, 0.12)' },
    },
    blue: {
        light: { primary: '#3B82F6', primaryMuted: '#93C5FD', primaryBg: 'rgba(59, 130, 246, 0.08)' },
        dark: { primary: '#60A5FA', primaryMuted: '#2563EB', primaryBg: 'rgba(96, 165, 250, 0.12)' },
    },
    red: {
        light: { primary: '#E11D48', primaryMuted: '#FDA4AF', primaryBg: 'rgba(225, 29, 72, 0.08)' },
        dark: { primary: '#FB7185', primaryMuted: '#BE123C', primaryBg: 'rgba(251, 113, 133, 0.12)' },
    },
    green: {
        light: { primary: '#10B981', primaryMuted: '#6EE7B7', primaryBg: 'rgba(16, 185, 129, 0.08)' },
        dark: { primary: '#34D399', primaryMuted: '#059669', primaryBg: 'rgba(52, 211, 153, 0.12)' },
    },
    amber: {
        light: { primary: '#F59E0B', primaryMuted: '#FCD34D', primaryBg: 'rgba(245, 158, 11, 0.08)' },
        dark: { primary: '#FBBF24', primaryMuted: '#D97706', primaryBg: 'rgba(251, 191, 36, 0.12)' },
    },
    pink: {
        light: { primary: '#EC4899', primaryMuted: '#F9A8D4', primaryBg: 'rgba(236, 72, 153, 0.08)' },
        dark: { primary: '#F472B6', primaryMuted: '#DB2777', primaryBg: 'rgba(244, 114, 182, 0.12)' },
    },
};

export const ACCENT_OPTIONS: { key: AccentTheme; lightColor: string; darkColor: string }[] = [
    { key: 'teal', lightColor: '#0D9488', darkColor: '#2DD4BF' },
    { key: 'blue', lightColor: '#3B82F6', darkColor: '#60A5FA' },
    { key: 'purple', lightColor: '#8B5CF6', darkColor: '#A78BFA' },
    { key: 'red', lightColor: '#E11D48', darkColor: '#FB7185' },
    { key: 'green', lightColor: '#10B981', darkColor: '#34D399' },
    { key: 'amber', lightColor: '#F59E0B', darkColor: '#FBBF24' },
    { key: 'pink', lightColor: '#EC4899', darkColor: '#F472B6' },
];

export function getAccentPalette(accentTheme: AccentTheme, mode: 'light' | 'dark'): AccentPalette {
    return ACCENT_PALETTES[accentTheme]?.[mode] ?? ACCENT_PALETTES.teal[mode];
}

export function useAccentColor(): AccentPalette & { accent: string } {
    const { resolvedTheme, isAmoled } = useResolvedTheme();
    const accentTheme = useStore(state => state.accentTheme);
    const palette = getAccentPalette(accentTheme || 'teal', resolvedTheme);

    // En AMOLED (sobre negro puro #000000), un fondo al 12% puede ser muy tenue.
    // Usamos ~16% únicamente cuando isAmoled, sin tocar los valores de accentColors.ts para dark normal.
    if (isAmoled && palette.primaryBg.includes('0.12)')) {
        return {
            ...palette,
            primaryBg: palette.primaryBg.replace('0.12)', '0.16)'),
            accent: palette.primary,
        };
    }

    return { ...palette, accent: palette.primary };
}
