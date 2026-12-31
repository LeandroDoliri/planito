// Todas las medidas del modelo están en milímetros. El eje Y crece hacia abajo, como en SVG.

export interface Point {
  x: number;
  y: number;
}

export interface PlanNode extends Point {
  id: string;
}

/**
 * Una pared se define por su CARA MEDIDA: la línea que va de `a` a `b`.
 * El largo se mide sobre esa cara y el grosor crece hacia un solo lado, así
 * que una habitación dibujada de 350 × 400 tiene 350 × 400 libres adentro.
 */
export interface Wall {
  id: string;
  a: string;
  b: string;
  thickness: number;
  /** Lado hacia el que crece el grosor: 1 = izquierda al ir de `a` a `b`, -1 = derecha. */
  side: Side;
}

export type Side = 1 | -1;

export interface Opening {
  id: string;
  wallId: string;
  kind: 'door' | 'window';
  /** Distancia desde el extremo `a` de la pared hasta el borde más cercano de la abertura. */
  offset: number;
  width: number;
  /** Extremo de la pared del lado de la bisagra (solo se usa en puertas). */
  hinge: 'a' | 'b';
  /** La hoja abre hacia la cara medida ('in') o hacia el lado del grosor ('out'). */
  swing: 'in' | 'out';
}

export interface Furniture extends Point {
  /** `x` e `y` son el centro de la caja. */
  id: string;
  kind: string;
  name: string;
  width: number;
  depth: number;
  /** Grados, en sentido horario. */
  rotation: number;
}

/** Nombre de un ambiente, anclado a un punto interior. El contorno se calcula, no se guarda. */
export interface RoomLabel extends Point {
  id: string;
  name: string;
}

export interface Plan {
  nodes: PlanNode[];
  walls: Wall[];
  openings: Opening[];
  furniture: Furniture[];
  labels: RoomLabel[];
}

export type Result = { ok: true; plan: Plan } | { ok: false; error: string };

export const LIMITS = {
  minWall: 50,
  maxWall: 100_000,
  minThickness: 20,
  maxThickness: 1_000,
  minOpening: 200,
  maxOpening: 10_000,
  minFurniture: 50,
  maxFurniture: 20_000,
  /** Coordenada máxima en valor absoluto. */
  maxCoordinate: 1_000_000,
  maxName: 60,
  maxItems: 5_000,
} as const;

export const emptyPlan = (): Plan => ({ nodes: [], walls: [], openings: [], furniture: [], labels: [] });

export const newId = (): string => crypto.randomUUID().slice(0, 13);
