import { dot, leftOf, same, sub } from './geometry';
import type { Plan, Point, Side } from './types';
import { addWall, openChainAt, orientChain, touchesBody, wallFrame } from './walls';

/** Trazo en curso: las esquinas ya marcadas y las paredes que se fueron creando entre ellas. */
export interface Chain {
  points: Point[];
  wallIds: string[];
  /** Esquina desde la que se midió el comienzo, si se empezó sobre la cara de una pared. */
  measuredFrom?: Point;
}

export const startChain = (plan: Plan, at: Point, measuredFrom?: Point): Chain => ({
  ...openChainAt(plan, at),
  ...(measuredFrom && { measuredFrom }),
});

/**
 * Lado del grosor mientras el trazo es recto y todavía no se sabe qué encierra: se aleja de la
 * esquina medida, así una divisoria puesta a 1,50 m deja 1,50 m libres de ese lado.
 */
function straightSide(chain: Chain, to: Point): Side {
  const start = chain.points[0]!;
  if (!chain.measuredFrom) return 1;
  return dot(leftOf(sub(to, start)), sub(chain.measuredFrom, start)) > 0 ? -1 : 1;
}

export type Extension = { ok: true; plan: Plan; chain: Chain; finished: boolean } | { ok: false; error: string };

/** Agrega un tramo al trazo. Termina solo cuando se cierra o cuando llega a una pared existente. */
export function extendChain(plan: Plan, chain: Chain, to: Point, thickness: number): Extension {
  const added = addWall(plan, chain.points.at(-1)!, to, thickness, straightSide(chain, to));
  if (!added.ok) return added;
  const next: Chain = { ...chain, points: [...chain.points, to], wallIds: [...chain.wallIds, added.id!] };
  const last = chain.wallIds.at(-1);
  const finished =
    same(chain.points[0]!, to) || plan.walls.some((w) => w.id !== last && touchesBody(wallFrame(plan, w), to));
  return { ok: true, plan: orientChain(added.plan, next.wallIds, next.points), chain: next, finished };
}
