import type { Point } from '../model/types';

/** Qué parte del plano se ve: `x`,`y` es el punto (mm) de la esquina superior izquierda y `k` los píxeles por mm. */
export interface View extends Point {
  k: number;
}

const MIN_ZOOM = 0.01;
const MAX_ZOOM = 1;

export const toScreen = (v: View, p: Point): Point => ({ x: (p.x - v.x) * v.k, y: (p.y - v.y) * v.k });
export const toPlan = (v: View, p: Point): Point => ({ x: p.x / v.k + v.x, y: p.y / v.k + v.y });

/** Acerca o aleja dejando quieto el punto de pantalla `at`. */
export function zoomAt(v: View, at: Point, factor: number): View {
  const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.k * factor));
  const anchor = toPlan(v, at);
  return { k, x: anchor.x - at.x / k, y: anchor.y - at.y / k };
}

export function fitView(points: readonly Point[], width: number, height: number): View {
  const xs = points.length ? points.map((p) => p.x) : [0, 6000];
  const ys = points.length ? points.map((p) => p.y) : [0, 5000];
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const margin = 70;
  const k = Math.max(
    MIN_ZOOM,
    Math.min(0.2, Math.max(1, width - margin * 2) / Math.max(maxX - minX, 1), Math.max(1, height - margin * 2) / Math.max(maxY - minY, 1)),
  );
  return { k, x: (minX + maxX) / 2 - width / 2 / k, y: (minY + maxY) / 2 - height / 2 / k };
}
