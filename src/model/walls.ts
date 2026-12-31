import {
  TOUCH, add, closestOnSegment, cross, distance, dot, isParallel, leftOf, length, lineIntersection, same, scale, signedArea,
  sub, tidy, unit,
} from './geometry';
import { fitOpenings } from './openings';
import { type Plan, type Point, type Result, type Side, type Wall, LIMITS, newId } from './types';

export interface WallFrame {
  a: Point;
  b: Point;
  /** Dirección unitaria de `a` a `b`. */
  dir: Point;
  /** Normal unitaria hacia el lado del grosor. */
  out: Point;
  length: number;
  thickness: number;
}

export function nodeOf(plan: Plan, id: string): Point {
  const node = plan.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`Nodo inexistente: ${id}`);
  return node;
}

export function wallFrame(plan: Plan, wall: Wall): WallFrame {
  const a = nodeOf(plan, wall.a);
  const b = nodeOf(plan, wall.b);
  const dir = unit(sub(b, a));
  return { a, b, dir, out: scale(leftOf(dir), wall.side), length: distance(a, b), thickness: wall.thickness };
}

export const wallLength = (plan: Plan, wall: Wall): number => distance(nodeOf(plan, wall.a), nodeOf(plan, wall.b));

/** Punto de la pared a `along` mm del extremo `a` y `across` mm hacia adentro del grosor. */
export const onWall = (f: WallFrame, along: number, across = 0): Point => add(add(f.a, scale(f.dir, along)), scale(f.out, across));

/** Coordenadas de un punto relativas a la pared. */
export const localTo = (f: WallFrame, p: Point): { along: number; across: number } => ({
  along: dot(sub(p, f.a), f.dir),
  across: dot(sub(p, f.a), f.out),
});

export function touchesBody(f: WallFrame, p: Point): boolean {
  const { along, across } = localTo(f, p);
  return along >= -TOUCH && along <= f.length + TOUCH && across >= -TOUCH && across <= f.thickness + TOUCH;
}

/* ---------- Contorno de cada pared ---------- */

/** Cuánto se mete la punta de una pared dentro de la que toca, para que la unión no deje rendijas. */
const OVERLAP = 1;

/** Extremo de la cara exterior, recortado contra la cara de la pared en la que se apoya. */
function endCorners(plan: Plan, wall: Wall, f: WallFrame, end: 'a' | 'b'): [Point, Point] {
  const p = end === 'a' ? f.a : f.b;
  const outward = scale(f.dir, end === 'a' ? -1 : 1);
  const far = add(p, scale(f.out, f.thickness));
  for (const other of plan.walls) {
    if (other.id === wall.id) continue;
    const g = wallFrame(plan, other);
    if (same(p, g.a) || same(p, g.b) || !touchesBody(g, p)) continue;
    const { along, across } = localTo(g, p);
    // Cara de la otra pared sobre la que está apoyado el extremo, con su normal hacia adentro.
    const faces: { gap: number; inward: Point }[] = [
      { gap: Math.abs(across), inward: g.out },
      { gap: Math.abs(g.thickness - across), inward: scale(g.out, -1) },
      { gap: Math.abs(along), inward: g.dir },
      { gap: Math.abs(g.length - along), inward: scale(g.dir, -1) },
    ];
    const face = faces.filter((c) => c.gap <= TOUCH && dot(c.inward, outward) > 0.1).sort((x, y) => dot(y.inward, outward) - dot(x.inward, outward))[0];
    if (!face) continue;
    const push = scale(outward, OVERLAP / dot(face.inward, outward));
    const cut = lineIntersection(far, f.dir, p, leftOf(face.inward)) ?? far;
    return [add(p, push), add(cut, push)];
  }
  return [p, far];
}

/** Contorno de una pared. Es convexo. */
export function wallBody(plan: Plan, wall: Wall): Point[] {
  const f = wallFrame(plan, wall);
  const [a, aFar] = endCorners(plan, wall, f, 'a');
  const [b, bFar] = endCorners(plan, wall, f, 'b');
  return [a, b, bFar, aFar];
}

