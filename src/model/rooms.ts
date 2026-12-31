import { ClipType, Clipper64, FillRule, type PolyPath64, PolyTree64 } from 'clipper2-ts';
import { TOUCH, closestOnSegment, cross, dot, pointInPolygon, removeCollinear, scale, signedArea, sub, unit } from './geometry';
import { type Plan, type Point, type RoomLabel, newId } from './types';
import { cornerPatches, wallBody, wallFrame } from './walls';

/** Clipper trabaja con enteros: se le pasan micrones. */
const PRECISION = 1000;
/** Huecos más chicos que esto (0,1 m²) son rendijas entre paredes, no ambientes. */
const MIN_ROOM_AREA = 100_000;

export interface Room {
  /** Contorno interior, de cara a cara. */
  outline: Point[];
  /** Columnas o bloques de pared sueltos adentro del ambiente. */
  islands: Point[][];
  /** Superficie libre en mm², sin contar paredes. */
  area: number;
  /** Punto cómodo para poner el nombre, siempre adentro. */
  center: Point;
}

/** Lo que se deduce de las paredes: silueta unida y ambientes cerrados. */
export interface Layout {
  outlines: Point[][];
  rooms: Room[];
}

export function computeLayout(plan: Plan): Layout {
  const shapes = [...plan.walls.map((w) => wallBody(plan, w)), ...cornerPatches(plan)];
  if (shapes.length === 0) return { outlines: [], rooms: [] };
  const clipper = new Clipper64();
  clipper.addSubject(
    shapes.map((shape) => {
      const path = shape.map((p) => ({ x: Math.round(p.x * PRECISION), y: Math.round(p.y * PRECISION) }));
      return signedArea(path) < 0 ? path.reverse() : path;
    }),
  );
  const tree = new PolyTree64();
  clipper.execute(ClipType.Union, FillRule.NonZero, tree);

  const outlines: Point[][] = [];
  const rooms: Room[] = [];
  const visit = (node: PolyPath64): Point[] => {
    const polygon = removeCollinear((node.poly ?? []).map((p) => ({ x: p.x / PRECISION, y: p.y / PRECISION })));
    outlines.push(polygon);
    const inner: Point[][] = [];
    for (let i = 0; i < node.count; i++) inner.push(visit(node.child(i)));
    if (node.isHole) {
      const area = Math.abs(signedArea(polygon)) - inner.reduce((sum, p) => sum + Math.abs(signedArea(p)), 0);
      if (area >= MIN_ROOM_AREA) rooms.push({ outline: polygon, islands: inner, area, center: roomCenter(polygon, inner) });
    }
    return polygon;
  };
  for (let i = 0; i < tree.count; i++) visit(tree.child(i));
  return { outlines, rooms };
}

export const roomContains = (room: Room, p: Point): boolean =>
  pointInPolygon(p, room.outline) && !room.islands.some((island) => pointInPolygon(p, island));

function centroid(polygon: readonly Point[]): Point {
  const area = signedArea(polygon);
  const origin = polygon[0]!;
  let x = 0;
  let y = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = sub(polygon[i]!, origin);
    const q = sub(polygon[(i + 1) % polygon.length]!, origin);
    x += (p.x + q.x) * cross(p, q);
    y += (p.y + q.y) * cross(p, q);
  }
  return { x: origin.x + x / (6 * area), y: origin.y + y / (6 * area) };
}

/** Centro de gravedad si sirve; si no (formas en L o con columnas), el punto más alejado de los bordes. */
function roomCenter(outline: Point[], islands: Point[][]): Point {
  const rings = [outline, ...islands];
  const clearance = (p: Point): number => {
    if (!pointInPolygon(p, outline) || islands.some((i) => pointInPolygon(p, i))) return -1;
    return Math.min(...rings.flatMap((ring) => ring.map((a, i) => closestOnSegment(p, a, ring[(i + 1) % ring.length]!).distance)));
  };
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = centroid(outline);
  let bestClearance = clearance(best);
  if (outline.length <= 4 && bestClearance > 0) return best;
  const STEPS = 24;
  for (let i = 1; i < STEPS; i++) {
    for (let j = 1; j < STEPS; j++) {
      const p = { x: minX + ((maxX - minX) * i) / STEPS, y: minY + ((maxY - minY) * j) / STEPS };
      const c = clearance(p);
      if (c > bestClearance + 1) [best, bestClearance] = [p, c];
    }
  }
  return best;
}

export const labelOf = (plan: Plan, room: Room): RoomLabel | undefined => plan.labels.find((l) => roomContains(room, l));

const AUTO_NAME = /^Ambiente \d+$/;

/** Asegura que cada ambiente tenga nombre y recentra los anclajes para que aguanten cambios de forma. */
export function syncLabels(plan: Plan, layout: Layout): Plan {
  const kept: RoomLabel[] = [];
  const unnamed: Room[] = [];
  const placed = new Set<string>();
  for (const room of layout.rooms) {
    const inside = plan.labels.filter((l) => !placed.has(l.id) && roomContains(room, l));
    inside.forEach((l) => placed.add(l.id));
    // Si se unieron dos ambientes queda un solo nombre, con preferencia por el que escribió la persona.
    const chosen = inside.find((l) => !AUTO_NAME.test(l.name)) ?? inside[0];
    if (chosen) kept.push({ ...chosen, x: room.center.x, y: room.center.y });
    else unnamed.push(room);
  }
  // Un nombre propio sobrevive si el ambiente quedó abierto por un rato (borrar y rehacer una pared).
  const waiting = plan.labels.filter((l) => !placed.has(l.id) && !AUTO_NAME.test(l.name));
  for (const room of unnamed) {
    let n = 1;
    while (kept.some((l) => l.name === `Ambiente ${n}`)) n++;
    kept.push({ id: newId(), name: `Ambiente ${n}`, x: room.center.x, y: room.center.y });
  }
  return { ...plan, labels: [...kept, ...waiting] };
}

export const renameRoom = (plan: Plan, labelId: string, name: string): Plan => ({
  ...plan,
  labels: plan.labels.map((l) => (l.id === labelId ? { ...l, name } : l)),
});

/** ¿La cara medida de la pared es borde de algún ambiente? (Entonces su medida ya se ve ahí.) */
export function facesRoom(plan: Plan, wallId: string, layout: Layout): boolean {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return false;
  const f = wallFrame(plan, wall);
  const inward = scale(f.out, -1);
  return layout.rooms.some((room) =>
    room.outline.some((p, i) => {
      const q = room.outline[(i + 1) % room.outline.length]!;
      if (Math.abs(dot(sub(p, f.a), inward)) > TOUCH || Math.abs(dot(sub(q, f.a), inward)) > TOUCH) return false;
      if (Math.abs(cross(unit(sub(q, p)), f.dir)) > 1e-2) return false;
      const s = [dot(sub(p, f.a), f.dir), dot(sub(q, f.a), f.dir)];
      return Math.min(f.length, Math.max(...s)) - Math.max(0, Math.min(...s)) > 1;
    }),
  );
}
