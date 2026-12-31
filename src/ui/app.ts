import { type Chain, extendChain, startChain } from '../model/drawing';
import {
  type Preset, addFurniture, duplicateFurniture, furnitureCorners, normalizeAngle, snapFurniture, updateFurniture,
} from '../model/furniture';
import { add, distance, dot, leftOf, scale, sub, unit } from '../model/geometry';
import { type History, commit, redo, startHistory, undo } from '../model/history';
import { addOpening, nearestFreeOffset, updateOpening } from '../model/openings';
import { type Layout, computeLayout, labelOf, roomContains, syncLabels } from '../model/rooms';
import { DRAW_STEP, type Snap, pointOnFace, snapDirection, snapNext, snapStart } from '../model/snapping';
import { type Opening, type Plan, type Point, type Result, emptyPlan } from '../model/types';
import { parseLength } from '../model/units';
import { localTo, moveWall, removeWall, wallAt, wallFrame } from '../model/walls';
import { savePlan } from './storage';
import { type View, fitView, toPlan, zoomAt } from './view';

export type Tool = 'select' | 'wall' | 'door' | 'window';
export type Selection = { type: 'wall' | 'opening' | 'furniture' | 'room'; id: string };

/** Pixeles alrededor del cursor en los que algo «engancha». */
const SNAP_PX = 12;
const DRAG_THRESHOLD_PX = 4;
const OPENING_WIDTH = { door: 800, window: 1200 };

export interface Pending {
  snap: Snap;
  /** Largo escrito o apuntado; `null` antes de marcar la primera esquina. */
  length: number | null;
  error: string | null;
}

interface Drag {
  start: Point;
  base: Plan;
  target: Selection | null;
  view: View;
  screen: Point;
  moved: boolean;
}

/** Estado del editor y todas las acciones. No dibuja: avisa con `onChange`. */
export class App {
  history: History;
  tool: Tool = 'select';
  selection: Selection | null = null;
  chain: Chain | null = null;
  typed = '';
  view: View = { x: 0, y: 0, k: 0.1 };
  size = { width: 800, height: 600 };
  thickness = 150;
  message: { text: string; tone: 'info' | 'error' } | null = null;
  saved = true;
  cursor: Point | null = null;
  /** Se está usando con el dedo: no hay cursor flotando, así que tocar apunta y un botón confirma. */
  touch = false;
  onChange: () => void = () => {};

  private draft: Plan | null = null;
  private drag: Drag | null = null;
  private forcedDir: { dir: Point; at: Point } | null = null;
  private layouts = new WeakMap<Plan, Layout>();
  private messageTimer = 0;

  constructor(plan: Plan | null) {
    this.history = startHistory(plan ?? emptyPlan());
    if (this.isEmpty) this.tool = 'wall';
  }

  /* ---------- Consultas ---------- */

  /** Plano a mostrar; durante un arrastre incluye el movimiento sin confirmar. */
  get plan(): Plan {
    return this.draft ?? this.history.present;
  }

  get isEmpty(): boolean {
    const { walls, furniture } = this.history.present;
    return walls.length === 0 && furniture.length === 0;
  }

  get isPanning(): boolean {
    return this.drag !== null && this.drag.moved && this.drag.target === null;
  }

  layoutOf(plan: Plan): Layout {
    let layout = this.layouts.get(plan);
    if (!layout) this.layouts.set(plan, (layout = computeLayout(plan)));
    return layout;
  }

  /** Lo que pasaría al hacer clic (o Enter) ahora mismo con la herramienta Pared. */
  pendingWall(): Pending | null {
    if (this.tool !== 'wall' || !this.cursor) return null;
    const plan = this.history.present;
    const layout = this.layoutOf(plan);
    const tolerance = SNAP_PX / this.view.k;
    const parsed = this.typed.trim() === '' ? null : parseLength(this.typed);
    const error = parsed && !parsed.ok ? parsed.error : null;
    const typed = parsed?.ok ? parsed.mm : null;

    if (!this.chain) {
      const snap = snapStart(this.cursor, plan, layout, tolerance);
      if (typed === null || !snap.face) return { snap, length: null, error };
      const size = distance(snap.face.a, snap.face.b);
      if (typed > size) return { snap, length: null, error: 'Esa distancia se pasa del largo de la pared' };
      const nearA = distance(snap.face.a, snap.point) <= size / 2;
      return { snap: { ...snap, point: pointOnFace(snap.face, nearA ? typed : size - typed) }, length: null, error };
    }

    const from = this.chain.points.at(-1)!;
    const before = this.chain.points.at(-2);
    if (typed !== null) {
      const dir = this.forcedDir?.dir ?? snapDirection(from, this.cursor, before && sub(from, before)).dir;
      return { snap: { point: add(from, scale(dir, typed)), kind: 'free' }, length: typed, error };
    }
    let cursor = this.cursor;
    if (this.forcedDir) {
      const reach = Math.max(DRAW_STEP * 2, Math.abs(dot(sub(cursor, from), this.forcedDir.dir)));
      cursor = add(from, scale(this.forcedDir.dir, reach));
    }
    const snap = snapNext(cursor, this.chain.points, plan, layout, tolerance);
    return { snap, length: distance(from, snap.point), error };
  }