/** Relleno de las esquinas: como el grosor crece hacia afuera, entre dos paredes queda un hueco. */
export function cornerPatches(plan: Plan): Point[][] {
  const ends = plan.walls.flatMap((wall) => {
    const f = wallFrame(plan, wall);
    return [
      { p: f.a, d: f.dir, n: f.out, t: f.thickness },
      { p: f.b, d: scale(f.dir, -1), n: f.out, t: f.thickness },
    ];
  });
  const patches: Point[][] = [];
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const e = ends[i]!;
      const g = ends[j]!;
      if (!same(e.p, g.p)) continue;
      const consistent = cross(e.d, e.n) * cross(g.d, g.n) < 0;
      const straight = isParallel(e.d, g.d);
      if (consistent && !straight) {
        const outerE = add(e.p, scale(e.n, e.t));
        const outerG = add(g.p, scale(g.n, g.t));
        const miter = lineIntersection(outerE, e.d, outerG, g.d);
        const sharp = !miter || distance(miter, e.p) > 4 * Math.max(e.t, g.t);
        patches.push(sharp ? [e.p, outerE, outerG] : [e.p, outerE, miter, outerG]);
      } else if (!consistent && dot(e.d, g.d) < -0.01) {
        // Grosores hacia lados opuestos: los cuerpos solo se tocan en un punto y hay que sellarlo.
        const { x, y } = e.p;
        patches.push([{ x: x - 1, y }, { x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }]);
      }
    }
  }
  return patches;
}

/* ---------- Alta y baja ---------- */

export function addWall(plan: Plan, from: Point, to: Point, thickness: number, side: Side): Result & { id?: string } {
  const size = distance(from, to);
  if (size < LIMITS.minWall) return { ok: false, error: `La pared más corta posible es de ${LIMITS.minWall / 10} cm` };
  if (size > LIMITS.maxWall) return { ok: false, error: `La pared más larga posible es de ${LIMITS.maxWall / 1000} m` };
  const nodes = [...plan.nodes];
  const nodeAt = (p: Point): string => {
    const found = nodes.find((n) => same(n, p));
    if (found) return found.id;
    const node = { id: newId(), ...tidy(p) };
    nodes.push(node);
    return node.id;
  };
  const a = nodeAt(from);
  const b = nodeAt(to);
  if (plan.walls.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) {
    return { ok: false, error: 'Ahí ya hay una pared' };
  }
  const wall: Wall = { id: newId(), a, b, thickness, side };
  return { ok: true, plan: { ...plan, nodes, walls: [...plan.walls, wall] }, id: wall.id };
}

export function removeWall(plan: Plan, id: string): Plan {
  const walls = plan.walls.filter((w) => w.id !== id);
  const used = new Set(walls.flatMap((w) => [w.a, w.b]));
  return {
    ...plan,
    walls,
    nodes: plan.nodes.filter((n) => used.has(n.id)),
    openings: plan.openings.filter((o) => o.wallId !== id),
  };
}

/** Orienta los grosores de un trazo hacia afuera de la figura que va formando. */
export function orientChain(plan: Plan, wallIds: readonly string[], points: readonly Point[]): Plan {
  const area = signedArea(points);
  if (Math.abs(area) < 1) return plan;
  const side: Side = area > 0 ? 1 : -1;
  return { ...plan, walls: plan.walls.map((w) => (wallIds.includes(w.id) ? { ...w, side } : w)) };
}

/**
 * Si `start` es la punta suelta de un trazo abierto, devuelve ese trazo (terminado en `start`)
 * para poder seguirlo. Vacío si ahí no hay nada que continuar.
 */
export function openChainAt(plan: Plan, start: Point): { points: Point[]; wallIds: string[] } {
  const none = { points: [start], wallIds: [] };
  let node = plan.nodes.find((n) => same(n, start));
  if (!node) return none;
  const points: Point[] = [node];
  const wallIds: string[] = [];
  for (;;) {
    const next: Wall[] = plan.walls.filter((w) => (w.a === node!.id || w.b === node!.id) && !wallIds.includes(w.id));
    if (next.length === 0) break;
    const wall = next[0]!;
    // Solo se continúan paredes dibujadas de corrido (a → b), sin ramificaciones.
    if (next.length > 1 || wall.b !== node.id) return none;
    wallIds.unshift(wall.id);
    node = plan.nodes.find((n) => n.id === wall.a)!;
    points.unshift(node);
  }
  const chain = new Set(wallIds);
  const shared = plan.walls.some((w) => {
    const f = wallFrame(plan, w);
    return plan.walls.some((v) => {
      if (chain.has(v.id) === chain.has(w.id)) return false;
      return touchesBody(f, nodeOf(plan, v.a)) || touchesBody(f, nodeOf(plan, v.b));
    });
  });
  return shared ? none : { points, wallIds };
}

