import type { Point } from './types';

/** Tolerancia (mm) para decidir que dos puntos coinciden o que un punto toca una línea. */
export const TOUCH = 0.5;

export const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
export const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
export const scale = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Point, q: Point): number => p.x * q.x + p.y * q.y;
export const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
export const length = (p: Point): number => Math.hypot(p.x, p.y);
export const distance = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);
export const lerp = (p: Point, q: Point, t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
export const same = (p: Point, q: Point): boolean => distance(p, q) <= TOUCH;

/** Limpia el ruido de coma flotante (deja micrones). */
export const tidy = (p: Point): Point => ({ x: Math.round(p.x * 1000) / 1000 + 0, y: Math.round(p.y * 1000) / 1000 + 0 });

export const unit = (p: Point): Point => {
  const size = length(p);
  return size === 0 ? { x: 1, y: 0 } : { x: p.x / size, y: p.y / size };
};

/** Normal a la izquierda del sentido de avance, tal como se ve en pantalla. */
export const leftOf = (d: Point): Point => ({ x: d.y, y: -d.x });

export const isParallel = (d1: Point, d2: Point): boolean => Math.abs(cross(d1, d2)) < 1e-3;

/** Área con signo: positiva si el contorno se recorre en sentido horario en pantalla. */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) sum += cross(points[i]!, points[(i + 1) % points.length]!);
  return sum / 2;
}

/** Punto donde se cruzan dos rectas dadas por punto y dirección; `null` si son paralelas. */
export function lineIntersection(p: Point, d: Point, q: Point, e: Point): Point | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  return add(p, scale(d, cross(sub(q, p), e) / den));
}

/** Proyección de `p` sobre el segmento, con `t` entre 0 y 1. */
export function closestOnSegment(p: Point, a: Point, b: Point): { point: Point; t: number; distance: number } {
  const ab = sub(b, a);
  const size = dot(ab, ab);
  const t = size === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / size));
  const point = lerp(a, b, t);
  return { point, t, distance: distance(p, point) };
}

/** Distancia desde `p` en la dirección unitaria `d` hasta el segmento; `null` si no lo toca. */
export function rayToSegment(p: Point, d: Point, a: Point, b: Point): number | null {
  const e = sub(b, a);
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(a, p), e) / den;
  const u = cross(sub(a, p), d) / den;
  const slack = TOUCH / Math.max(length(e), 1);
  return t >= -1e-6 && u >= -slack && u <= 1 + slack ? Math.max(0, t) : null;
}

export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Quita vértices repetidos o alineados con sus vecinos. */
export function removeCollinear(polygon: readonly Point[]): Point[] {
  const out = [...polygon];
  for (let i = 0; i < out.length && out.length > 3; ) {
    const prev = out[(i + out.length - 1) % out.length]!;
    const next = out[(i + 1) % out.length]!;
    const here = out[i]!;
    const aligned = Math.abs(cross(sub(here, prev), sub(next, here))) <= 0.01 * distance(prev, next);
    if (same(here, next) || aligned) {
      out.splice(i, 1);
      i = Math.max(0, i - 1);
    } else i++;
  }
  return out;
}

/** Superposición de dos polígonos convexos (ejes separadores). Tocarse no cuenta como pisarse. */
export function convexOverlap(p: readonly Point[], q: readonly Point[]): boolean {
  for (const polygon of [p, q]) {
    for (let i = 0; i < polygon.length; i++) {
      const axis = leftOf(unit(sub(polygon[(i + 1) % polygon.length]!, polygon[i]!)));
      const pDots = p.map((v) => dot(v, axis));
      const qDots = q.map((v) => dot(v, axis));
      if (Math.max(...pDots) <= Math.min(...qDots) + TOUCH || Math.max(...qDots) <= Math.min(...pDots) + TOUCH) return false;
    }
  }
  return true;
}