  /** El plano como quedaría con el tramo que se está por marcar. */
  previewWall(): Plan | null {
    const pending = this.pendingWall();
    if (!this.chain || !pending) return null;
    const step = extendChain(this.history.present, this.chain, pending.snap.point, this.thickness);
    return step.ok ? this.settle(step.plan) : null;
  }

  /** Puerta o ventana que se colocaría en la posición del cursor. */
  pendingOpening(): { opening: Omit<Opening, 'id'> | null; error: string | null } | null {
    if ((this.tool !== 'door' && this.tool !== 'window') || !this.cursor) return null;
    const plan = this.history.present;
    const wall = wallAt(plan, this.cursor, SNAP_PX / this.view.k);
    if (!wall) return { opening: null, error: null };
    const width = OPENING_WIDTH[this.tool];
    const { along } = localTo(wallFrame(plan, wall), this.cursor);
    const wanted = Math.round((along - width / 2) / DRAW_STEP) * DRAW_STEP;
    const offset = nearestFreeOffset(plan, wall.id, wanted, width);
    if (offset === null) {
      const what = this.tool === 'door' ? 'una puerta' : 'una ventana';
      return { opening: null, error: `En esta pared no entra ${what} de ${width / 10} cm` };
    }
    return { opening: { wallId: wall.id, kind: this.tool, offset, width, hinge: 'a', swing: 'in' }, error: null };
  }

  /* ---------- Cambios del plano ---------- */

  /** Pone al día los nombres de los ambientes. Las paredes no cambian, así que el cálculo se reaprovecha. */
  private settle(plan: Plan): Plan {
    const layout = this.layoutOf(plan);
    const settled = syncLabels(plan, layout);
    this.layouts.set(settled, layout);
    return settled;
  }

  apply(plan: Plan): void {
    this.draft = null;
    this.history = commit(this.history, this.settle(plan));
    this.afterChange();
  }

  /** Aplica un resultado del modelo. Devuelve el error para mostrarlo junto al campo. */
  tryApply(result: Result): string | null {
    if (!result.ok) return result.error;
    this.apply(result.plan);
    return null;
  }

  /** Reemplaza el plano entero (importar, plano nuevo). Se puede deshacer. */
  replace(plan: Plan): void {
    this.endChain();
    this.selection = null;
    this.apply(plan);
    this.setTool(this.isEmpty ? 'wall' : 'select');
    this.fit();
  }

  /** Toma los cambios hechos en otra pestaña, sin volver a guardarlos. */
  syncFromOutside(plan: Plan): void {
    this.cancelDrag();
    this.endChain();
    this.history = commit(this.history, plan);
    this.dropStaleSelection();
    this.onChange();
  }

  private afterChange(): void {
    this.dropStaleSelection();
    this.saved = savePlan(this.history.present);
    this.onChange();
  }

  private dropStaleSelection(): void {
    const { walls, openings, furniture, labels } = this.history.present;
    const lists = { wall: walls, opening: openings, furniture, room: labels };
    const selected = this.selection;
    if (selected && !lists[selected.type].some((item) => item.id === selected.id)) this.selection = null;
  }

  undo(): void {
    if (this.drag) return;
    if (this.chain && this.chain.points.length === 1) return this.endChain();
    this.history = undo(this.history);
    if (this.chain) this.chain = { ...this.chain, points: this.chain.points.slice(0, -1), wallIds: this.chain.wallIds.slice(0, -1) };
    this.typed = '';
    this.afterChange();
  }

  redo(): void {
    if (this.drag) return;
    this.endChain();
    this.history = redo(this.history);
    this.afterChange();
  }

  deleteSelection(): void {
    const { selection, plan } = this;
    if (!selection || selection.type === 'room') return;
    this.selection = null;
    if (selection.type === 'wall') this.apply(removeWall(plan, selection.id));
    if (selection.type === 'opening') this.apply({ ...plan, openings: plan.openings.filter((o) => o.id !== selection.id) });
    if (selection.type === 'furniture') this.apply({ ...plan, furniture: plan.furniture.filter((f) => f.id !== selection.id) });
  }

