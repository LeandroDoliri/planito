import { TOUCH, distance } from './geometry';
import { openingError } from './openings';
import { type Furniture, type Opening, type Plan, type PlanNode, type RoomLabel, type Wall, LIMITS } from './types';

const FORMAT = 'planito';
const VERSION = 1;

export const serializePlan = (plan: Plan): string => JSON.stringify({ format: FORMAT, version: VERSION, unit: 'mm', plan }, null, 2);

class InvalidFile extends Error {}

type Fields = Record<string, unknown>;

const fail = (message: string): never => {
  throw new InvalidFile(message);
};

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

const number = (o: Fields, key: string, min: number, max: number): number => {
  const value = o[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return fail(`«${key}» tiene un valor inválido`);
  return value;
};

const text = (o: Fields, key: string, max: number = LIMITS.maxName): string => {
  const value = o[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > max) return fail(`«${key}» tiene un texto inválido`);
  return value;
};

const oneOf = <T extends string | number>(o: Fields, key: string, options: readonly T[]): T =>
  options.find((option) => option === o[key]) ?? fail(`«${key}» tiene un valor desconocido`);

function list<T extends { id: string }>(plan: Fields, key: string, label: string, read: (o: Fields) => T): T[] {
  const value = plan[key];
  if (!Array.isArray(value)) return fail(`falta la lista de ${label}`);
  if (value.length > LIMITS.maxItems) return fail(`hay demasiados elementos en ${label}`);
  const ids = new Set<string>();
  return value.map((entry: unknown, i) => {
    if (!isRecord(entry)) return fail(`${label}, elemento ${i + 1}: no tiene el formato esperado`);
    try {
      const item = read(entry);
      if (ids.has(item.id)) return fail('identificador repetido');
      ids.add(item.id);
      return item;
    } catch (error) {
      if (error instanceof InvalidFile) return fail(`${label}, elemento ${i + 1}: ${error.message}`);
      throw error;
    }
  });
}

const position = (o: Fields) => ({
  x: number(o, 'x', -LIMITS.maxCoordinate, LIMITS.maxCoordinate),
  y: number(o, 'y', -LIMITS.maxCoordinate, LIMITS.maxCoordinate),
});

function readPlan(raw: Fields): Plan {
  const nodes = list<PlanNode>(raw, 'nodes', 'esquinas', (o) => ({ id: text(o, 'id'), ...position(o) }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const walls = list<Wall>(raw, 'walls', 'paredes', (o) => {
    const wall: Wall = {
      id: text(o, 'id'),
      a: text(o, 'a'),
      b: text(o, 'b'),
      thickness: number(o, 'thickness', LIMITS.minThickness, LIMITS.maxThickness),
      side: oneOf(o, 'side', [1, -1] as const),
    };
    const a = byId.get(wall.a) ?? fail('le falta una esquina');
    const b = byId.get(wall.b) ?? fail('le falta una esquina');
    const size = distance(a, b);
    if (size < LIMITS.minWall - TOUCH || size > LIMITS.maxWall + TOUCH) fail('el largo no es válido');
    return wall;
  });
  const openings = list<Opening>(raw, 'openings', 'puertas y ventanas', (o) => ({
    id: text(o, 'id'),
    wallId: text(o, 'wallId'),
    kind: oneOf(o, 'kind', ['door', 'window'] as const),
    offset: number(o, 'offset', 0, LIMITS.maxWall),
    width: number(o, 'width', LIMITS.minOpening, LIMITS.maxOpening),
    hinge: oneOf(o, 'hinge', ['a', 'b'] as const),
    swing: oneOf(o, 'swing', ['in', 'out'] as const),
  }));
  const furniture = list<Furniture>(raw, 'furniture', 'muebles', (o) => ({
    id: text(o, 'id'),
    kind: text(o, 'kind'),
    name: text(o, 'name'),
    ...position(o),
    width: number(o, 'width', LIMITS.minFurniture, LIMITS.maxFurniture),
    depth: number(o, 'depth', LIMITS.minFurniture, LIMITS.maxFurniture),
    rotation: number(o, 'rotation', 0, 360),
  }));
  const labels = list<RoomLabel>(raw, 'labels', 'ambientes', (o) => ({ id: text(o, 'id'), name: text(o, 'name'), ...position(o) }));
  const used = new Set(walls.flatMap((w) => [w.a, w.b]));
  const plan: Plan = { nodes: nodes.filter((n) => used.has(n.id)), walls, openings, furniture, labels };
  openings.forEach((opening, i) => {
    const error = openingError(plan, opening);
    if (error) fail(`puertas y ventanas, elemento ${i + 1}: ${error.toLowerCase()}`);
  });
  return plan;
}

/** Lee un plano exportado. Nunca confía en el contenido: revisa tipos, rangos y referencias. */
export function parsePlan(content: string): { ok: true; plan: Plan } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return { ok: false, error: 'El archivo no es un plano de Planito' };
  }
  if (!isRecord(raw) || raw.format !== FORMAT || !isRecord(raw.plan)) return { ok: false, error: 'El archivo no es un plano de Planito' };
  if (raw.version !== VERSION) return { ok: false, error: 'El plano es de otra versión de Planito y no se puede abrir' };
  try {
    return { ok: true, plan: readPlan(raw.plan) };
  } catch (error) {
    if (error instanceof InvalidFile) return { ok: false, error: `El plano está dañado: ${error.message}` };
    throw error;
  }
}
