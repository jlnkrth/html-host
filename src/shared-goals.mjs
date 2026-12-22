import { randomUUID } from 'node:crypto';

import { appError } from './validation.mjs';

/**
 * Goals that readers add in a report's goals card (the goal-list component with
 * add and shared on). They are kept on the host, so everyone who can open the
 * report sees them. A client's reports share one list; a report without a client
 * has its own.
 */
export const MAX_SHARED_GOALS = 30;
/** Tasks that readers add in a report's task table (task-table with add and shared on) are kept the same way. */
export const MAX_SHARED_TASKS = 100;
const TASK_TITLE_MAX = 120;
const TASK_NOTE_MAX = 300;
const TITLE_MAX = 80;
const NOTE_MAX = 80;
const GOAL_ID_MAX = 80;

/** One line of plain text: control characters become spaces, then it is trimmed and cut. */
function line(value, max) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

/** Where a report's shared goals live: with its client when it has one, else with the report. */
export function sharedGoalsScope(metadata) {
  return metadata.clientSlug ? `client-${metadata.clientSlug}` : `report-${metadata.slug}`;
}

/**
 * Priorities that readers add in a report's Monthly priorities card (monthly-priorities with add
 * and shared on) are kept like added goals, with the same changes (applyGoalChange). They live
 * with the report itself, not its client: each month's report has its own priorities.
 */
export function sharedPrioritiesScope(metadata) {
  return `report-${metadata.slug}`;
}

/**
 * The list after one change (pure). change: { op: 'add', title, note } |
 * { op: 'reach', id, reached } | { op: 'remove', id }. Throws an appError for
 * anything else, so a bad request never reaches the disk.
 */
export function applyGoalChange(goals, change, { now = new Date(), newId = randomUUID } = {}) {
  const list = Array.isArray(goals) ? goals : [];
  const op = change && typeof change === 'object' ? change.op : null;
  if (op === 'add') {
    const title = line(change.title, TITLE_MAX);
    if (!title) throw appError('INVALID_GOAL', 'A goal needs a title.', 400);
    if (list.length >= MAX_SHARED_GOALS) {
      throw appError('TOO_MANY_GOALS', `A report can hold ${MAX_SHARED_GOALS} added goals.`, 409);
    }
    return [...list, {
      id: `g-${newId()}`,
      title,
      note: line(change.note, NOTE_MAX),
      reached: false,
      addedAt: now.toISOString(),
    }];
  }
  if (op === 'reach' || op === 'remove') {
    const id = String(change.id ?? '');
    if (!list.some((goal) => goal.id === id)) throw appError('GOAL_NOT_FOUND', 'That goal is not there any more.', 404);
    return op === 'remove'
      ? list.filter((goal) => goal.id !== id)
      : list.map((goal) => (goal.id === id ? { ...goal, reached: change.reached === true } : goal));
  }
  throw appError('INVALID_GOAL_CHANGE', 'Unknown change.', 400);
}

/**
 * The task list after one change (pure). change: { op: 'add', title, note, goal } |
 * { op: 'done', id, done } | { op: 'remove', id }. goal is the id of the goal a
 * task was added under (in that goal's side panel); a task added under the table
 * has none. The host keeps it as text and does not check it: goals come from the
 * report page and from the shared goals. Throws an appError for anything else,
 * so a bad request never reaches the disk.
 */
export function applyTaskChange(tasks, change, { now = new Date(), newId = randomUUID } = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const op = change && typeof change === 'object' ? change.op : null;
  if (op === 'add') {
    const title = line(change.title, TASK_TITLE_MAX);
    if (!title) throw appError('INVALID_TASK', 'A task needs a title.', 400);
    if (list.length >= MAX_SHARED_TASKS) {
      throw appError('TOO_MANY_TASKS', `A report can hold ${MAX_SHARED_TASKS} added tasks.`, 409);
    }
    const goal = line(change.goal, GOAL_ID_MAX);
    return [...list, {
      id: `t-${newId()}`,
      title,
      note: line(change.note, TASK_NOTE_MAX),
      done: false,
      ...(goal ? { goal } : {}),
      addedAt: now.toISOString(),
    }];
  }
  if (op === 'done' || op === 'remove') {
    const id = String(change.id ?? '');
    if (!list.some((task) => task.id === id)) throw appError('TASK_NOT_FOUND', 'That task is not there any more.', 404);
    return op === 'remove'
      ? list.filter((task) => task.id !== id)
      : list.map((task) => (task.id === id ? { ...task, done: change.done === true } : task));
  }
  throw appError('INVALID_TASK_CHANGE', 'Unknown change.', 400);
}

/**
 * The written note on a report's Overview (the callout component with shared on): a headline and its
 * points, kept on the host so everyone who can open the report sees the note the team wrote. One per
 * report, not per client: each week has its own note.
 */
export const MAX_NOTE_POINTS = 12;
const NOTE_TITLE_MAX = 120;
const NOTE_POINT_MAX = 400;

/** Where a report's note lives: always with the report itself. */
export function sharedNoteScope(metadata) {
  return `report-${metadata.slug}`;
}

/**
 * The note after one change (pure). change: { op: 'save', title, items } | { op: 'clear' }, which
 * goes back to the note the report was built with (null). Throws an appError for anything else.
 */
export function applyNoteChange(_note, change, { now = new Date() } = {}) {
  const op = change && typeof change === 'object' ? change.op : null;
  if (op === 'clear') return null;
  if (op === 'save') {
    const title = line(change.title, NOTE_TITLE_MAX);
    const items = (Array.isArray(change.items) ? change.items : [])
      .map((item) => line(item, NOTE_POINT_MAX))
      .filter(Boolean);
    if (!title && !items.length) throw appError('INVALID_NOTE', 'A note needs a headline or a point.', 400);
    if (items.length > MAX_NOTE_POINTS) {
      throw appError('TOO_MANY_POINTS', `A note can hold ${MAX_NOTE_POINTS} points.`, 400);
    }
    return { title, items, updatedAt: now.toISOString() };
  }
  throw appError('INVALID_NOTE_CHANGE', 'Unknown change.', 400);
}