  addFurniture(preset: Preset): void {
    const middle = toPlan(this.view, { x: this.size.width / 2, y: this.size.height / 2 });
    const center = { x: Math.round(middle.x / 10) * 10, y: Math.round(middle.y / 10) * 10 };
    while (this.plan.furniture.some((f) => distance(f, center) < 50)) {
      center.x += 200;
      center.y += 200;
    }
    this.setTool('select');
    const added = addFurniture(this.history.present, preset, center);
    this.selection = { type: 'furniture', id: added.id };
    this.apply(added.plan);
  }

  duplicateSelection(): void {
    if (this.selection?.type !== 'furniture') return;
    const copy = duplicateFurniture(this.plan, this.selection.id);
    if (!copy) return;
    this.selection = { type: 'furniture', id: copy.id };
    this.apply(copy.plan);
  }

  rotateSelection(degrees = 90): void {
    const item = this.selectedFurniture();
    if (item) this.apply(updateFurniture(this.plan, item.id, { rotation: normalizeAngle(item.rotation + degrees) }));
  }

  nudgeSelection(dx: number, dy: number): boolean {
    const item = this.selectedFurniture();
    if (!item) return false;
    this.apply(updateFurniture(this.plan, item.id, { x: item.x + dx, y: item.y + dy }));
    return true;
  }

  private selectedFurniture() {
    return this.selection?.type === 'furniture' ? this.plan.furniture.find((f) => f.id === this.selection!.id) : undefined;
  }

  /* ---------- Herramientas y avisos ---------- */

  setTool(tool: Tool): void {
    this.cancelDrag();
    this.endChain();
    this.tool = tool;
    if (tool !== 'select') this.selection = null;
    this.onChange();
  }

  select(selection: Selection | null): void {
    this.selection = selection;
    this.onChange();
  }

