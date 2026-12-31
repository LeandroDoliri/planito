import { describe, expect, it } from 'vitest';
import { addOpening, nearestFreeOffset, openingsOf, updateOpening } from './openings';
import { bedroom, ok } from './test-helpers';
import type { Opening, Plan } from './types';
import { moveWall, removeWall, setWallLength } from './walls';

const door = (wallId: string, offset: number, width = 800): Omit<Opening, 'id'> => ({ wallId, offset, width, kind: 'door', hinge: 'a', swing: 'in' });

function withOpenings() {
  const { plan, ids } = bedroom();
  const wall = ids[0]!;
  let next: Plan = ok(addOpening(plan, door(wall, 500))).plan;
  next = ok(addOpening(next, { ...door(wall, 2000, 1200), kind: 'window' })).plan;
  return { plan: next, wall, ids };
}

describe('colocar', () => {
  it('rechaza lo que se sale o se superpone', () => {
    const { plan, wall } = withOpenings();
    expect(addOpening(plan, door(wall, 3000)).ok).toBe(false);
    expect(addOpening(plan, door(wall, -10)).ok).toBe(false);
    expect(addOpening(plan, door(wall, 1000)).ok).toBe(false);
    expect(addOpening(plan, door(wall, 1300, 700)).ok).toBe(true);
  });

  it('busca el hueco libre más cercano', () => {
    const { plan, wall } = withOpenings();
    expect(nearestFreeOffset(plan, wall, 1000, 700)).toBe(1300);
    expect(nearestFreeOffset(plan, wall, -300, 500)).toBe(0);
    expect(nearestFreeOffset(plan, wall, 1000, 900)).toBeNull();
    const first = openingsOf(plan, wall)[0]!;
    expect(nearestFreeOffset(plan, wall, 900, 800, first.id)).toBe(900);
  });

  it('edita con medidas exactas y avisa si no entra', () => {
    const { plan, wall } = withOpenings();
    const [first] = openingsOf(plan, wall);
    expect(ok(updateOpening(plan, first!.id, { offset: 625 })).plan.openings[0]!.offset).toBe(625);
    expect(updateOpening(plan, first!.id, { width: 1600 }).ok).toBe(false);
  });
});

describe('acompañan a la pared', () => {
  it('al mover la pared, siguen en su lugar sobre ella', () => {
    const { plan, wall } = withOpenings();
    expect(ok(moveWall(plan, wall, 500)).plan.openings).toEqual(plan.openings);
  });

  it('al correr el extremo de origen, mantienen la distancia al otro', () => {
    const { plan, wall } = withOpenings();
    const next = ok(setWallLength(plan, wall, 4500, 'a')).plan;
    expect(openingsOf(next, wall).map((o) => o.offset)).toEqual([1500, 3000]);
  });

  it('al acortar se reacomodan, y si no entran se rechaza', () => {
    const { plan, wall } = withOpenings();
    expect(openingsOf(ok(setWallLength(plan, wall, 2500)).plan, wall).map((o) => o.offset)).toEqual([500, 1300]);
    expect(openingsOf(ok(setWallLength(plan, wall, 2000)).plan, wall).map((o) => o.offset)).toEqual([0, 800]);
    expect(setWallLength(plan, wall, 1900).ok).toBe(false);
  });

  it('al borrar la pared se van con ella', () => {
    const { plan, wall } = withOpenings();
    expect(removeWall(plan, wall).openings).toEqual([]);
  });
});
