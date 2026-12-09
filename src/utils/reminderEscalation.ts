import AsyncStorage from '@react-native-async-storage/async-storage';

export const DEFAULT_ESCALATION_DELAY_MINUTES = 3;
export const ESCALATION_DELAY_OPTIONS_MINUTES = [1, 3, 5, 10] as const;

const ESCALATION_DELAY_STORAGE_KEY = 'kuraly_escalation_delay_minutes_v1';

// Incluye etiquetas genéricas (#importante, #urgente, #escalar) y mantiene
// compatibilidad silenciosa con etiquetas heredadas (#medicina, #medicamento, #medicamentos, #salud).
const ESCALATION_HASHTAG_REGEX =
  /#(importante|urgente|escalar|medicina|medicamento|medicamentos|salud)\b/i;

let cachedDelayMinutes = DEFAULT_ESCALATION_DELAY_MINUTES;

/**
 * Detecta si un recordatorio tiene activada la escalación por etiqueta en título o descripción.
 */
export function hasEscalationTag(title?: string | null, description?: string | null): boolean {
  const plainDesc = (description || '').replace(/<[^>]*>/g, ' ');
  const combined = `${title || ''} ${plainDesc}`;
  return ESCALATION_HASHTAG_REGEX.test(combined);
}

export function getCachedEscalationDelayMinutes(): number {
  return cachedDelayMinutes;
}

export async function loadEscalationDelayMinutes(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(ESCALATION_DELAY_STORAGE_KEY);
    if (!raw) return DEFAULT_ESCALATION_DELAY_MINUTES;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) {
      cachedDelayMinutes = Math.round(parsed);
      return cachedDelayMinutes;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ESCALATION_DELAY_MINUTES;
}

export async function setStoredEscalationDelayMinutes(minutes: number): Promise<void> {
  const safe = Math.max(1, Math.min(30, Math.round(minutes)));
  cachedDelayMinutes = safe;
  try {
    await AsyncStorage.setItem(ESCALATION_DELAY_STORAGE_KEY, String(safe));
  } catch {
    // ignore storage errors
  }
}

/**
 * Devuelve el retraso en ms antes de alertar a colaboradores de un recordatorio compartido:
 * - El dueño siempre recibe la alerta a tiempo (0 ms).
 * - Los colaboradores en recordatorios con escalación esperan el margen configurado
 *   (por defecto 3 min) por si el dueño confirma o pospone a tiempo.
 */
export function getCollaboratorEscalationDelayMs(
  reminder: {
    is_shared?: number;
    title?: string | null;
    description?: string | null;
  },
  options?: { customDelayMinutes?: number | null }
): number {
  if (reminder.is_shared !== 1) return 0;
  if (!hasEscalationTag(reminder.title, reminder.description)) return 0;
  const delayMinutes =
    typeof options?.customDelayMinutes === 'number' && options.customDelayMinutes > 0
      ? options.customDelayMinutes
      : DEFAULT_ESCALATION_DELAY_MINUTES;
  return delayMinutes * 60 * 1000;
}
