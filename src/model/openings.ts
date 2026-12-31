import { type Opening, type Plan, type Result, LIMITS, newId } from './types';
import { wallLength } from './walls';

const EPS = 0.01;

export const openingsOf = (plan: Plan, wallId: string): Opening[] =>
  plan.openings.filter((o) => o.wallId === wallId).sort((p, q) => p.offset - q.offset);

/** Reacomoda las aberturas dentro de una pared de `length`, moviéndolas lo mínimo. `null` si no entran. */
export function fitOpenings(openings: readonly Opening[], length: number): Opening[] | null {
  const sorted = [...openings].sort((p, q) => p.offset - q.offset).map((o) => ({ ...o }));
  let start = 0;
  for (const o of sorted) {
    o.offset = Math.max(o.offset, start);
    start = o.offset + o.width;
  }
  let end = length;
  for (const o of sorted.reverse()) {
    o.offset = Math.min(o.offset, end - o.width);
    end = o.offset;
  }
  if (end < -EPS) return null;
  return sorted.reverse().map((o) => ({ ...o, offset: Math.max(0, o.offset) }));
}

/** Posición libre más cercana a la pedida para una abertura de `width`; `null` si no hay lugar. */
export function nearestFreeOffset(plan: Plan, wallId: string, wanted: number, width: number, ignoreId?: string): number | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  let best: number | null = null;
  let start = 0;
  const others = openingsOf(plan, wallId).filter((o) => o.id !== ignoreId);
  for (const gapEnd of [...others.map((o) => o.offset), wallLength(plan, wall)]) {
    if (gapEnd - start >= width - EPS) {
      const offset = Math.max(start, Math.min(wanted, gapEnd - width));
      if (best === null || Math.abs(offset - wanted) < Math.abs(best - wanted)) best = offset;
    }
    const next = others.find((o) => o.offset === gapEnd);
    if (next) start = next.offset + next.width;
  }
  return best;
}

export function openingError(plan: Plan, opening: Opening): string | null {
  const wall = plan.walls.find((w) => w.id === opening.wallId);
  if (!wall) return 'La abertura no está sobre ninguna pared';
  if (opening.width < LIMITS.minOpening) return `El ancho mínimo es ${LIMITS.minOpening / 10} cm`;
  if (opening.width > LIMITS.maxOpening) return `El ancho máximo es ${LIMITS.maxOpening / 1000} m`;
  if (opening.offset < -EPS || opening.offset + opening.width > wallLength(plan, wall) + EPS) return 'No entra en la pared';
  const clash = plan.openings.some(
    (o) =>
      o.id !== opening.id &&
      o.wallId === opening.wallId &&
      o.offset < opening.offset + opening.width - EPS &&
      opening.offset < o.offset + o.width - EPS,
  );
  return clash ? 'Se superpone con otra puerta o ventana' : null;
}

export function addOpening(plan: Plan, data: Omit<Opening, 'id'>): Result & { id?: string } {
  const opening: Opening = { ...data, id: newId() };
  const error = openingError(plan, opening);
  if (error) return { ok: false, error };
  return { ok: true, plan: { ...plan, openings: [...plan.openings, opening] }, id: opening.id };
}

export function updateOpening(plan: Plan, id: string, changes: Partial<Omit<Opening, 'id'>>): Result {
  const current = plan.openings.find((o) => o.id === id);
  if (!current) return { ok: false, error: 'La abertura ya no existe' };
  const updated = { ...current, ...changes };
  const error = openingError(plan, updated);
  if (error) return { ok: false, error };
  return { ok: true, plan: { ...plan, openings: plan.openings.map((o) => (o.id === id ? updated : o)) } };
}
