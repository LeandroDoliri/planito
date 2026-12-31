import { describe, expect, it } from 'vitest';
import { computeLayout } from './rooms';
import { snapDirection, snapNext, snapStart } from './snapping';
import { bedroom, pt } from './test-helpers';
import { emptyPlan } from './types';

const nothing = { outlines: [], rooms: [] };

describe('dirección', () => {
  it('endereza a ángulos rectos', () => {
    expect(snapDirection(pt(0, 0), pt(1000, 90))).toEqual({ dir: pt(1, 0), snapped: true });
    expect(snapDirection(pt(0, 0), pt(-50, -1000)).dir).toEqual(pt(0, -1));
    expect(snapDirection(pt(0, 0), pt(1000, 500)).snapped).toBe(false);
  });
  it('mantiene la escuadra con un tramo en diagonal', () => {
    const { dir } = snapDirection(pt(0, 0), pt(-480, 1000), pt(2, 1));
    expect(dir.x * 2 + dir.y).toBeCloseTo(0);
  });
});

describe('próxima esquina', () => {
  it('largos de a 5 cm', () => expect(snapNext(pt(1234, 20), [pt(0, 0)], emptyPlan(), nothing, 50).point).toEqual(pt(1250, 0)));

  it('se alinea con el comienzo del trazo', () => {
    const snap = snapNext(pt(40, 4030), [pt(0, 0), pt(3500, 0), pt(3500, 4000)], emptyPlan(), nothing, 50);
    expect(snap).toMatchObject({ point: pt(0, 4000), kind: 'align', guide: pt(0, 0) });
  });

  it('se apoya en la cara de una pared existente', () => {
    const { plan } = bedroom();
    const snap = snapNext(pt(3470, 2020), [pt(0, 2000)], plan, computeLayout(plan), 60);
    expect(snap).toMatchObject({ point: pt(3500, 2000), kind: 'face' });
  });
});

describe('comienzo', () => {
  it('prefiere esquinas y si no, caras', () => {
    const { plan } = bedroom();
    const layout = computeLayout(plan);
    expect(snapStart(pt(3660, 20), plan, layout, 60)).toMatchObject({ point: pt(3650, 0), kind: 'corner' });
    expect(snapStart(pt(20, 1510), plan, layout, 60)).toMatchObject({ point: pt(0, 1500), kind: 'face' });
    expect(snapStart(pt(1510, 1510), plan, layout, 60)).toMatchObject({ point: pt(1500, 1500), kind: 'free' });
  });
});