/* ---------- Edición ---------- */

/**
 * Nodos que tienen que acompañar a `seed` cuando se corre en la dirección `u`: las paredes
 * paralelas a `u` se estiran y las demás se trasladan enteras, junto con lo que se apoya en ellas.
 */
export function followers(plan: Plan, seed: readonly string[], u: Point, skipWall?: string): Set<string> {
  const moved = new Set(seed);
  const queue = [...seed];
  const push = (id: string) => {
    if (!moved.has(id)) {
      moved.add(id);
      queue.push(id);
    }
  };
  const walls = plan.walls.filter((w) => w.id !== skipWall).map((w) => ({ w, f: wallFrame(plan, w) }));
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const p = nodeOf(plan, id);
    for (const { w, f } of walls) {
      const stretches = isParallel(f.dir, u);
      const isEnd = w.a === id || w.b === id;
      if (isEnd) {
        if (!stretches) push(w.a === id ? w.b : w.a);
        for (const n of plan.nodes) {
          if (n.id === w.a || n.id === w.b || !touchesBody(f, n)) continue;
          if (!stretches || Math.abs(localTo(f, n).along - localTo(f, p).along) <= TOUCH) push(n.id);
        }
      } else if (touchesBody(f, p)) {
        const { along } = localTo(f, p);
        if (!stretches) {
          push(w.a);
          push(w.b);
        } else if (along <= TOUCH) push(w.a);
        else if (along >= f.length - TOUCH) push(w.b);
      }
    }
  }
  return moved;
}

/** Corre los nodos indicados y reacomoda las aberturas. Falla si alguna pared queda inválida. */
export function translateNodes(plan: Plan, ids: ReadonlySet<string>, delta: Point): Result {
  const moved: Plan = { ...plan, nodes: plan.nodes.map((n) => (ids.has(n.id) ? { id: n.id, ...tidy(add(n, delta)) } : n)) };
  if (moved.nodes.some((n) => Math.abs(n.x) > LIMITS.maxCoordinate || Math.abs(n.y) > LIMITS.maxCoordinate)) {
    return { ok: false, error: 'Queda demasiado lejos' };
  }
  let openings = plan.openings;
  for (const wall of plan.walls) {
    if (ids.has(wall.a) === ids.has(wall.b)) continue;
    const before = wallFrame(plan, wall);
    const after = wallFrame(moved, wall);
    if (after.length < LIMITS.minWall - TOUCH || dot(before.dir, after.dir) <= 0) {
      return { ok: false, error: 'Una de las paredes quedaría demasiado corta' };
    }
    if (after.length > LIMITS.maxWall) return { ok: false, error: `La pared más larga posible es de ${LIMITS.maxWall / 1000} m` };
    // Si se corrió el extremo `a`, la abertura conserva su distancia al extremo quieto.
    const shift = ids.has(wall.a) ? after.length - before.length : 0;
    const own = openings.filter((o) => o.wallId === wall.id).map((o) => ({ ...o, offset: o.offset + shift }));
    if (own.length === 0) continue;
    const fitted = fitOpenings(own, after.length);
    if (!fitted) return { ok: false, error: 'Las puertas y ventanas no entran en la pared más corta' };
    openings = [...openings.filter((o) => o.wallId !== wall.id), ...fitted];
  }
  return { ok: true, plan: { ...moved, openings } };
}

/** Extremo que conviene correr al cambiar el largo: el que no está apoyado en otra pared. */
export function defaultMovingEnd(plan: Plan, wall: Wall): 'a' | 'b' {
  const leans = (id: string) => {
    const p = nodeOf(plan, id);
    return plan.walls.some((w) => w.id !== wall.id && w.a !== id && w.b !== id && touchesBody(wallFrame(plan, w), p));
  };
  return leans(wall.b) && !leans(wall.a) ? 'a' : 'b';
}

