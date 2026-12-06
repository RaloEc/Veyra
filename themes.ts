import { createV5Theme, defaultChildrenThemes } from '@tamagui/config/v5'
import { v5ComponentThemes } from '@tamagui/themes/v5'
import { yellow, yellowDark, red, redDark, green, greenDark } from '@tamagui/colors'

const darkPalette = ['hsla(0, 0%, 1%, 1)', 'hsla(0, 0%, 6%, 1)', 'hsla(0, 0%, 12%, 1)', 'hsla(0, 0%, 17%, 1)', 'hsla(0, 0%, 23%, 1)', 'hsla(0, 0%, 28%, 1)', 'hsla(0, 0%, 34%, 1)', 'hsla(0, 0%, 39%, 1)', 'hsla(0, 0%, 45%, 1)', 'hsla(0, 0%, 50%, 1)', 'hsla(0, 0%, 93%, 1)', 'hsla(0, 0%, 99%, 1)']
const lightPalette = ['hsla(0, 0%, 99%, 1)', 'hsla(0, 0%, 94%, 1)', 'hsla(0, 0%, 88%, 1)', 'hsla(0, 0%, 83%, 1)', 'hsla(0, 0%, 77%, 1)', 'hsla(0, 0%, 72%, 1)', 'hsla(0, 0%, 66%, 1)', 'hsla(0, 0%, 61%, 1)', 'hsla(0, 0%, 55%, 1)', 'hsla(0, 0%, 50%, 1)', 'hsla(0, 0%, 15%, 1)', 'hsla(0, 0%, 1%, 1)']

// Teal Sereno accent color theme
const accentLight = {
    "accent1": "#F0FDFA",
    "accent2": "#CCFBF1",
    "accent3": "#99F6E4",
    "accent4": "#5EEAD4",
    "accent5": "#2DD4BF",
    "accent6": "#14B8A6",
    "accent7": "#0D9488",
    "accent8": "#0F766E",
    "accent9": "#0D9488",
    "accent10": "#115E59",
    "accent11": "#134E4A",
    "accent12": "#FFFFFF"
}

const accentDark = {
    "accent1": "#042F2E",
    "accent2": "#134E4A",
    "accent3": "#115E59",
    "accent4": "#0F766E",
    "accent5": "#0D9488",
    "accent6": "#14B8A6",
    "accent7": "#2DD4BF",
    "accent8": "#5EEAD4",
    "accent9": "#2DD4BF",
    "accent10": "#5EEAD4",
    "accent11": "#99F6E4",
    "accent12": "#0E0F11"
}

const builtThemes = createV5Theme({
    darkPalette,
    lightPalette,
    componentThemes: v5ComponentThemes,
    childrenThemes: {
        // Include default color themes (blue, red, green, yellow, etc.)
        ...defaultChildrenThemes,

        // Your custom accent color
        accent: {
            light: accentLight,
            dark: accentDark,
        },

        // Semantic color themes for warnings, errors, and success states
        warning: {
            light: yellow,
            dark: yellowDark,
        },
        error: {
            light: red,
            dark: redDark,
        },
        success: {
            light: green,
            dark: greenDark,
        },
    },
})

const light = {
    ...builtThemes.light,
    background: '#FAFAFA',
    backgroundHover: '#F3F4F6',
    backgroundPress: '#E5E7EB',
    backgroundFocus: '#FFFFFF',
    color: '#111827',
    colorHover: '#111827',
    borderColor: 'rgba(0, 0, 0, 0.06)',
    borderColorHover: 'rgba(0, 0, 0, 0.10)',
    borderColorPress: 'rgba(0, 0, 0, 0.18)',
    borderColorFocus: 'rgba(0, 0, 0, 0.10)',
}

const dark = {
    ...builtThemes.dark,
    background: '#0E0F11',
    backgroundHover: '#16181C',
    backgroundPress: '#1E2026',
    backgroundFocus: '#16181C',
    color: '#F3F4F6',
    colorHover: '#F3F4F6',
    borderColor: 'rgba(255, 255, 255, 0.06)',
    borderColorHover: 'rgba(255, 255, 255, 0.10)',
    borderColorPress: 'rgba(255, 255, 255, 0.18)',
    borderColorFocus: 'rgba(255, 255, 255, 0.10)',
}

// AMOLED theme: hereda de dark y sobrescribe fondo y superficies con negro puro
const dark_amoled = {
    ...dark,
    background: '#000000',
    backgroundHover: '#0C0D10',
    backgroundPress: '#14161A',
    backgroundFocus: '#0C0D10',
    borderColor: 'rgba(255, 255, 255, 0.10)',
    borderColorHover: 'rgba(255, 255, 255, 0.16)',
    borderColorPress: 'rgba(255, 255, 255, 0.24)',
    borderColorFocus: 'rgba(255, 255, 255, 0.16)',
}

const allThemes = {
    ...builtThemes,
    light,
    dark,
    dark_amoled,
}

export type Themes = typeof allThemes

export const themes: Themes =
    process.env.TAMAGUI_ENVIRONMENT === 'client' &&
        process.env.NODE_ENV === 'production'
        ? ({} as any)
        : (allThemes as any)
