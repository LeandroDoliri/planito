import { parsePlan, serializePlan } from '../model/plan-file';
import type { Plan } from '../model/types';

export const STORAGE_KEY = 'planito:plano';
const DAMAGED_KEY = 'planito:plano-ilegible';

export function savePlan(plan: Plan): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, serializePlan(plan));
    return true;
  } catch {
    return false;
  }
}

/** Lee el plano guardado. Si no se entiende, lo aparta en vez de pisarlo. */
export function loadPlan(): { plan: Plan | null; damaged: boolean } {
  try {
    const content = localStorage.getItem(STORAGE_KEY);
    if (content === null) return { plan: null, damaged: false };
    const parsed = parsePlan(content);
    if (parsed.ok) return { plan: parsed.plan, damaged: false };
    localStorage.setItem(DAMAGED_KEY, content);
    return { plan: null, damaged: true };
  } catch {
    return { plan: null, damaged: false };
  }
}

export function downloadPlan(plan: Plan): string {
  const now = new Date();
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const name = `planito-${stamp}.json`;
  const url = URL.createObjectURL(new Blob([serializePlan(plan)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
