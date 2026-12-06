import { useStore } from '../store/useStore';
import { useAccentColor, AccentTheme } from './accentColors';
import { useResolvedTheme } from './useResolvedTheme';
import { KURALY_TOKENS, ControlLevelType, KuralyPalette } from './tokens';

/**
 * useVeyraTheme
 * Hook unificado para acceder a tokens, modo claro/oscuro/amoled, color de acento y colores semánticos.
 * Se adapta automáticamente al modo claro/oscuro del sistema cuando themeMode es 'system',
 * y aplica negro puro cuando isAmoled está activo en modo oscuro.
 */
export function useVeyraTheme() {
    const { resolvedTheme, isAmoled, isDark } = useResolvedTheme();
    const themeMode = useStore(state => state.theme) || 'system';
    const accentTheme = (useStore(state => state.accentTheme) || 'teal') as AccentTheme;
    const accentPalette = useAccentColor();

    const modeColors: KuralyPalette = isAmoled
        ? KURALY_TOKENS.colors.amoled
        : (isDark ? KURALY_TOKENS.colors.dark : KURALY_TOKENS.colors.light);

    // Helper for semantic control level tokens
    const getControlLevelColor = (level?: string | null) => {
        const lvl = (level?.toLowerCase() || 'normal') as ControlLevelType;
        if (lvl === 'critical') {
            return {
                main: isDark ? KURALY_TOKENS.colors.semantics.critical.primaryDark : KURALY_TOKENS.colors.semantics.critical.primary,
                bg: isDark ? KURALY_TOKENS.colors.semantics.critical.badgeBgDark : KURALY_TOKENS.colors.semantics.critical.badgeBgLight,
                text: isDark ? KURALY_TOKENS.colors.semantics.critical.badgeTextDark : KURALY_TOKENS.colors.semantics.critical.badgeTextLight,
                dot: isDark ? KURALY_TOKENS.colors.semantics.critical.primaryDark : KURALY_TOKENS.colors.semantics.critical.dot,
                hasSideBar: true,
            };
        }
        if (lvl === 'strict') {
            return {
                main: isDark ? KURALY_TOKENS.colors.semantics.strict.primaryDark : KURALY_TOKENS.colors.semantics.strict.primary,
                bg: isDark ? KURALY_TOKENS.colors.semantics.strict.badgeBgDark : KURALY_TOKENS.colors.semantics.strict.badgeBgLight,
                text: isDark ? KURALY_TOKENS.colors.semantics.strict.badgeTextDark : KURALY_TOKENS.colors.semantics.strict.badgeTextLight,
                dot: isDark ? KURALY_TOKENS.colors.semantics.strict.primaryDark : KURALY_TOKENS.colors.semantics.strict.dot,
                hasSideBar: true,
            };
        }
        return {
            main: isDark ? KURALY_TOKENS.colors.semantics.normal.primaryDark : KURALY_TOKENS.colors.semantics.normal.primary,
            bg: isDark ? KURALY_TOKENS.colors.semantics.normal.badgeBgDark : KURALY_TOKENS.colors.semantics.normal.badgeBgLight,
            text: isDark ? KURALY_TOKENS.colors.semantics.normal.badgeTextDark : KURALY_TOKENS.colors.semantics.normal.badgeTextLight,
            dot: isDark ? KURALY_TOKENS.colors.semantics.normal.primaryDark : KURALY_TOKENS.colors.semantics.normal.dot,
            hasSideBar: false,
        };
    };

    return {
        // State
        isDark,
        isAmoled,
        themeMode,
        resolvedTheme,
        accentTheme,

        // Palettes
        colors: modeColors,
        accent: accentPalette,
        semantics: KURALY_TOKENS.colors.semantics,

        // Tokens
        radii: KURALY_TOKENS.radii,
        spacing: KURALY_TOKENS.spacing,
        motion: KURALY_TOKENS.motion,
        typography: KURALY_TOKENS.typography,

        // Helpers
        getControlLevelColor,
    };
}
