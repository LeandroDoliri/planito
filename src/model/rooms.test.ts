import { describe, expect, it } from 'vitest';
import { computeLayout, facesRoom, labelOf, renameRoom, roomContains, syncLabels } from './rooms';
import { bedroom, draw, ok, pt } from './test-helpers';
import { emptyPlan, type Plan } from './types';
import { moveWall, removeWall } from './walls';

const synced = (plan: Plan) => syncLabels(plan, computeLayout(plan));
const areas = (plan: Plan) => computeLayout(plan).rooms.map((r) => +(r.area / 1e6).toFixed(3)).sort((a, b) => a - b);

describe('detección', () => {
  it('no hay ambiente hasta que se cierra', () => {
    expect(areas(draw(emptyPlan(), [pt(0, 0), pt(3500, 0), pt(3500, 4000), pt(0, 4000)]).plan)).toEqual([]);
  });

  it('una divisoria apoyada en dos caras parte el ambiente y descuenta su grosor', () => {
    const { plan } = draw(bedroom().plan, [pt(0, 2000), pt(3500, 2000)], 100);
    expect(areas(plan)).toEqual([6.65, 7]);
  });

  it('una divisoria que no llega no parte nada', () => {
    expect(areas(draw(bedroom().plan, [pt(0, 2000), pt(2000, 2000)], 100).plan)).toEqual([13.8]);
  });

  it('una divisoria en diagonal también cierra', () => {
    const { plan } = draw(bedroom().plan, [pt(0, 1000), pt(3500, 3000)], 100);
    expect(areas(plan)).toHaveLength(2);
  });

  it('un placard contra una esquina', () => {
    const { plan } = draw(bedroom().plan, [pt(2000, 0), pt(2000, 600), pt(0, 600)], 100);
    expect(areas(plan)).toEqual([1.2, 14 - 2.1 * 0.7]);
  });

  it('una forma en L mide todas sus caras interiores', () => {
    const { plan } = draw(emptyPlan(), [pt(0, 0), pt(5000, 0), pt(5000, 2000), pt(2000, 2000), pt(2000, 4000), pt(0, 4000), pt(0, 0)]);
    expect(areas(plan)).toEqual([14]);
    const room = computeLayout(plan).rooms[0]!;
    expect(room.outline).toHaveLength(6);
    expect(roomContains(room, room.center)).toBe(true);
  });

  it('un bloque suelto se descuenta del ambiente que lo rodea', () => {
    const { plan } = draw(bedroom().plan, [pt(1000, 1000), pt(2000, 1000), pt(2000, 2000), pt(1000, 2000), pt(1000, 1000)], 100);
    expect(areas(plan)).toEqual([1, 14 - 1.44]);
  });

  it('paredes que se cruzan', () => {
    let plan = draw(emptyPlan(), [pt(-500, 0), pt(3500, 0)], 100).plan;
    plan = draw(plan, [pt(3000, -500), pt(3000, 3500)], 100).plan;
    plan = draw(plan, [pt(3500, 3000), pt(-500, 3000)], 100).plan;
    plan = draw(plan, [pt(0, 3500), pt(0, -500)], 100).plan;
    expect(areas(plan)).toHaveLength(1);
  });
});

describe('nombres', () => {
  it('numera los ambientes nuevos y conserva el nombre al mover paredes', () => {
    const { plan, ids } = bedroom();
    const first = synced(plan);
    expect(first.labels.map((l) => l.name)).toEqual(['Ambiente 1']);
    const moved = synced(ok(moveWall(renameRoom(first, first.labels[0]!.id, 'Dormitorio'), ids[1]!, 1000)).plan);
    expect(moved.labels.map((l) => l.name)).toEqual(['Dormitorio']);
  });

  it('al dividir, el nombre queda en uno de los dos', () => {
    let plan = synced(bedroom().plan);
    plan = renameRoom(plan, plan.labels[0]!.id, 'Living');
    plan = synced(draw(plan, [pt(0, 1500), pt(3500, 1500)], 100).plan);
    expect(plan.labels.map((l) => l.name).sort()).toEqual(['Ambiente 1', 'Living']);
    expect(computeLayout(plan).rooms.every((r) => labelOf(plan, r))).toBe(true);
  });

  it('un nombre propio espera si el ambiente se abre; uno automático no', () => {
    const { plan, ids } = bedroom();
    const base = synced(plan);
    expect(synced(removeWall(base, ids[0]!)).labels).toEqual([]);
    expect(synced(removeWall(renameRoom(base, base.labels[0]!.id, 'Baño'), ids[0]!)).labels).toHaveLength(1);
  });
});

it('sabe qué paredes ya muestran su medida dentro de un ambiente', () => {
  const { plan, ids } = draw(bedroom().plan, [pt(5000, 0), pt(6000, 0)]);
  const layout = computeLayout(plan);
  expect(facesRoom(plan, plan.walls[0]!.id, layout)).toBe(true);
  expect(facesRoom(plan, ids[0]!, layout)).toBe(false);
});
