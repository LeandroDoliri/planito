import { TOUCH, add, closestOnSegment, cross, distance, dot, isParallel, rayToSegment, scale, sub, tidy, unit } from './geometry';
import type { Layout } from './rooms';
import type { Plan, Point } from './types';
import { onWall, wallFrame } from './walls';

/** Al dibujar con el mouse, los largos saltan de a 5 cm. */
export const DRAW_STEP = 50;
const RIGHT_ANGLE_WINDOW = 12;
const DIAGONAL_WINDOW = 4;

export interface Snap {
  point: Point;
  kind: 'corner' | 'face' | 'align' | 'free';
  /** Línea guía desde la esquina con la que quedó alineado. */
  guide?: Point;
  /** Tramo de cara sobre el que se apoyó, para poder medir desde sus esquinas. */
  face?: { a: Point; b: Point };
}

/** Esquinas útiles: las cuatro de cada pared, sin la punta del ángulo exterior, que desalinearía los ambientes. */
export function cornerPoints(plan: Plan): Point[] {
  return plan.walls.flatMap((wall) => {
    const f = wallFrame(plan, wall);
    return [f.a, f.b, onWall(f, 0, f.thickness), onWall(f, f.length, f.thickness)].map(tidy);
  });
}

function nearest(p: Point, candidates: readonly Point[], tolerance: number): Point | null {
  let best: Point | null = null;
  for (const c of candidates) if (distance(p, c) <= tolerance && (!best || distance(p, c) < distance(p, best))) best = c;
  return best;
}

export function snapStart(cursor: Point, plan: Plan, layout: Layout, tolerance: number): Snap {
  const corner = nearest(cursor, cornerPoints(plan), tolerance);
  if (corner) return { point: corner, kind: 'corner' };
  const face = nearestFace(cursor, layout, tolerance);
  if (face) {
    // Sobre una cara se avanza de a 5 cm desde la esquina más cercana.
    const size = distance(face.a, face.b);
    const fromA = distance(face.a, face.point);
    const nearA = fromA <= size / 2;
    const steps = Math.round((nearA ? fromA : size - fromA) / DRAW_STEP) * DRAW_STEP;
    return { point: pointOnFace(face, nearA ? steps : size - steps), kind: 'face', face };
  }
  return { point: { x: Math.round(cursor.x / DRAW_STEP) * DRAW_STEP, y: Math.round(cursor.y / DRAW_STEP) * DRAW_STEP }, kind: 'free' };
}

export const pointOnFace = (face: { a: Point; b: Point }, fromA: number): Point =>
  tidy(add(face.a, scale(unit(sub(face.b, face.a)), fromA)));

function nearestFace(p: Point, layout: Layout, tolerance: number): { a: Point; b: Point; point: Point } | null {
  let best: { a: Point; b: Point; point: Point; gap: number } | null = null;
  for (const ring of layout.outlines) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const hit = closestOnSegment(p, a, b);
      if (hit.distance <= tolerance && (!best || hit.distance < best.gap)) best = { a, b, point: hit.point, gap: hit.distance };
    }
  }
  return best;
}

/**
 * Dirección en la que apunta el cursor, enganchada a ángulos rectos (y a 45°).
 * Con `reference` también engancha en escuadra con el tramo anterior, para casas con diagonales.
 */
export function snapDirection(from: Point, cursor: Point, reference?: Point): { dir: Point; snapped: boolean } {
  const raw = sub(cursor, from);
  const angle = (Math.atan2(raw.y, raw.x) * 180) / Math.PI;
  const bases = [0];
  if (reference) bases.push((Math.atan2(reference.y, reference.x) * 180) / Math.PI);
  for (const base of bases) {
    const target = base + Math.round((angle - base) / 90) * 90;
    if (Math.abs(angle - target) <= RIGHT_ANGLE_WINDOW) return { dir: fromDegrees(target), snapped: true };
  }
  const diagonal = Math.round(angle / 45) * 45;
  if (Math.abs(angle - diagonal) <= DIAGONAL_WINDOW) return { dir: fromDegrees(diagonal), snapped: true };
  return { dir: unit(raw), snapped: false };
}

function fromDegrees(degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const clean = (v: number) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v);
  return { x: clean(Math.cos(rad)), y: clean(Math.sin(rad)) };
}

/** Dónde caería la próxima esquina según el cursor. `trail` son las esquinas del trazo en curso. */
export function snapNext(cursor: Point, trail: readonly Point[], plan: Plan, layout: Layout, tolerance: number): Snap & { dir: Point } {
  const from = trail.at(-1)!;
  const before = trail.at(-2);
  const corners = [...cornerPoints(plan), ...trail].filter((p) => distance(p, from) > TOUCH);
  const { dir, snapped } = snapDirection(from, cursor, before && sub(from, before));

  const corner = nearest(cursor, corners, tolerance);
  if (corner) return { point: corner, kind: 'corner', dir: unit(sub(corner, from)) };

  if (!snapped) {
    const face = nearestFace(cursor, layout, tolerance);
    if (face && distance(face.point, from) > TOUCH) return { point: tidy(face.point), kind: 'face', dir: unit(sub(face.point, from)) };
    return { point: atStep(from, dir, distance(from, cursor)), kind: 'free', dir };
  }

  const reach = dot(sub(cursor, from), dir);
  let best: { t: number; kind: Snap['kind']; guide?: Point } | null = null;
  const offer = (t: number, kind: Snap['kind'], guide?: Point) => {
    if (t <= TOUCH || Math.abs(t - reach) > tolerance) return;
    // A igual distancia gana la cara: apoyarse en una pared importa más que alinearse.
    if (!best || Math.abs(t - reach) < Math.abs(best.t - reach) - TOUCH) best = guide ? { t, kind, guide } : { t, kind };
  };
  for (const ring of layout.outlines) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (isParallel(unit(sub(b, a)), dir)) continue;
      const t = rayToSegment(from, dir, a, b);
      if (t !== null) offer(t, 'face');
    }
  }
  for (const c of corners) if (Math.abs(cross(sub(c, from), dir)) > TOUCH) offer(dot(sub(c, from), dir), 'align', c);
  const found = best as { t: number; kind: Snap['kind']; guide?: Point } | null;
  if (found) {
    const snap = { point: tidy(add(from, scale(dir, found.t))), kind: found.kind, dir };
    return found.guide ? { ...snap, guide: found.guide } : snap;
  }
  return { point: atStep(from, dir, reach), kind: 'free', dir };
}

const atStep = (from: Point, dir: Point, size: number): Point =>
  tidy(add(from, scale(dir, Math.max(0, Math.round(size / DRAW_STEP) * DRAW_STEP))));
