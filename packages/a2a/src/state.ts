export type TaskState = 'submitted' | 'working' | 'input-required' | 'completed' | 'canceled' | 'failed';

const TRANSITIONS: Record<TaskState, TaskState[]> = {
  submitted: ['working', 'input-required', 'canceled', 'failed'],
  working: ['input-required', 'completed', 'canceled', 'failed'],
  'input-required': ['working', 'canceled', 'failed'],
  completed: [],
  canceled: [],
  failed: [],
};

export function canTransition(from: TaskState, to: TaskState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: TaskState, to: TaskState): void {
  if (!canTransition(from, to)) throw new Error(`invalid A2A task transition: ${from} -> ${to}`);
}

export function isTerminal(state: TaskState): boolean {
  return state === 'completed' || state === 'canceled' || state === 'failed';
}
