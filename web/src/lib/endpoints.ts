// API Endpoints - organized by resource.
//
// Every change answers with the fresh State, the same body as GET /state, so
// one call both makes the change and says what the app should now show.

import { apiClient } from './apiClient';
import type {
  CalendarUse,
  DayTypeId,
  FoundTask,
  HabitInput,
  Hours,
  Invite,
  Member,
  NoticeSetup,
  PersonInput,
  PlanPreview,
  ReadFacts,
  Review,
  SessionInfo,
  Settings,
  State,
  TaskInput,
} from '../types/api';

const post = (path: string, body?: object) =>
  apiClient.request<State>({ method: 'POST', path, body });

export const state = {
  get: () => apiClient.request<State>({ path: '/state' }),
};

export const review = {
  /** Today's work and how each recent week went. Read-only. */
  get: () => apiClient.request<Review>({ path: '/review' }),
};

export const plan = {
  /** Rebuild the plan now. */
  replan: () => post('/plan/replan'),
  /** What the plan would be with this task added, or changed. Saves nothing. */
  preview: (task: TaskInput, id?: string) =>
    apiClient.request<PlanPreview>({
      method: 'POST',
      path: '/plan/preview',
      body: { id, task },
    }),
};

/** Help with adding a task. Each is there only if State.helpers says so. */
export const helpers = {
  /** What was said in a recording. */
  voice: (recording: Blob) =>
    apiClient.request<{ text: string }>({
      method: 'POST',
      path: '/voice',
      body: recording,
    }),
  /** What a model makes of a line. */
  read: (text: string) =>
    apiClient.request<ReadFacts>({ method: 'POST', path: '/read', body: { text } }),
  /** The tasks a model finds in notes, a message or an email. Saves nothing. */
  readMany: (text: string) =>
    apiClient.request<FoundTask[]>({
      method: 'POST',
      path: '/read/many',
      body: { text },
    }),
};

export const tasks = {
  create: (task: TaskInput) => post('/tasks', task),
  /** Add several, or none if one is refused. */
  createMany: (list: TaskInput[]) => post('/tasks/many', { tasks: list }),
  update: (id: string, task: TaskInput) =>
    apiClient.request<State>({ method: 'PATCH', path: `/tasks/${id}`, body: task }),
  remove: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/tasks/${id}` }),
  /** Mark the whole task done. */
  finish: (id: string) => post(`/tasks/${id}/done`),
  reopen: (id: string) => post(`/tasks/${id}/reopen`),
  /** Keep trying one that keeps slipping, in pieces half as long if asked. */
  retry: (id: string, smaller = false) => post(`/tasks/${id}/retry`, { smaller }),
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
  /** Make a date a kind of day, or give it back its usual hours with null. */
  setDay: (date: string, type: DayTypeId | null) =>
    apiClient.request<State>({ method: 'PUT', path: `/hours/days/${date}`, body: { type } }),
};

/** A start on your clock, "YYYY-MM-DDTHH:MM", and a length. */
export interface TimeInput {
  at: string;
  minutes: number;
}

export const people = {
  create: (person: PersonInput) => post('/people', person),
  update: (id: string, person: PersonInput) =>
    apiClient.request<State>({ method: 'PATCH', path: `/people/${id}`, body: person }),
  remove: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/people/${id}` }),
  /** You saw or spoke to them just now. */
  seen: (id: string) => post(`/people/${id}/seen`),
  keep: (id: string, time: TimeInput) => post(`/people/${id}/times`, time),
  /** Keep time for everyone short of it: this week (0) or the next (1). */
  place: (week: 0 | 1) => post('/people/place', { week }),
  move: (timeId: string, time: TimeInput) =>
    apiClient.request<State>({ method: 'PUT', path: `/people/times/${timeId}`, body: time }),
  cancel: (timeId: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/people/times/${timeId}` }),
  /** Open times for someone. With a kept time, places it could move to. */
  slots: (id: string, move?: string) =>
    apiClient.request<{ start: number; end: number }[]>({
      path: `/people/${id}/slots${move ? `?move=${move}` : ''}`,
    }),
};

export const settings = {
  save: (value: Partial<Settings>) =>
    apiClient.request<State>({ method: 'PUT', path: '/settings', body: value }),
};

const noticeSetup = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: object) =>
  apiClient.request<NoticeSetup>({ method, path: `/notices${path}`, body });

/** Notifications on this browser and others. None of these answer with the State. */
export const notices = {
  setup: () => noticeSetup('GET', ''),
  addDevice: (subscription: PushSubscriptionJSON) =>
    noticeSetup('POST', '/devices', subscription),
  removeDevice: (endpoint: string) => noticeSetup('DELETE', '/devices', { endpoint }),
  /** Send one now, to see that it arrives. */
  test: () => noticeSetup('POST', '/test'),
};

export const google = {
  disconnect: () => post('/google/disconnect'),
};

/** The calendars that are read. A Google account is added at /oauth/start?link=1. */
export const calendars = {
  addIcloud: (email: string, password: string) =>
    post('/calendars/icloud', { email, password }),
  setUse: (id: string, use: CalendarUse) =>
    apiClient.request<State>({ method: 'PUT', path: `/calendars/${id}`, body: { use } }),
  removeAccount: (id: string) =>
    apiClient.request<State>({ method: 'DELETE', path: `/calendars/accounts/${id}` }),
};

export const backups = {
  /** Owner only. */
  create: () => post('/backups'),
};

// The ones below are about the account, not the plan, so they do not answer
// with the State.

export const account = {
  /** The browsers you are signed in on. */
  sessions: () => apiClient.request<SessionInfo[]>({ path: '/auth/sessions' }),
  /** Sign out of this browser. Answered by the web app, which drops the cookie. */
  signOut: () => apiClient.request<unknown>({ method: 'POST', path: '/signout' }),
  /** End every session of yours, this one included. */
  signOutEverywhere: () =>
    apiClient.request<unknown>({ method: 'POST', path: '/auth/signout-all' }),
  /** Delete your account and everything in it. Not for the owner. */
  remove: () => apiClient.request<unknown>({ method: 'DELETE', path: '/users/me' }),
};

/** Owner only. Each answers the invite list as it now stands. */
export const invites = {
  list: () => apiClient.request<Invite[]>({ path: '/invites' }),
  add: (email: string) =>
    apiClient.request<Invite[]>({ method: 'POST', path: '/invites', body: { email } }),
  remove: (id: string) =>
    apiClient.request<Invite[]>({ method: 'DELETE', path: `/invites/${id}` }),
};

/** Owner only. */
export const members = {
  list: () => apiClient.request<Member[]>({ path: '/users' }),
  /** Remove a member and all their data. Answers who is left. */
  remove: (id: string) =>
    apiClient.request<Member[]>({ method: 'DELETE', path: `/users/${id}` }),
};

export const api = {
  state,
  plan,
  review,
  helpers,
  tasks,
  blocks,
  habits,
  hours,
  people,
  settings,
  notices,
  google,
  calendars,
  backups,
  account,
  invites,
  members,
};
