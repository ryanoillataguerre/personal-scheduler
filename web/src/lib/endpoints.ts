// API Endpoints - organized by resource.
//
// Every change answers with the fresh State, the same body as GET /state, so
// one call both makes the change and says what the app should now show.

import { apiClient } from './apiClient';
import type {
  HabitInput,
  Hours,
  Settings,
  State,
  TaskInput,
} from '../types/api';

const post = (path: string, body?: object) =>
  apiClient.request<State>({ method: 'POST', path, body });

export const state = {
  get: () => apiClient.request<State>({ path: '/state' }),
};

export const plan = {
  /** Rebuild the plan now. */
  replan: () => post('/plan/replan'),
};

export const tasks = {
  create: (task: TaskInput) => post('/tasks', task),
  update: (id: string, task: TaskInput) =>
    apiClient.request<State>({ method: 'PATCH', path: `/tasks/${id}`, body: task }),
  remove: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/tasks/${id}` }),
  /** Mark the whole task done. */
  finish: (id: string) => post(`/tasks/${id}/done`),
  reopen: (id: string) => post(`/tasks/${id}/reopen`),
  /** Record minutes of work just done on it, whatever the plan had. */
  log: (id: string, minutes: number) => post(`/tasks/${id}/log`, { minutes }),
};

/** What can be said along with Done. */
export interface DoneInput {
  /** Only this much of the block was done. */
  minutes?: number;
  /** The task needs this much more after the block. */
  moreMin?: number;
}

export const blocks = {
  /** "Done", "I did it" or "Done already". */
  done: (id: string, how?: DoneInput) => post(`/blocks/${id}/done`, how),
  /** "Not now" or "Didn't do it". With `until`, held until that day. */
  skip: (id: string, until?: string) =>
    post(`/blocks/${id}/skip`, until ? { until } : undefined),
  /** Take back a done block, and the minutes it gave its task. */
  undo: (id: string) => post(`/blocks/${id}/undo`),
};

export const habits = {
  create: (habit: HabitInput) => post('/habits', habit),
  update: (id: string, habit: HabitInput) =>
    apiClient.request<State>({ method: 'PATCH', path: `/habits/${id}`, body: habit }),
  remove: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/habits/${id}` }),
  pause: (id: string) => post(`/habits/${id}/pause`),
  resume: (id: string) => post(`/habits/${id}/resume`),
  /** Record minutes of work just done on it, whatever the plan had. */
  log: (id: string, minutes: number) => post(`/habits/${id}/log`, { minutes }),
};

export const hours = {
  save: (value: Hours) =>
    apiClient.request<State>({ method: 'PUT', path: '/hours', body: value }),
};

export const settings = {
  save: (value: Partial<Settings>) =>
    apiClient.request<State>({ method: 'PUT', path: '/settings', body: value }),
};

export const google = {
  disconnect: () => post('/google/disconnect'),
};

export const backups = {
  /** Owner only. */
  create: () => post('/backups'),
};

export const api = {
  state,
  plan,
  tasks,
  blocks,
  habits,
  hours,
  settings,
  google,
  backups,
};
