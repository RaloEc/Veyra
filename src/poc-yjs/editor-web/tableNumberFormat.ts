import { isFormulaError, parseCellNumericValue } from './tableFormulaEngine';

export type CellNumberFormatId =
  | 'general'
  | 'number'
  | 'currency'
  | 'accounting'
  | 'shortDate'
  | 'longDate'
  | 'time'
  | 'percent'
  | 'fraction'
  | 'scientific'
  | 'text';

export interface CellNumberFormatConfig {
  format: CellNumberFormatId;
  decimals?: number | null;
  currencySymbol?: string | null;
  omitSymbol?: boolean;
  treatDashAsZero?: boolean;
}

export interface NumberFormatOptionMeta {
  id: CellNumberFormatId;
  label: string;
  example: string;
  iconText: string;
}

export const NUMBER_FORMAT_OPTIONS: NumberFormatOptionMeta[] = [
  { id: 'general', label: 'General', example: 'Sin formato específico', iconText: '123' },
  { id: 'number', label: 'Número', example: '1.234,50', iconText: '12' },
  { id: 'currency', label: 'Moneda', example: '$ 1.234', iconText: '$' },
  { id: 'accounting', label: 'Contabilidad', example: '$ 1.234,50', iconText: '$$' },
  { id: 'shortDate', label: 'Fecha corta', example: '04/12/2026', iconText: 'F' },
  { id: 'longDate', label: 'Fecha larga', example: '4 de dic. de 2026', iconText: 'FL' },
  { id: 'time', label: 'Hora', example: '14:30', iconText: 'H' },
  { id: 'percent', label: 'Porcentaje', example: '15,00%', iconText: '%' },
  { id: 'fraction', label: 'Fracción', example: '1/2', iconText: '½' },
  { id: 'scientific', label: 'Científica', example: '1.23E+03', iconText: '10²' },
  { id: 'text', label: 'Texto', example: 'Tratar como texto', iconText: 'ab' },
];

export const CURRENCY_PRESETS = [
  { symbol: '$', label: 'Dólar / Peso ($)' },
  { symbol: '€', label: 'Euro (€)' },
  { symbol: '£', label: 'Libra (£)' },
  { symbol: '¥', label: 'Yen / Yuan (¥)' },
  { symbol: '₡', label: 'Colón (₡)' },
  { symbol: '₲', label: 'Guaraní (₲)' },
  { symbol: 'Bs', label: 'Bolívar / Boliviano (Bs)' },
];

function getDefaultDecimals(format: CellNumberFormatId, num: number): number {
  switch (format) {
    case 'number':
    case 'currency':
    case 'accounting':
      return Number.isInteger(num) ? 0 : 2;
    case 'percent':
    case 'scientific':
      return 2;
    default:
      return 0;
  }
}

function clampDecimals(val: number | null | undefined, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(10, Math.trunc(val)));
}

function toFractionString(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return String(value);

  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const whole = Math.floor(abs);
  const frac = abs - whole;

  if (frac < 1e-6) return `${sign}${whole}`;

  let h1 = 1;
  let h2 = 0;
  let k1 = 0;
  let k2 = 1;
  let b = frac;
  const tolerance = 1e-6;

  for (let i = 0; i < 20; i++) {
    const a = Math.floor(b);
    const auxH = h1;
    h1 = a * h1 + h2;
    h2 = auxH;
    const auxK = k1;
    k1 = a * k1 + k2;
    k2 = auxK;
    if (k1 > 1000) {
      h1 = h2;
      k1 = k2;
      break;
    }
    const diff = Math.abs(frac - h1 / k1);
    if (diff < tolerance) break;
    const rem = b - a;
    if (rem === 0) break;
    b = 1 / rem;
  }

  if (k1 === 0 || h1 === 0) return `${sign}${whole}`;
  if (h1 === k1) return `${sign}${whole + 1}`;
  return whole > 0 ? `${sign}${whole} ${h1}/${k1}` : `${sign}${h1}/${k1}`;
}

