import { add, convexOverlap, dot, rayToSegment, scale, sub, tidy, unit } from './geometry';
import type { Layout } from './rooms';
import { type Furniture, type Plan, type Point, LIMITS, newId } from './types';
import { cornerPatches, wallBody } from './walls';

export interface Preset {
  kind: string;
  name: string;
  width: number;
  depth: number;
}

export const PRESETS: readonly Preset[] = [
  { kind: 'bed', name: 'Cama 1 plaza', width: 900, depth: 1900 },
  { kind: 'bed', name: 'Cama 2 plazas', width: 1400, depth: 1900 },
  { kind: 'bed', name: 'Cama queen', width: 1600, depth: 2000 },
  { kind: 'nightstand', name: 'Mesa de luz', width: 450, depth: 400 },
  { kind: 'closet', name: 'Placard', width: 1800, depth: 600 },
  { kind: 'desk', name: 'Escritorio', width: 1200, depth: 600 },
  { kind: 'sofa', name: 'Sillón 2 cuerpos', width: 1600, depth: 850 },
  { kind: 'sofa', name: 'Sillón 3 cuerpos', width: 2100, depth: 900 },
  { kind: 'tv', name: 'Mueble de TV', width: 1600, depth: 400 },
  { kind: 'table', name: 'Mesa', width: 1600, depth: 900 },
  { kind: 'chair', name: 'Silla', width: 450, depth: 450 },
  { kind: 'fridge', name: 'Heladera', width: 700, depth: 700 },
  { kind: 'stove', name: 'Cocina', width: 560, depth: 600 },
];

export const FREE_BOX: Preset = { kind: 'box', name: 'Caja', width: 1000, depth: 1000 };

export function addFurniture(plan: Plan, preset: Preset, center: Point): { plan: Plan; id: string } {
  const item: Furniture = { id: newId(), ...preset, ...tidy(center), rotation: 0 };
  return { plan: { ...plan, furniture: [...plan.furniture, item] }, id: item.id };
}

export function furnitureError(item: Furniture): string | null {
  const { minFurniture: min, maxFurniture: max } = LIMITS;
  for (const size of [item.width, item.depth]) {
    if (size < min) return `La medida mínima es ${min / 10} cm`;
    if (size > max) return `La medida máxima es ${max / 1000} m`;
  }
  return null;
}

export const updateFurniture = (plan: Plan, id: string, changes: Partial<Omit<Furniture, 'id'>>): Plan => ({
  ...plan,
  furniture: plan.furniture.map((f) => (f.id === id ? { ...f, ...changes } : f)),
});

export const normalizeAngle = (degrees: number): number => ((degrees % 360) + 360) % 360;

export function duplicateFurniture(plan: Plan, id: string): { plan: Plan; id: string } | null {
  const item = plan.furniture.find((f) => f.id === id);
  if (!item) return null;
  const copy = { ...item, id: newId(), x: item.x + 200, y: item.y + 200 };
  return { plan: { ...plan, furniture: [...plan.furniture, copy] }, id: copy.id };
}

/** Ejes propios de la caja: `x` a lo ancho, `y` a lo profundo. Exactos en ángulos rectos. */
export function furnitureAxes(item: Furniture): { x: Point; y: Point } {
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad) * 1e12) / 1e12;
  const sin = Math.round(Math.sin(rad) * 1e12) / 1e12;
  return { x: { x: cos, y: sin }, y: { x: -sin, y: cos } };
}

export function furnitureCorners(item: Furniture): Point[] {
  const axes = furnitureAxes(item);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) =>
    add(item, add(scale(axes.x, (sx! * item.width) / 2), scale(axes.y, (sy! * item.depth) / 2))),
  );
}

/** Ids de los muebles que pisan una pared, es decir, que en la realidad no entrarían ahí. */
export function blockedFurniture(plan: Plan): Set<string> {
  const solids = [...plan.walls.map((w) => wallBody(plan, w)), ...cornerPatches(plan)];
  return new Set(
    plan.furniture.filter((item) => solids.some((solid) => convexOverlap(furnitureCorners(item), solid))).map((item) => item.id),
  );
}

export interface Clearance {
  from: Point;
  to: Point;
  distance: number;
}

/** Espacio libre desde el medio de cada lado del mueble hasta la pared que tiene enfrente. */
export function clearances(item: Furniture, layout: Layout): Clearance[] {
  const axes = furnitureAxes(item);
  const sides = [
    { d: axes.x, half: item.width / 2 },
    { d: scale(axes.x, -1), half: item.width / 2 },
    { d: axes.y, half: item.depth / 2 },
    { d: scale(axes.y, -1), half: item.depth / 2 },
  ];
  return sides.flatMap(({ d, half }) => {
    const from = add(item, scale(d, half));
    const hits = layout.outlines.flatMap((ring) =>
      ring.map((a, i) => rayToSegment(from, d, a, ring[(i + 1) % ring.length]!)).filter((t) => t !== null),
    );
    if (hits.length === 0) return [];
    const gap = Math.min(...hits);
    return gap < 1 ? [] : [{ from, to: add(from, scale(d, gap)), distance: gap }];
  });
}

/** Al arrastrar, pega los lados del mueble a las paredes y a los otros muebles que tenga cerca. */
export function snapFurniture(plan: Plan, layout: Layout, item: Furniture, tolerance: number): Point {
  const box = furnitureCorners(item);
  const segments = [...layout.outlines, ...plan.furniture.filter((f) => f.id !== item.id).map(furnitureCorners)].flatMap((ring) =>
    ring.map((a, i) => [a, ring[(i + 1) % ring.length]!] as const),
  );
  const axes = furnitureAxes(item);
  let result: Point = { x: item.x, y: item.y };
  for (const axis of [axes.x, axes.y]) {
    const other = axis === axes.x ? axes.y : axes.x;
    const range = (points: readonly Point[], d: Point): [number, number] => {
      const values = points.map((p) => dot(sub(p, item), d));
      return [Math.min(...values), Math.max(...values)];
    };
    const [low, high] = range(box, axis);
    const [otherLow, otherHigh] = range(box, other);
    let best: number | null = null;
    for (const [a, b] of segments) {
      // Solo cuentan las caras paralelas al lado del mueble y que lo tengan enfrente.
      if (Math.abs(dot(unit(sub(b, a)), axis)) > 1e-3) continue;
      const [from, to] = range([a, b], other);
      if (to < otherLow - tolerance || from > otherHigh + tolerance) continue;
      const at = dot(sub(a, item), axis);
      for (const shift of [at - low, at - high]) {
        if (Math.abs(shift) <= tolerance && (best === null || Math.abs(shift) < Math.abs(best))) best = shift;
      }
    }
    if (best !== null) result = add(result, scale(axis, best));
  }
  return tidy(result);
}
