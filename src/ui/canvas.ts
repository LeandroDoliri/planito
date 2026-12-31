import { blockedFurniture, clearances, furnitureAxes, furnitureCorners } from '../model/furniture';
import { add, closestOnSegment, cross, distance, leftOf, lerp, scale, signedArea, sub, unit } from '../model/geometry';
import { type Room, facesRoom, labelOf, roomContains } from '../model/rooms';
import type { Furniture, Opening, Plan, Point } from '../model/types';
import { formatArea, formatCm, formatMeters } from '../model/units';
import { onWall, wallBody, wallFrame } from '../model/walls';
import type { App, Selection } from './app';
import { s } from './dom';
import { type View, toScreen } from './view';

const hit = (type: Selection['type'], id: string) => ({ 'data-type': type, 'data-id': id });

/** Dibuja el estado completo. Todo se calcula en píxeles para que trazos y textos no cambien con el zoom. */
export function drawCanvas(svg: SVGSVGElement, app: App): void {
  const preview = app.previewWall();
  const plan = preview ?? app.plan;
  const pen = new Pen(app.view);
  const layout = app.layoutOf(plan);
  const { selection } = app;
  const layers: (SVGElement | null)[] = [grid(app.view)];

  for (const room of layout.rooms) {
    const label = labelOf(plan, room);
    const selected = selection?.type === 'room' && label?.id === selection.id;
    layers.push(s('path', { d: pen.path([room.outline, ...room.islands]), class: `room${selected ? ' selected' : ''}`, 'fill-rule': 'evenodd' }));
  }

  layers.push(s('path', { d: pen.path(layout.outlines), class: 'walls', 'fill-rule': 'evenodd' }));
  for (const wall of plan.walls) {
    const selected = selection?.type === 'wall' && selection.id === wall.id;
    layers.push(s('path', { d: pen.path([wallBody(plan, wall)]), class: `wall-hit${selected ? ' selected' : ''}`, ...hit('wall', wall.id) }));
  }
  for (const opening of plan.openings) {
    const selected = selection?.type === 'opening' && selection.id === opening.id;
    layers.push(drawOpening(pen, plan, opening, `opening${selected ? ' selected' : ''}`, opening.id));
  }

  // Las medidas van debajo de los muebles: escritas encima parecerían medidas del mueble.
  const taped = tapedWall(app, plan);
  for (const room of layout.rooms) layers.push(...roomMeasures(pen, room, taped));

  const blocked = blockedFurniture(plan);
  for (const item of plan.furniture) {
    const selected = selection?.type === 'furniture' && selection.id === item.id;
    layers.push(drawFurniture(pen, item, selected, blocked.has(item.id)));
  }

  for (const room of layout.rooms) layers.push(roomName(pen, plan, room));
  for (const wall of plan.walls) {
    const isNew = !app.history.present.walls.some((w) => w.id === wall.id);
    const isSelected = selection?.type === 'wall' && selection.id === wall.id;
    if (isNew || isSelected || facesRoom(plan, wall.id, layout)) continue;
    const f = wallFrame(plan, wall);
    layers.push(pen.measure(f.a, f.b, scale(f.out, -1)));
  }

  layers.push(...selectionMeasures(pen, app, plan));
  layers.push(...pendingMarks(pen, app));
  svg.replaceChildren(...layers.filter((node) => node !== null));
}

class Pen {
  constructor(readonly view: View) {}

  at(p: Point): Point {
    const q = toScreen(this.view, p);
    return { x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 };
  }

  path(rings: readonly (readonly Point[])[]): string {
    return rings.map((ring) => `M${ring.map((p) => this.at(p)).map((p) => `${p.x} ${p.y}`).join('L')}Z`).join('');
  }