  notify(text: string, tone: 'info' | 'error' = 'info'): void {
    this.message = { text, tone };
    clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.message = null;
      this.onChange();
    }, 6000);
    this.onChange();
  }

  setTyped(text: string): void {
    this.typed = text;
    this.onChange();
  }

  /** Escape: suelta lo que se esté haciendo, de lo más chico a lo más grande. */
  escape(): void {
    if (this.drag) this.cancelDrag();
    else if (this.typed) this.typed = '';
    else if (this.chain) this.endChain();
    else if (this.selection) this.selection = null;
    else this.tool = 'select';
    this.onChange();
  }

  /** Las flechas fijan la dirección del próximo tramo, sin depender del mouse. */
  pointTo(dir: Point): void {
    if (!this.chain) return;
    this.cursor ??= this.chain.points.at(-1)!;
    this.forcedDir = { dir, at: this.cursor };
    this.onChange();
  }

  /** Marca la esquina pendiente: clic o Enter. */
  confirmWall(): void {
    const pending = this.pendingWall();
    if (!pending) return;
    if (pending.error) return this.notify(pending.error, 'error');
    const { point } = pending.snap;
    if (!this.chain) {
      const { face } = pending.snap;
      const corner = face && (distance(face.a, point) <= distance(face.b, point) ? face.a : face.b);
      this.chain = startChain(this.history.present, point, corner);
      this.selection = null;
      this.typed = '';
      this.waitForAim();
      return this.onChange();
    }
    const step = extendChain(this.history.present, this.chain, point, this.thickness);
    if (!step.ok) return this.notify(step.error, 'error');
    const roomsBefore = new Set(this.history.present.labels.map((l) => l.id));
    this.typed = '';
    this.forcedDir = null;
    this.chain = step.finished ? null : step.chain;
    this.waitForAim();
    this.apply(step.plan);
    if (step.finished) {
      // Al cerrar un ambiente se lo selecciona para poder nombrarlo; si no, queda a mano la última pared.
      const room = this.history.present.labels.find((l) => !roomsBefore.has(l.id));
      this.select(room ? { type: 'room', id: room.id } : { type: 'wall', id: step.chain.wallIds.at(-1)! });
    }
  }

  /** Con el dedo, el punto recién marcado no sirve de dirección: hay que volver a apuntar. */
  private waitForAim(): void {
    if (this.touch) this.cursor = null;
  }

  finishChain(): void {
    this.endChain();
    this.waitForAim();
    this.onChange();
  }

  private endChain(): void {
    this.chain = null;
    this.typed = '';
    this.forcedDir = null;
  }

  /* ---------- Mouse ---------- */

  pointerDown(screen: Point, target: Selection | null, pan: boolean): void {
    const at = toPlan(this.view, screen);
    this.cursor = at;
    if (pan) this.startDrag(screen, null);
    else if (this.tool === 'wall') {
      const aiming = this.touch && (this.chain !== null || this.pendingWall()?.snap.face !== undefined);
      if (aiming) this.onChange();
      else this.confirmWall();
    }
    else if (this.tool === 'select') this.startDrag(screen, target);
    else {
      const pending = this.pendingOpening();
      if (pending?.opening) {
        const added = addOpening(this.history.present, pending.opening);
        if (!added.ok) return this.notify(added.error, 'error');
        this.tool = 'select';
        this.selection = { type: 'opening', id: added.id! };
        this.apply(added.plan);
      } else this.notify(pending?.error ?? 'Hacé clic sobre una pared', 'error');
    }
  }

  private startDrag(screen: Point, target: Selection | null): void {
    this.drag = { start: toPlan(this.view, screen), base: this.history.present, target, view: this.view, screen, moved: false };
    if (target && target.type !== 'room') this.selection = target;
    this.onChange();
  }

  pointerMove(screen: Point): void {
    this.cursor = toPlan(this.view, screen);
    if (this.forcedDir && distance(this.cursor, this.forcedDir.at) * this.view.k > 8) this.forcedDir = null;
    const { drag } = this;
    if (drag) {
      if (!drag.moved && distance(screen, drag.screen) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      if (!drag.target || drag.target.type === 'room') {
        const shift = scale(sub(screen, drag.screen), 1 / drag.view.k);
        this.view = { ...drag.view, x: drag.view.x - shift.x, y: drag.view.y - shift.y };
      } else {
        const next = this.dragged(drag, sub(this.cursor, drag.start));
        if (next) this.draft = this.settle(next);
      }
    }
    this.onChange();
  }

  /** Plano resultante del arrastre, o `null` si esa posición no es válida. */
  private dragged({ base, target }: Drag, delta: Point): Plan | null {
    if (target?.type === 'furniture') {
      const item = base.furniture.find((f) => f.id === target.id);
      if (!item) return null;
      const free = { ...item, x: Math.round((item.x + delta.x) / 10) * 10, y: Math.round((item.y + delta.y) / 10) * 10 };
      return updateFurniture(base, item.id, snapFurniture(base, this.layoutOf(base), free, SNAP_PX / this.view.k));
    }
    if (target?.type === 'opening') {
      const opening = base.openings.find((o) => o.id === target.id);
      const wall = base.walls.find((w) => w.id === opening?.wallId);
      if (!opening || !wall) return null;
      const wanted = Math.round((opening.offset + dot(delta, wallFrame(base, wall).dir)) / 10) * 10;
      const offset = nearestFreeOffset(base, wall.id, wanted, opening.width, opening.id);
      const moved = offset === null ? null : updateOpening(base, opening.id, { offset });
      return moved?.ok ? moved.plan : null;
    }
    if (target?.type === 'wall') {
      const wall = base.walls.find((w) => w.id === target.id);
      if (!wall) return null;
      const amount = Math.round(dot(delta, leftOf(wallFrame(base, wall).dir)) / DRAW_STEP) * DRAW_STEP;
      const moved = moveWall(base, wall.id, amount);
      return moved.ok ? moved.plan : null;
    }
    return null;
  }

  pointerUp(): void {
    const { drag, draft } = this;
    this.drag = null;
    if (!drag) return;
    if (draft) return this.apply(draft);
    if (!drag.moved && this.tool === 'select' && (!drag.target || drag.target.type === 'room')) {
      this.selection = drag.target ?? this.roomAt(drag.start);
    }
    this.onChange();
  }

  private roomAt(p: Point): Selection | null {
    const room = this.layoutOf(this.plan).rooms.find((r) => roomContains(r, p));
    const label = room && labelOf(this.plan, room);
    return label ? { type: 'room', id: label.id } : null;
  }

  pointerLeave(): void {
    if (this.drag || this.chain || (this.touch && this.tool === 'wall')) return;
    this.cursor = null;
    this.onChange();
  }

  cancelDrag(): void {
    this.drag = null;
    this.draft = null;
  }

  /* ---------- Vista ---------- */

  zoom(factor: number, at: Point = { x: this.size.width / 2, y: this.size.height / 2 }): void {
    this.view = zoomAt(this.view, at, factor);
    this.onChange();
  }

  fit(): void {
    const { plan, size } = this;
    this.view = fitView([...this.layoutOf(plan).outlines.flat(), ...plan.furniture.flatMap(furnitureCorners)], size.width, size.height);
    this.onChange();
  }

  /** Dirección de una pared en palabras, para nombrar sus extremos. */
  endNames(wallId: string): { a: string; b: string } {
    const wall = this.plan.walls.find((w) => w.id === wallId)!;
    const f = wallFrame(this.plan, wall);
    const d = unit(sub(f.b, f.a));
    if (Math.abs(d.x) >= Math.abs(d.y)) return d.x > 0 ? { a: 'izquierdo', b: 'derecho' } : { a: 'derecho', b: 'izquierdo' };
    return d.y > 0 ? { a: 'de arriba', b: 'de abajo' } : { a: 'de abajo', b: 'de arriba' };
  }
}
