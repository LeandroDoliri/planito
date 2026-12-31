import { expect, it } from 'vitest';
import { type Chain, extendChain, startChain } from './drawing';
import { computeLayout } from './rooms';
import { bedroom, ok, pt } from './test-helpers';
import { type Plan, type Point, emptyPlan } from './types';

function follow(plan: Plan, points: Point[]) {
  let chain: Chain = startChain(plan, points[0]!);
  const finished: boolean[] = [];
  for (const p of points.slice(1)) {
    const step = ok(extendChain(plan, chain, p, 150));
    ({ plan, chain } = step);
    finished.push(step.finished);
  }
  return { plan, finished };
}

it('termina al volver al comienzo', () => {
  const { plan, finished } = follow(emptyPlan(), [pt(0, 0), pt(3500, 0), pt(3500, 4000), pt(0, 4000), pt(0, 0)]);
  expect(finished).toEqual([false, false, false, true]);
  expect(plan.nodes).toHaveLength(4);
  expect(computeLayout(plan).rooms[0]!.area).toBe(14e6);
});

it('termina al llegar a una pared existente', () => {
  const { plan, finished } = follow(bedroom().plan, [pt(3650, 0), pt(6650, 0), pt(6650, 4000), pt(3650, 4000)]);
  expect(finished).toEqual([false, false, true]);
  expect(computeLayout(plan).rooms).toHaveLength(2);
});

it('se puede cortar y retomar sin perder la orientación', () => {
  const half = follow(emptyPlan(), [pt(0, 0), pt(0, 4000), pt(3500, 4000)]).plan;
  const { plan } = follow(half, [pt(3500, 4000), pt(3500, 0), pt(0, 0)]);
  expect(computeLayout(plan).rooms[0]!.area).toBe(14e6);
});

it('una divisoria deja libre la distancia medida, se dibuje para donde se dibuje', () => {
  const areasFrom = (from: Point, to: Point, corner: Point) => {
    const { plan } = bedroom();
    const step = ok(extendChain(plan, startChain(plan, from, corner), to, 100));
    expect(step.finished).toBe(true);
    return computeLayout(step.plan).rooms.map((r) => r.area / 1e6).sort((a, b) => a - b);
  };
  // 1,50 m libres × 3,50 = 5,25 m²; el resto pierde los 10 cm del grosor.
  const expected = [5.25, 8.4];
  expect(areasFrom(pt(0, 1500), pt(3500, 1500), pt(0, 0))).toEqual(expected);
  expect(areasFrom(pt(3500, 1500), pt(0, 1500), pt(3500, 0))).toEqual(expected);
  expect(areasFrom(pt(0, 2500), pt(3500, 2500), pt(0, 4000))).toEqual(expected);
});
