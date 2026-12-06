/**
 * Convierte un color hexadecimal (#RRGGBB o #RGB) a rgba(r, g, b, alpha).
 */
export function hexWithAlpha(hex: string, alpha: number): string {
    const clean = (hex || '#3B82F6').replace('#', '').trim();
    let r = 59;
    let g = 130;
    let b = 246;
    if (clean.length === 3) {
        r = parseInt(clean[0] + clean[0], 16) || 0;
        g = parseInt(clean[1] + clean[1], 16) || 0;
        b = parseInt(clean[2] + clean[2], 16) || 0;
    } else if (clean.length >= 6) {
        r = parseInt(clean.slice(0, 2), 16) || 0;
        g = parseInt(clean.slice(2, 4), 16) || 0;
        b = parseInt(clean.slice(4, 6), 16) || 0;
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Detecta si la ubicación de un evento es un enlace de videollamada (Meet/Zoom/Teams/URL)
 * y devuelve "Virtual" o la ubicación original.
 */
export function formatEventLocationLabel(location?: string | null): string | null {
    if (!location) return null;
    const trimmed = location.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
        lower.includes('meet.google.') ||
        lower.includes('zoom.us') ||
        lower.includes('teams.microsoft.') ||
        lower.startsWith('http://') ||
        lower.startsWith('https://')
    ) {
        return 'Virtual';
    }
    return trimmed;
}

/**
 * Extrae una URL válida de la ubicación de un evento si existe.
 */
export function extractEventMeetingUrl(location?: string | null): string | null {
    if (!location) return null;
    const match = location.match(/https?:\/\/[^\s]+/i);
    return match ? match[0] : null;
}