function parseDateCandidate(raw: string, numericVal: number | null): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Formato ISO YYYY-MM-DD o YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (isoMatch) {
    const d = new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3]),
      Number(isoMatch[4] || 0),
      Number(isoMatch[5] || 0),
      Number(isoMatch[6] || 0)
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Formato DD/MM/YYYY o DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const d = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Serial de fecha estilo Excel (días desde 1899-12-30)
  if (numericVal !== null && Number.isFinite(numericVal) && numericVal >= 1 && numericVal < 2958466) {
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const ms = excelEpochMs + numericVal * 86400000;
    const utcDate = new Date(ms);
    if (!Number.isNaN(utcDate.getTime())) {
      return new Date(
        utcDate.getUTCFullYear(),
        utcDate.getUTCMonth(),
        utcDate.getUTCDate(),
        utcDate.getUTCHours(),
        utcDate.getUTCMinutes(),
        utcDate.getUTCSeconds()
      );
    }
  }

  return null;
}

/**
 * Formatea el texto o resultado de una celda según el formato numérico configurado.
 * Si el texto es un error de fórmula (#...) o no es convertible, lo devuelve sin alterar.
 */
export function formatCellValue(rawText: string, config: CellNumberFormatConfig): string {
  const trimmed = rawText.trim();
  if (!trimmed) return rawText;
  if (isFormulaError(trimmed)) return trimmed;

  const format = config.format || 'general';
  if (format === 'general' || format === 'text') {
    return rawText;
  }

  const num = parseCellNumericValue(trimmed, {
    decimalSeparator:
      format === 'number' || format === 'currency' || format === 'accounting' || format === 'percent'
        ? ','
        : 'auto',
    treatDashAsZero: config.treatDashAsZero,
  });

  if (format === 'shortDate' || format === 'longDate' || format === 'time') {
    // Si es formato hora directa HH:MM
    if (format === 'time') {
      const hm = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      if (hm) {
        const hh = hm[1].padStart(2, '0');
        return `${hh}:${hm[2]}`;
      }
    }
    const dateObj = parseDateCandidate(trimmed, num);
    if (!dateObj) return rawText;

    if (format === 'shortDate') {
      const dd = String(dateObj.getDate()).padStart(2, '0');
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
      const yyyy = dateObj.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
    if (format === 'longDate') {
      return new Intl.DateTimeFormat('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(dateObj);
    }
    const hh = String(dateObj.getHours()).padStart(2, '0');
    const min = String(dateObj.getMinutes()).padStart(2, '0');
    return `${hh}:${min}`;
  }

  if (num === null) return rawText;

  const decimals = clampDecimals(config.decimals, getDefaultDecimals(format, num));
  const symbol = config.currencySymbol || '$';

  switch (format) {
    case 'number': {
      if (num === 0) return '-';
      return new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true,
      }).format(num);
    }

    case 'currency': {
      if (num === 0) {
        return config.omitSymbol ? '-' : `${symbol} -`;
      }
      const absFormatted = new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true,
      }).format(Math.abs(num));
      if (config.omitSymbol) {
        return num < 0 ? `-${absFormatted}` : absFormatted;
      }
      return num < 0 ? `-${symbol} ${absFormatted}` : `${symbol} ${absFormatted}`;
    }

    case 'accounting': {
      if (num === 0) {
        return config.omitSymbol ? '-' : `${symbol} -`;
      }
      const absFormatted = new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: true,
      }).format(Math.abs(num));
      if (config.omitSymbol) {
        return num < 0 ? `(${absFormatted})` : absFormatted;
      }
      return num < 0 ? `${symbol} (${absFormatted})` : `${symbol} ${absFormatted}`;
    }

    case 'percent': {
      const pctFormatted = new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        useGrouping: false,
      }).format(num * 100);
      return `${pctFormatted}%`;
    }

    case 'fraction': {
      return toFractionString(num);
    }

    case 'scientific': {
      return num
        .toExponential(decimals)
        .toUpperCase()
        .replace(/E([+-])(\d)$/, 'E$10$2');
    }

    default:
      return rawText;
  }
}
