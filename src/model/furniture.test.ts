import { expect, it } from 'vitest';
import { PRESETS, addFurniture, blockedFurniture, clearances, duplicateFurniture, snapFurniture, updateFurniture } from './furniture';
import { computeLayout } from './rooms';
import { bedroom, pt } from './test-helpers';

const bed = PRESETS.find((p) => p.name === 'Cama 2 plazas')!;

it('la cama se pega a la esquina y el espacio libre es exacto', () => {
  const { plan } = bedroom();
  const layout = computeLayout(plan);
  const added = addFurniture(plan, bed, pt(760, 1010));
  const item = added.plan.furniture[0]!;
  expect(snapFurniture(added.plan, layout, item, 100)).toEqual(pt(700, 950));
  const placed = { ...item, x: 700, y: 950 };
  expect(clearances(placed, layout).map((c) => Math.round(c.distance)).sort((a, b) => a - b)).toEqual([2100, 2100]);
});

it('rotada 90° también se pega', () => {
  const { plan } = bedroom();
  const added = addFurniture(plan, bed, pt(2500, 760));
  const item = { ...added.plan.furniture[0]!, rotation: 90 };
  expect(snapFurniture(added.plan, computeLayout(plan), item, 100)).toEqual(pt(2550, 700));
});

it('avisa si pisa una pared, pero no si solo la toca', () => {
  const { plan, id } = addFurniture(bedroom().plan, bed, pt(700, 950));
  expect(blockedFurniture(plan).size).toBe(0);
  expect(blockedFurniture(updateFurniture(plan, id, { x: 690 })).has(id)).toBe(true);
  expect(blockedFurniture(updateFurniture(plan, id, { rotation: 45 })).has(id)).toBe(true);
});

it('duplica con las mismas medidas', () => {
  const { plan, id } = addFurniture(bedroom().plan, bed, pt(1000, 1000));
  const copy = duplicateFurniture(plan, id)!;
  expect(copy.plan.furniture).toHaveLength(2);
  expect(copy.plan.furniture[1]).toMatchObject({ width: 1400, depth: 1900, name: 'Cama 2 plazas' });
  expect(copy.id).not.toBe(id);
});