  line(p: Point, q: Point, cls: string): SVGLineElement {
    const [a, b] = [this.at(p), this.at(q)];
    return s('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: cls });
  }

  text(p: Point, content: string, cls: string, angle = 0): SVGTextElement {
    const at = this.at(p);
    // Nunca cabeza abajo.
    let turn = ((angle % 180) + 180) % 180;
    if (turn > 90.01) turn -= 180;
    if (turn > 89.99) turn = -90;
    return s('text', { x: at.x, y: at.y, class: cls, transform: turn ? `rotate(${turn} ${at.x} ${at.y})` : undefined }, content);
  }

  /** Medida escrita junto a una línea, del lado `toward`. Si no hay lugar, no se muestra. */
  measure(p: Point, q: Point, toward: Point): SVGTextElement | null {
    const size = distance(p, q);
    if (size * this.view.k < 44) return null;
    const middle = add(lerp(p, q, 0.5), scale(toward, 13 / this.view.k));
    return this.text(middle, formatMeters(size), 'measure', angleOf(sub(q, p)));
  }

  /** Cinta métrica: línea con topes y la medida sobre una etiqueta amarilla. */
  tape(p: Point, q: Point, toward: Point, gap = 0): SVGGElement {
    const k = this.view.k;
    const shift = scale(toward, gap / k);
    const [a, b] = [add(p, shift), add(q, shift)];
    const tick = scale(leftOf(unit(sub(q, p))), 5 / k);
    const label = formatMeters(distance(p, q));
    const width = label.length * 7 + 12;
    const inline = distance(p, q) * k > width + 16;
    const center = add(lerp(a, b, 0.5), inline ? { x: 0, y: 0 } : scale(toward, 18 / k));
    const at = this.at(center);
    return s(
      'g',
      { class: 'tape' },
      this.line(a, b, 'tape-line'),
      this.line(sub(a, tick), add(a, tick), 'tape-line'),
      this.line(sub(b, tick), add(b, tick), 'tape-line'),
      s('rect', { x: at.x - width / 2, y: at.y - 10, width, height: 20, rx: 2, class: 'tape-box' }),
      this.text(center, label, 'tape-text'),
    );
  }
}

const angleOf = (d: Point): number => (Math.atan2(d.y, d.x) * 180) / Math.PI;

function grid(view: View): SVGGElement {
  // Cada cuadro grande es 1 m; los chicos (50 y 10 cm) aparecen al acercarse.
  const defs = s('defs');
  const layers = s('g', { class: 'grid' }, defs);
  for (const [name, step] of [['fine', 100], ['half', 500], ['meter', 1000]] as const) {
    const size = step * view.k;
    if (size < 9) continue;
    const mod = (v: number) => ((v % size) + size) % size;
    defs.append(
      s(
        'pattern',
        { id: `grid-${name}`, width: size, height: size, patternUnits: 'userSpaceOnUse', x: mod(-view.x * view.k), y: mod(-view.y * view.k) },
        s('path', { d: `M${size} 0H0V${size}`, class: `grid-${name}` }),
      ),
    );
    layers.append(s('rect', { width: '100%', height: '100%', fill: `url(#grid-${name})` }));
  }
  return layers;
}

function drawOpening(pen: Pen, plan: Plan, o: Omit<Opening, 'id'>, cls: string, id?: string): SVGGElement {
  const f = wallFrame(plan, plan.walls.find((w) => w.id === o.wallId)!);
  const [start, end, t] = [o.offset, o.offset + o.width, f.thickness];
  const g = s('g', { class: cls, ...(id ? hit('opening', id) : {}) });
  const gap = [onWall(f, start), onWall(f, end), onWall(f, end, t), onWall(f, start, t)];
  g.append(s('path', { d: pen.path([gap]), class: 'opening-gap' }));
  g.append(pen.line(gap[0]!, gap[3]!, 'jamb'), pen.line(gap[1]!, gap[2]!, 'jamb'));
  if (o.kind === 'window') {
    for (const across of [0, t / 2, t]) g.append(pen.line(onWall(f, start, across), onWall(f, end, across), 'glass'));
    return g;
  }
  const across = o.swing === 'in' ? 0 : t;
  const [hingeAt, latchAt] = o.hinge === 'a' ? [start, end] : [end, start];
  const hinge = onWall(f, hingeAt, across);
  const latch = onWall(f, latchAt, across);
  const tip = add(hinge, scale(f.out, o.swing === 'in' ? -o.width : o.width));
  const sweep = cross(sub(tip, hinge), sub(latch, hinge)) > 0 ? 1 : 0;
  const [h, l, p, r] = [pen.at(hinge), pen.at(latch), pen.at(tip), o.width * pen.view.k];
  g.append(s('path', { d: `M${h.x} ${h.y}L${p.x} ${p.y}A${r} ${r} 0 0 ${sweep} ${l.x} ${l.y}Z`, class: 'swing' }));
  g.append(s('path', { d: `M${p.x} ${p.y}A${r} ${r} 0 0 ${sweep} ${l.x} ${l.y}`, class: 'arc' }));
  g.append(pen.line(hinge, tip, 'leaf'));
  return g;
}

function drawFurniture(pen: Pen, item: Furniture, selected: boolean, blocked: boolean): SVGGElement {
  const k = pen.view.k;
  const [w, d] = [item.width * k, item.depth * k];
  const at = pen.at(item);
  const cls = `furniture${selected ? ' selected' : ''}${blocked ? ' blocked' : ''}`;
  const g = s('g', { class: cls, ...hit('furniture', item.id) }, s('title', {}, `${item.name}, ${formatCm(item.width)} × ${formatCm(item.depth)} cm`));
  const box = s('g', { transform: `translate(${at.x} ${at.y}) rotate(${item.rotation})` });
  box.append(s('rect', { x: -w / 2, y: -d / 2, width: w, height: d, rx: Math.min(3, w / 8, d / 8), class: 'box' }), ...sketch(item, w, d));
  g.append(box);

  // El texto va a lo largo del lado más largo, y solo si entra.
  const wide = w >= d;
  const [long, short] = wide ? [w, d] : [d, w];
  const angle = item.rotation + (wide ? 0 : 90);
  const size = `${formatCm(item.width)} × ${formatCm(item.depth)}`;
  const down = { x: -Math.sin((readable(angle) * Math.PI) / 180), y: Math.cos((readable(angle) * Math.PI) / 180) };
  const fits = (text: string) => text.length * 6.4 < long - 6;
  const lines = [fits(item.name) ? item.name : null, fits(size) && short > 30 ? size : null].filter((line) => line !== null);
  if (short > 14) {
    lines.forEach((line, i) => {
      const offset = (i - (lines.length - 1) / 2) * 15;
      g.append(pen.text(add(item, scale(down, offset / k)), line, line === size ? 'furniture-size' : 'furniture-name', angle));
    });
  }
  return g;
}

/** El mismo giro que usa `Pen.text` para que el texto no quede cabeza abajo. */
function readable(angle: number): number {
  const turn = ((angle % 180) + 180) % 180;
  return turn > 89.99 ? turn - 180 : turn;
}

/** Un par de trazos para reconocer el mueble de un vistazo. La cabecera o el respaldo van arriba. */
function sketch(item: Furniture, w: number, d: number): SVGElement[] {
  const [left, top] = [-w / 2, -d / 2];
  const rect = (x: number, y: number, width: number, height: number) =>
    s('rect', { x, y, width: Math.max(0, width), height: Math.max(0, height), rx: 2, class: 'detail' });
  const line = (x1: number, y1: number, x2: number, y2: number) => s('line', { x1, y1, x2, y2, class: 'detail' });
  switch (item.kind) {
    case 'bed': {
      const pillows = item.width >= 1300 ? 2 : 1;
      const slot = w / pillows;
      return [
        ...Array.from({ length: pillows }, (_, i) => rect(left + slot * i + slot * 0.12, top + d * 0.04, slot * 0.76, d * 0.14)),
        line(left, top + d * 0.24, -left, top + d * 0.24),
      ];
    }
    case 'sofa':
      return [line(left + w * 0.09, top + d * 0.26, -left - w * 0.09, top + d * 0.26), line(left + w * 0.09, top + d * 0.26, left + w * 0.09, -top), line(-left - w * 0.09, top + d * 0.26, -left - w * 0.09, -top)];
    case 'closet':
      return [line(0, -top - d * 0.2, 0, -top), line(left, -top - d * 0.2, -left, -top - d * 0.2)];
    case 'chair':
      return [line(left, top + d * 0.2, -left, top + d * 0.2)];
    case 'fridge':
      return [line(left, -top - d * 0.12, -left, -top - d * 0.12)];
    case 'stove':
      return [-1, 1].flatMap((x) => [-1, 1].map((y) => s('circle', { cx: (x * w) / 4, cy: (y * d) / 4, r: Math.min(w, d) * 0.13, class: 'detail' })));
    default:
      return [];
  }
}

/** Pared que ya tiene una cinta encima: ahí se omite la medida común para que no se pisen. */
function tapedWall(app: App, plan: Plan): { a: Point; b: Point } | null {
  const { selection } = app;
  const opening = app.pendingOpening()?.opening ?? (selection?.type === 'opening' ? plan.openings.find((o) => o.id === selection.id) : undefined);
  const id = opening?.wallId ?? (selection?.type === 'wall' ? selection.id : undefined);
  const wall = plan.walls.find((w) => w.id === id);
  return wall ? wallFrame(plan, wall) : null;
}

function roomMeasures(pen: Pen, room: Room, taped: { a: Point; b: Point } | null): (SVGElement | null)[] {
  return [room.outline, ...room.islands].flatMap((ring, index) => {
    // El texto va del lado libre: adentro del contorno, afuera de las columnas.
    const turn = Math.sign(signedArea(ring)) * (index === 0 ? -1 : 1);
    return ring.map((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      if (taped && closestOnSegment(lerp(p, q, 0.5), taped.a, taped.b).distance < 1) return null;
      return pen.measure(p, q, scale(leftOf(unit(sub(q, p))), turn));
    });
  });
}

function roomName(pen: Pen, plan: Plan, room: Room): SVGGElement {
  const label = labelOf(plan, room);
  const name = label?.name ?? 'Ambiente';
  const k = pen.view.k;
  const half = { x: (Math.max(name.length * 8, 60) / 2 + 4) / k, y: 20 / k };
  const at = freeSpot(plan, room, half);
  return s(
    'g',
    { class: 'room-label', ...(label ? hit('room', label.id) : {}) },
    pen.text(add(at, { x: 0, y: -8 / k }), name, 'room-name'),
    pen.text(add(at, { x: 0, y: 10 / k }), formatArea(room.area), 'room-area'),
  );
}

/** Busca, cerca del centro, un lugar donde el nombre no quede encima de un mueble. */
function freeSpot(plan: Plan, room: Room, half: Point): Point {
  const boxes = plan.furniture.map(furnitureCorners).map((c) => ({
    left: Math.min(...c.map((p) => p.x)), right: Math.max(...c.map((p) => p.x)),
    top: Math.min(...c.map((p) => p.y)), bottom: Math.max(...c.map((p) => p.y)),
  }));
  const isFree = (p: Point) =>
    boxes.every((b) => p.x + half.x < b.left || p.x - half.x > b.right || p.y + half.y < b.top || p.y - half.y > b.bottom) &&
    [[-1.3, -1.6], [1.3, -1.6], [1.3, 1.6], [-1.3, 1.6]].every(([x, y]) => roomContains(room, { x: p.x + half.x * x!, y: p.y + half.y * y! }));
  if (isFree(room.center)) return room.center;
  const xs = room.outline.map((p) => p.x);
  const ys = room.outline.map((p) => p.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const STEPS = 16;
  const spots = Array.from({ length: (STEPS - 1) ** 2 }, (_, i) => ({
    x: x0 + (w * ((i % (STEPS - 1)) + 1)) / STEPS,
    y: y0 + (h * (Math.floor(i / (STEPS - 1)) + 1)) / STEPS,
  }));
  return spots.sort((p, q) => distance(p, room.center) - distance(q, room.center)).find(isFree) ?? room.center;
}

/** Distancias de una abertura a los dos extremos, del lado medido, y su ancho del lado de afuera. */
function openingTapes(pen: Pen, plan: Plan, o: Omit<Opening, 'id'>): SVGElement[] {
  const f = wallFrame(plan, plan.walls.find((w) => w.id === o.wallId)!);
  const end = o.offset + o.width;
  const gaps = [[0, o.offset], [end, f.length]].filter(([from, to]) => to! - from! > 1);
  return [
    ...gaps.map(([from, to]) => pen.tape(onWall(f, from!), onWall(f, to!), scale(f.out, -1), 14)),
    pen.tape(onWall(f, o.offset, f.thickness), onWall(f, end, f.thickness), f.out, 14),
  ];
}

function selectionMeasures(pen: Pen, app: App, plan: Plan): SVGElement[] {
  const { selection } = app;
  if (selection?.type === 'wall') {
    const wall = plan.walls.find((w) => w.id === selection.id);
    if (!wall) return [];
    const f = wallFrame(plan, wall);
    return [pen.tape(f.a, f.b, scale(f.out, -1), 14)];
  }
  if (selection?.type === 'opening') {
    const opening = plan.openings.find((o) => o.id === selection.id);
    return opening ? openingTapes(pen, plan, opening) : [];
  }
  if (selection?.type === 'furniture') {
    const item = plan.furniture.find((f) => f.id === selection.id);
    if (!item) return [];
    const axes = furnitureAxes(item);
    return clearances(item, app.layoutOf(plan)).map((c) => {
      const side = Math.abs(cross(unit(sub(c.to, c.from)), axes.x)) < 0.5 ? axes.y : axes.x;
      return pen.tape(c.from, c.to, side);
    });
  }
  return [];
}

/** Marcas de lo que va a pasar con el próximo clic. */
function pendingMarks(pen: Pen, app: App): SVGElement[] {
  const marks: SVGElement[] = [];
  const pendingOpening = app.pendingOpening();
  if (pendingOpening?.opening) {
    marks.push(drawOpening(pen, app.plan, pendingOpening.opening, 'opening pending'), ...openingTapes(pen, app.plan, pendingOpening.opening));
  }
  const pending = app.pendingWall();
  if (!pending || app.isPanning) return marks;
  const { snap } = pending;
  if (snap.guide) marks.push(pen.line(snap.guide, snap.point, 'guide'));
  const from = app.chain?.points.at(-1);
  if (from && distance(from, snap.point) > 1) marks.push(pen.line(from, snap.point, 'drawing'));
  if (!from && snap.face) {
    const { a, b } = snap.face;
    const corner = distance(a, snap.point) <= distance(b, snap.point) ? a : b;
    if (distance(corner, snap.point) > 1) marks.push(pen.tape(corner, snap.point, leftOf(unit(sub(b, a))), 14));
  }
  for (const p of app.chain?.points ?? []) {
    const at = pen.at(p);
    marks.push(s('circle', { cx: at.x, cy: at.y, r: 3.5, class: 'corner' }));
  }
  const at = pen.at(snap.point);
  marks.push(s('circle', { cx: at.x, cy: at.y, r: snap.kind === 'free' ? 4 : 7, class: `target ${snap.kind}` }));
  return marks;
}
