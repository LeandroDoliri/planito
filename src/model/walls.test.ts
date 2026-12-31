import { describe, expect, it } from 'vitest';
import { computeLayout } from './rooms';
import { bedroom, draw, ok, pt } from './test-helpers';
import { emptyPlan, type Plan } from './types';
import { addWall, moveWall, openChainAt, removeWall, reshapeWall, setWallLength, wallLength } from './walls';

const areas = (plan: Plan) => computeLayout(plan).rooms.map((r) => Math.round(r.area / 1e4) / 100).sort((a, b) => a - b);
const lengthOf = (plan: Plan, id: string) => wallLength(plan, plan.walls.find((w) => w.id === id)!);

/** Dormitorio y, a la derecha, otro ambiente de 3 × 4 que usa la pared del medio. */
function twoRooms() {
  const first = bedroom();
  const second = draw(first.plan, [pt(3650, 0), pt(6650, 0), pt(6650, 4000), pt(3650, 4000)]);
  return { plan: second.plan, first: first.ids, second: second.ids };
}

describe('largo y ambientes', () => {
  it('3,5 × 4 m dibujados son 14 m² libres, con cualquier grosor y sentido', () => {
    expect(areas(bedroom().plan)).toEqual([14]);
    const reversed = [pt(0, 0), pt(0, 4000), pt(3500, 4000), pt(3500, 0), pt(0, 0)];
    expect(areas(draw(emptyPlan(), reversed, 300).plan)).toEqual([14]);
  });

  it('una pared compartida da dos ambientes exactos', () => expect(areas(twoRooms().plan)).toEqual([12, 14]));

  it('cambiar el largo ensancha el ambiente y lo deja en escuadra', () => {
    const { plan, ids } = bedroom();
    const next = ok(setWallLength(plan, ids[0]!, 4000)).plan;
    expect(areas(next)).toEqual([16]);
    expect(ids.map((id) => lengthOf(next, id))).toEqual([4000, 4000, 4000, 4000]);
  });

  it('al ensanchar un ambiente, el vecino sigue pegado a la pared compartida', () => {
    const { plan, first } = twoRooms();
    expect(areas(ok(setWallLength(plan, first[0]!, 4000)).plan)).toEqual([10, 16]);
  });

  it('el largo del ambiente vecino se cambia sin tocar el primero', () => {
    const { plan, second } = twoRooms();
    for (const id of [second[0]!, second[2]!]) expect(areas(ok(setWallLength(plan, id, 2500)).plan)).toEqual([10, 14]);
  });

  it('en un triángulo solo se corre la punta', () => {
    const { plan, ids } = draw(emptyPlan(), [pt(0, 0), pt(3000, 0), pt(0, 3000), pt(0, 0)]);
    const next = ok(setWallLength(plan, ids[0]!, 4000)).plan;
    expect(lengthOf(next, ids[0]!)).toBeCloseTo(4000);
    expect(lengthOf(next, ids[2]!)).toBe(3000);
  });

  it('rechaza largos inválidos y paredes repetidas', () => {
    const { plan, ids } = bedroom();
    expect(setWallLength(plan, ids[0]!, 10).ok).toBe(false);
    expect(addWall(plan, pt(3500, 0), pt(0, 0), 150, 1).ok).toBe(false);
    expect(addWall(plan, pt(0, 0), pt(0, 10), 150, 1).ok).toBe(false);
  });
});

describe('mover, grosor y borrar', () => {
  it('mover una pared estira las que están en escuadra', () => {
    const { plan, ids } = bedroom();
    const grown = [500, -500].map((d) => areas(ok(moveWall(plan, ids[1]!, d)).plan)[0]!).sort((a, b) => a - b);
    expect(grown).toEqual([12, 16]);
  });

  it('mover la pared de arriba mantiene cerrados los dos ambientes', () => {
    const { plan, second } = twoRooms();
    expect(areas(ok(moveWall(plan, second[0]!, 500)).plan)).toEqual([13.5, 15.75]);
  });

  it('no deja una pared vecina en cero', () => {
    const { plan, ids } = bedroom();
    expect([3500, -3500].some((d) => !moveWall(plan, ids[1]!, d).ok)).toBe(true);
  });

  it('el grosor no cambia el ambiente medido y corre lo apoyado del otro lado', () => {
    const { plan, first } = twoRooms();
    const next = ok(reshapeWall(plan, first[1]!, { thickness: 300 })).plan;
    expect(areas(next)).toEqual([11.4, 14]);
  });

  it('dar vuelta el grosor lo pasa adentro del ambiente', () => {
    const { plan, ids } = bedroom();
    const wall = plan.walls.find((w) => w.id === ids[1])!;
    expect(areas(ok(reshapeWall(plan, wall.id, { side: wall.side === 1 ? -1 : 1 })).plan)).toEqual([13.4]);
  });

  it('borrar una pared se lleva sus esquinas sueltas y abre el ambiente', () => {
    const { plan, ids } = bedroom();
    const open = removeWall(plan, ids[0]!);
    expect(open.nodes).toHaveLength(4);
    expect(areas(open)).toEqual([]);
    expect(removeWall(removeWall(open, ids[1]!), ids[2]!).nodes).toHaveLength(2);
  });
});

it('retoma un trazo abierto desde su punta', () => {
  const { plan, ids } = draw(emptyPlan(), [pt(0, 0), pt(3000, 0), pt(3000, 2000)]);
  expect(openChainAt(plan, pt(3000, 2000)).wallIds).toEqual(ids);
  expect(openChainAt(plan, pt(0, 0)).wallIds).toEqual([]);
  expect(openChainAt(bedroom().plan, pt(0, 0)).wallIds).toEqual([]);
});
