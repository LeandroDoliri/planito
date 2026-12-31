export type ParsedLength = { ok: true; mm: number } | { ok: false; error: string };

const UNITS: Record<string, number> = { mm: 1, cm: 10, m: 1000 };

/** Interpreta lo que escribe la persona: `350` son centímetros; también `350 cm`, `3,5 m` o `3.5 m`. */
export function parseLength(text: string): ParsedLength {
  const match = /^(\d+(?:[.,]\d*)?|[.,]\d+)\s*(mm|cm|m|mts?\.?|metros?)?$/i.exec(text.trim());
  if (!match) return { ok: false, error: 'Escribí una medida como 350 o 3,5 m' };
  const digits = match[1]!;
  const written = match[2]?.toLowerCase();
  const unit = written === undefined ? 'cm' : written === 'cm' || written === 'mm' ? written : 'm';
  // «1.200» sin unidad podría ser 1200 cm o 1,2 m: es mejor preguntar que adivinar.
  if (written === undefined && /[.,]\d{3,}$/.test(digits)) {
    return { ok: false, error: 'No uses punto de miles: escribí 1200 o 12 m' };
  }
  const mm = Math.round(Number(digits.replace(',', '.')) * UNITS[unit]! * 10) / 10;
  if (!Number.isFinite(mm)) return { ok: false, error: 'Escribí una medida como 350 o 3,5 m' };
  return { ok: true, mm };
}

const decimal = (value: number, min: number, max: number): string =>
  value.toLocaleString('es-AR', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false });

/** Para el dibujo: `3,50 m`. */
export const formatMeters = (mm: number): string => `${decimal(mm / 1000, 2, 3)} m`;

/** Para los campos editables: `350`, siempre en centímetros. */
export const formatCm = (mm: number): string => decimal(mm / 10, 0, 1);

export const formatArea = (mm2: number): string => `${decimal(mm2 / 1e6, 2, 2)} m²`;
