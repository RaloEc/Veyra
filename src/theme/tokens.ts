/**
 * Kuraly Design System — Tokens
 */

export const KURALY_TOKENS = {
    // ─── Radii ─────────────────────────────────────────────────────────────
    radii: {
        none: 0,
        sm: 6,       // Small elements, tags, micro badges
        md: 10,      // Inputs, standard cards, buttons
        lg: 14,      // Large containers, main modal sheets
        xl: 20,      // Floating panels
        pill: 999,   // Badges, circular icon buttons, floating pills
    },

    // ─── Spacing ───────────────────────────────────────────────────────────
    spacing: {
        none: 0,
        xs: 4,
        sm: 8,
        md: 12,
        lg: 16,
        xl: 20,
        '2xl': 24,
        '3xl': 32,
        '4xl': 40,
    },

    // ─── Motion (Duration in ms) ───────────────────────────────────────────
    motion: {
        fast: 140,     // Quick toggle, micro feedback, button tap
        normal: 200,   // Standard transitions, dropdowns, expand/collapse
        slow: 280,     // Modal enter/leave, full screen transitions
    },

    // ─── Typography Sizes & Weights ────────────────────────────────────────
    typography: {
        fontFamilyDisplay: 'Plus Jakarta Sans',
        fontFamily: 'Inter',
        fontFamilyMono: 'JetBrains Mono',
        display: {
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 28,
            lineHeight: 34,
            fontWeight: '700' as const,
            letterSpacing: -0.3,
        },
        h1: {
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 22,
            lineHeight: 28,
            fontWeight: '700' as const,
            letterSpacing: -0.3,
        },
        h2: {
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 18,
            lineHeight: 24,
            fontWeight: '600' as const,
            letterSpacing: -0.2,
        },
        h3: {
            fontFamily: 'Plus Jakarta Sans',
            fontSize: 16,
            lineHeight: 22,
            fontWeight: '600' as const,
        },
        body: {
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '400' as const,
        },
        bodyMedium: {
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '500' as const,
        },
        label: {
            fontSize: 12,
            lineHeight: 16,
            fontWeight: '600' as const,
            letterSpacing: 0.2,
        },
        caption: {
            fontSize: 11,
            lineHeight: 15,
            fontWeight: '500' as const,
        },
        micro: {
            fontSize: 10,
            lineHeight: 14,
            fontWeight: '600' as const,
            letterSpacing: 0.4,
        },
    },

    // ─── Theme Palettes (Unified Web + Android) ───────────────────────────
    colors: {
        dark: {
            bg: '#0E0F11',
            navBar: '#16181C',
            surface: '#16181C',
            surfaceElevated: '#1E2026',
            surfaceCard: '#16181C',
            surfaceHover: 'rgba(255, 255, 255, 0.04)',

            borderSubtle: 'rgba(255, 255, 255, 0.06)',
            borderMedium: 'rgba(255, 255, 255, 0.10)',
            borderStrong: 'rgba(255, 255, 255, 0.18)',

            textPrimary: '#F3F4F6',
            textSecondary: '#9CA3AF',
            textMuted: '#6B7280',
            textInverse: '#0E0F11',

            glassBg: 'rgba(22, 24, 28, 0.82)',
            glassBorder: 'rgba(255, 255, 255, 0.08)',
            glassBackdrop: 'rgba(0, 0, 0, 0.65)',
        },
        amoled: {
            bg: '#000000',
            navBar: '#000000',
            surface: '#0C0D10',
            surfaceElevated: '#14161A',
            surfaceCard: '#0C0D10',
            surfaceHover: 'rgba(255, 255, 255, 0.04)',

            borderSubtle: 'rgba(255, 255, 255, 0.10)',
            borderMedium: 'rgba(255, 255, 255, 0.16)',
            borderStrong: 'rgba(255, 255, 255, 0.24)',

            textPrimary: '#F3F4F6',
            textSecondary: '#9CA3AF',
            textMuted: '#6B7280',
            textInverse: '#000000',

            glassBg: 'rgba(12, 13, 16, 0.85)',
            glassBorder: 'rgba(255, 255, 255, 0.12)',
            glassBackdrop: 'rgba(0, 0, 0, 0.75)',
        },
        light: {
            bg: '#FAFAFA',
            navBar: '#FFFFFF',
            surface: '#FFFFFF',
            surfaceElevated: '#F3F4F6',
            surfaceCard: '#FFFFFF',
            surfaceHover: 'rgba(0, 0, 0, 0.04)',

            borderSubtle: 'rgba(0, 0, 0, 0.06)',
            borderMedium: 'rgba(0, 0, 0, 0.10)',
            borderStrong: 'rgba(0, 0, 0, 0.18)',

            textPrimary: '#111827',
            textSecondary: '#4B5563',
            textMuted: '#9CA3AF',
            textInverse: '#FFFFFF',

            glassBg: 'rgba(255, 255, 255, 0.85)',
            glassBorder: 'rgba(0, 0, 0, 0.06)',
            glassBackdrop: 'rgba(17, 24, 39, 0.40)',
        },

        // Semantic states
        semantics: {
            normal: {
                primary: '#0D9488',
                primaryDark: '#2DD4BF',
                badgeBgDark: 'rgba(45, 212, 191, 0.12)',
                badgeTextDark: '#2DD4BF',
                badgeBgLight: 'rgba(13, 148, 136, 0.08)',
                badgeTextLight: '#0D9488',
                dot: '#0D9488',
            },
            strict: {
                primary: '#F59E0B',
                primaryDark: '#FBBF24',
                badgeBgDark: 'rgba(251, 191, 36, 0.14)',
                badgeTextDark: '#FBBF24',
                badgeBgLight: 'rgba(245, 158, 11, 0.12)',
                badgeTextLight: '#B45309',
                dot: '#F59E0B',
            },
            critical: {
                primary: '#E11D48',
                primaryDark: '#FB7185',
                badgeBgDark: 'rgba(251, 113, 133, 0.15)',
                badgeTextDark: '#FB7185',
                badgeBgLight: 'rgba(225, 29, 72, 0.12)',
                badgeTextLight: '#BE123C',
                dot: '#E11D48',
            },
            success: {
                primary: '#10B981',
                primaryDark: '#34D399',
                badgeBgDark: 'rgba(52, 211, 153, 0.14)',
                badgeTextDark: '#34D399',
                badgeBgLight: 'rgba(16, 185, 129, 0.12)',
                badgeTextLight: '#047857',
            },
            warning: {
                primary: '#F59E0B',
                primaryDark: '#FBBF24',
                badgeBgDark: 'rgba(251, 191, 36, 0.14)',
                badgeTextDark: '#FBBF24',
                badgeBgLight: 'rgba(245, 158, 11, 0.12)',
                badgeTextLight: '#B45309',
            },
            info: {
                primary: '#0D9488',
                badgeBgDark: 'rgba(45, 212, 191, 0.12)',
                badgeTextDark: '#2DD4BF',
                badgeBgLight: 'rgba(13, 148, 136, 0.08)',
                badgeTextLight: '#0D9488',
            },
        },
    },
} as const;

export const VEYRA_TOKENS = KURALY_TOKENS;

export type KuralyRadii = keyof typeof KURALY_TOKENS.radii;
export type KuralySpacing = keyof typeof KURALY_TOKENS.spacing;
export type VeyraRadii = KuralyRadii;
export type VeyraSpacing = KuralySpacing;
export type ControlLevelType = 'normal' | 'strict' | 'critical';

export interface KuralyPalette {
    bg: string;
    navBar: string;
    surface: string;
    surfaceElevated: string;
    surfaceCard: string;
    surfaceHover: string;

    borderSubtle: string;
    borderMedium: string;
    borderStrong: string;

    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    textInverse: string;

    glassBg: string;
    glassBorder: string;
    glassBackdrop: string;
}

export type VeyraPalette = KuralyPalette;