export function setWallLength(plan: Plan, id: string, target: number, end?: 'a' | 'b'): Result {
  const wall = plan.walls.find((w) => w.id === id);
  if (!wall) return { ok: false, error: 'La pared ya no existe' };
  if (target < LIMITS.minWall) return { ok: false, error: `El largo mínimo es ${LIMITS.minWall / 10} cm` };
  if (target > LIMITS.maxWall) return { ok: false, error: `El largo máximo es ${LIMITS.maxWall / 1000} m` };
  const f = wallFrame(plan, wall);
  const movingEnd = end ?? defaultMovingEnd(plan, wall);
  const movingId = movingEnd === 'a' ? wall.a : wall.b;
  const fixedId = movingEnd === 'a' ? wall.b : wall.a;
  let ids = followers(plan, [movingId], f.dir);
  // En figuras con diagonales todo termina arrastrado: ahí solo se corre la punta.
  if (ids.has(fixedId)) ids = new Set([movingId]);
  return translateNodes(plan, ids, scale(f.dir, (target - f.length) * (movingEnd === 'a' ? -1 : 1)));
}

/** Corre una pared en forma perpendicular a su largo. */
export function moveWall(plan: Plan, id: string, amount: number): Result {
  const wall = plan.walls.find((w) => w.id === id);
  if (!wall) return { ok: false, error: 'La pared ya no existe' };
  const normal = leftOf(wallFrame(plan, wall).dir);
  let ids = followers(plan, [wall.a, wall.b], normal);
  const hasDiagonal = plan.walls.some((w) => {
    if (w.id === id || !ids.has(w.a) || !ids.has(w.b)) return false;
    const { dir } = wallFrame(plan, w);
    return !isParallel(dir, normal) && Math.abs(dot(dir, normal)) > 1e-3;
  });
  if (hasDiagonal && ids.size === plan.nodes.length) ids = new Set([wall.a, wall.b]);
  return translateNodes(plan, ids, scale(normal, amount));
}

/** Cambia grosor o lado. La cara medida no se mueve; lo apoyado en la otra cara la acompaña. */
export function reshapeWall(plan: Plan, id: string, changes: { thickness?: number; side?: Side }): Result {
  const wall = plan.walls.find((w) => w.id === id);
  if (!wall) return { ok: false, error: 'La pared ya no existe' };
  const updated: Wall = { ...wall, ...changes };
  if (updated.thickness < LIMITS.minThickness) return { ok: false, error: `El grosor mínimo es ${LIMITS.minThickness / 10} cm` };
  if (updated.thickness > LIMITS.maxThickness) return { ok: false, error: `El grosor máximo es ${LIMITS.maxThickness / 10} cm` };
  const f = wallFrame(plan, wall);
  const leaning = plan.nodes.filter(
    (n) => n.id !== wall.a && n.id !== wall.b && touchesBody(f, n) && Math.abs(localTo(f, n).across - f.thickness) <= TOUCH,
  );
  const next: Plan = { ...plan, walls: plan.walls.map((w) => (w.id === id ? updated : w)) };
  // Al dar vuelta el grosor, la cara lejana pasa a ser la propia cara medida.
  const farBefore = f.thickness;
  const farAfter = updated.side === wall.side ? updated.thickness : 0;
  const delta = scale(f.out, farAfter - farBefore);
  if (leaning.length === 0 || length(delta) === 0) return { ok: true, plan: next };
  const ids = followers(plan, leaning.map((n) => n.id), f.out, id);
  ids.delete(wall.a);
  ids.delete(wall.b);
  return translateNodes(next, ids, delta);
}

/** Pared cuyo cuerpo está bajo el punto, con un margen en mm. */
export function wallAt(plan: Plan, p: Point, margin: number): Wall | null {
  let best: { wall: Wall; gap: number } | null = null;
  for (const wall of plan.walls) {
    const f = wallFrame(plan, wall);
    const middle = scale(f.out, f.thickness / 2);
    const gap = closestOnSegment(p, add(f.a, middle), add(f.b, middle)).distance - f.thickness / 2;
    if (gap <= margin && (!best || gap < best.gap)) best = { wall, gap };
  }
  return best?.wall ?? null;
}
