import { emptyPlan, type Plan, type Point } from './types';
import { addWall, orientChain } from './walls';

export const pt = (x: number, y: number): Point => ({ x, y });

/** Dibuja un trazo como lo hace el editor: tramo a tramo y orientando el grosor hacia afuera. */
export function draw(plan: Plan, points: Point[], thickness = 150): { plan: Plan; ids: string[] } {
  const ids: string[] = [];
  for (let i = 1; i < points.length; i++) {
    const added = addWall(plan, points[i - 1]!, points[i]!, thickness, 1);
    if (!added.ok) throw new Error(added.error);
    ids.push(added.id!);
    plan = orientChain(added.plan, ids, points.slice(0, i + 1));
  }
  return { plan, ids };
}

/** Habitación de 3,5 × 4 m libres con la esquina interior en el origen. */
export const bedroom = () => draw(emptyPlan(), [pt(0, 0), pt(3500, 0), pt(3500, 4000), pt(0, 4000), pt(0, 0)]);

export function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error((result as unknown as { error: string }).error);
  return result as Extract<T, { ok: true }>;
}
