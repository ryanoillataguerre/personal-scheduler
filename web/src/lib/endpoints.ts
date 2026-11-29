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
};

export const blocks = {
  /** "Done", "I did it" or "Done already". */
  done: (id: string) => post(`/blocks/${id}/done`),
  /** "Not now" or "Didn't do it". */
  skip: (id: string) => post(`/blocks/${id}/skip`),
};

export const habits = {
  create: (habit: HabitInput) => post('/habits', habit),
  update: (id: string, habit: HabitInput) =>
    apiClient.request<State>({ method: 'PATCH', path: `/habits/${id}`, body: habit }),
  remove: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/habits/${id}` }),
  pause: (id: string) => post(`/habits/${id}/pause`),
  resume: (id: string) => post(`/habits/${id}/resume`),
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
