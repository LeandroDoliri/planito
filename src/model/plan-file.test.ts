import { describe, expect, it } from 'vitest';
import { PRESETS, addFurniture } from './furniture';
import { commit, redo, startHistory, undo } from './history';
import { addOpening } from './openings';
import { parsePlan, serializePlan } from './plan-file';
import { computeLayout, syncLabels } from './rooms';
import { bedroom, ok, pt } from './test-helpers';
import { emptyPlan, type Plan } from './types';

function fullPlan(): Plan {
  const { plan, ids } = bedroom();
  const withDoor = ok(addOpening(plan, { wallId: ids[0]!, kind: 'door', offset: 100, width: 800, hinge: 'a', swing: 'in' })).plan;
  return syncLabels(addFurniture(withDoor, PRESETS[1]!, pt(700, 950)).plan, computeLayout(plan));
}

/** Exporta, altera el JSON y vuelve a importar. */
function tampered(change: (file: any) => void) {
  const file = JSON.parse(serializePlan(fullPlan()));
  change(file);
  return parsePlan(JSON.stringify(file));
}

describe('archivo', () => {
  it('exportar e importar devuelve el mismo plano', () => {
    const plan = fullPlan();
    expect(parsePlan(serializePlan(plan))).toEqual({ ok: true, plan });
    expect(parsePlan(serializePlan(emptyPlan())).ok).toBe(true);
  });

  it.each(['', 'hola', '[]', 'null', '{}', '{"format":"otro","version":1,"plan":{}}'])('rechaza «%s»', (content) =>
    expect(parsePlan(content).ok).toBe(false),
  );

  it.each<[string, (file: any) => void]>([
    ['versión futura', (f) => (f.version = 2)],
    ['sin paredes', (f) => delete f.plan.walls],
    ['coordenada de texto', (f) => (f.plan.nodes[0].x = '0')],
    ['coordenada nula', (f) => (f.plan.nodes[0].x = null)],
    ['pared sin esquina', (f) => (f.plan.walls[0].a = 'no-existe')],
    ['pared de largo cero', (f) => (f.plan.walls[0].a = f.plan.walls[0].b)],
    ['grosor negativo', (f) => (f.plan.walls[0].thickness = -1)],
    ['lado desconocido', (f) => (f.plan.walls[0].side = 0)],
    ['id repetido', (f) => (f.plan.walls[1].id = f.plan.walls[0].id)],
    ['puerta fuera de la pared', (f) => (f.plan.openings[0].offset = 3000)],
    ['puerta sin pared', (f) => (f.plan.openings[0].wallId = 'x')],
    ['puertas superpuestas', (f) => f.plan.openings.push({ ...f.plan.openings[0], id: 'otra' })],
    ['mueble gigante', (f) => (f.plan.furniture[0].width = 1e9)],
    ['nombre vacío', (f) => (f.plan.labels[0].name = '')],
  ])('rechaza un plano dañado: %s', (_, change) => expect(tampered(change).ok).toBe(false));
});

it('deshacer y rehacer', () => {
  const [a, b, c] = [emptyPlan(), emptyPlan(), emptyPlan()];
  let h = commit(commit(startHistory(a), b), c);
  h = undo(h);
  expect(h.present).toBe(b);
  expect(redo(h).present).toBe(c);
  expect(commit(h, a).future).toEqual([]);
  expect(undo(undo(undo(h))).present).toBe(a);
});
