import type { Plan } from './types';

export interface History {
  past: Plan[];
  present: Plan;
  future: Plan[];
}

const MAX_STEPS = 200;

export const startHistory = (plan: Plan): History => ({ past: [], present: plan, future: [] });

export const commit = (h: History, plan: Plan): History =>
  plan === h.present ? h : { past: [...h.past, h.present].slice(-MAX_STEPS), present: plan, future: [] };

export function undo(h: History): History {
  const previous = h.past.at(-1);
  return previous ? { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] } : h;
}

export function redo(h: History): History {
  const [next, ...future] = h.future;
  return next ? { past: [...h.past, h.present], present: next, future } : h;
}
