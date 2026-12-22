import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildApp } from '../src/app.mjs';
import { hashPassword } from '../src/auth.mjs';
import {
  applyGoalChange,
  applyNoteChange,
  applyTaskChange,
  MAX_NOTE_POINTS,
  MAX_SHARED_GOALS,
  MAX_SHARED_TASKS,
  sharedGoalsScope,
  sharedNoteScope,
  sharedPrioritiesScope,
} from '../src/shared-goals.mjs';

const ORIGIN = 'https://reports.example.com';
const UPLOAD_PASSWORD = 'team upload password';

async function createFixture(t) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-goals-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword('team admin password'),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return app;
}

const cookieFrom = (response) => response.headers['set-cookie'].split(';', 1)[0];

async function loginUploader(app) {
  const login = await app.inject({
    method: 'POST', url: '/upload/login', headers: { origin: ORIGIN }, payload: { password: UPLOAD_PASSWORD },
  });
  const cookie = cookieFrom(login);
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  return { cookie, csrf: page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1] };
}

async function upload(app, session, { slug, password }) {
  const boundary = '----host-report-test-boundary';
  const field = (name, value) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const payload = Buffer.from(
    field('slug', slug) + (password ? field('password', password) : '')
    + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.html"\r\nContent-Type: text/html\r\n\r\n`
    + '<!doctype html><h1>Report</h1>' + `\r\n--${boundary}--\r\n`,
  );
  const response = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN, cookie: session.cookie, 'x-csrf-token': session.csrf,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
  assert.equal(response.statusCode, 201);
}

async function unlock(app, slug, password) {
  const response = await app.inject({
    method: 'POST', url: `/reports/${slug}/unlock`, headers: { origin: ORIGIN }, payload: { password },
  });
  assert.equal(response.statusCode, 200);
  return cookieFrom(response);
}

test('a change to the shared goals is one of three, and nothing else reaches the list', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const added = applyGoalChange([], { op: 'add', title: '  Top 3 for\ndata transformation tools ', note: 'Google US' }, { now, newId: () => 'one' });
  assert.deepEqual(added, [{
    id: 'g-one', title: 'Top 3 for data transformation tools', note: 'Google US', reached: false, addedAt: '2026-12-10T12:00:00.000Z',
  }]);
  // Text is cut to its length, and fields nobody asked for are not kept.
  const long = applyGoalChange([], { op: 'add', title: 'x'.repeat(200), note: 'y'.repeat(200), html: '<script>', reached: true }, { now, newId: () => 'two' });
  assert.equal(long[0].title.length, 80);
  assert.equal(long[0].note.length, 80);
  assert.deepEqual(Object.keys(long[0]), ['id', 'title', 'note', 'reached', 'addedAt']);
  assert.equal(long[0].reached, false);
  // Reached is a plain yes or no; a goal can be removed again.
  assert.equal(applyGoalChange(added, { op: 'reach', id: 'g-one', reached: true })[0].reached, true);
  assert.equal(applyGoalChange(added, { op: 'reach', id: 'g-one', reached: 'yes' })[0].reached, false);
  assert.deepEqual(applyGoalChange(added, { op: 'remove', id: 'g-one' }), []);
  // What it refuses.
  assert.throws(() => applyGoalChange([], { op: 'add', title: '   ' }), { code: 'INVALID_GOAL' });
  assert.throws(() => applyGoalChange(added, { op: 'reach', id: 'g-nope', reached: true }), { code: 'GOAL_NOT_FOUND' });
  assert.throws(() => applyGoalChange(added, { op: 'remove', id: 'g-nope' }), { code: 'GOAL_NOT_FOUND' });
  assert.throws(() => applyGoalChange(added, { op: 'replace', goals: [] }), { code: 'INVALID_GOAL_CHANGE' });
  assert.throws(() => applyGoalChange(added, null), { code: 'INVALID_GOAL_CHANGE' });
  const full = Array.from({ length: MAX_SHARED_GOALS }, (_, i) => ({ id: `g-${i}`, title: 't', note: '', reached: false }));
  assert.throws(() => applyGoalChange(full, { op: 'add', title: 'one more' }), { code: 'TOO_MANY_GOALS' });
  // A client's reports share one list; a report without a client has its own.
  assert.equal(sharedGoalsScope({ slug: 'weekly-dec-5', clientSlug: 'fernhill' }), 'client-fernhill');
  assert.equal(sharedGoalsScope({ slug: 'weekly-dec-5' }), 'report-weekly-dec-5');
});

test('shared goals follow the report\'s password: read and write for those who unlocked it', async (t) => {
  const app = await createFixture(t);
  const session = await loginUploader(app);
  await upload(app, session, { slug: 'weekly', password: 'viewer password' });
  const url = '/reports/weekly/_shared/goals';

  // Locked out: no read, no write.
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  const lockedWrite = await app.inject({ method: 'POST', url, headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Sneak in' } });
  assert.equal(lockedWrite.statusCode, 401);

  const cookie = await unlock(app, 'weekly', 'viewer password');
  const empty = await app.inject({ method: 'GET', url, headers: { cookie } });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.json(), { goals: [], writable: true });
  assert.equal(empty.headers['cache-control'], 'private, no-store');

  // A write must come from the host's own pages.
  const foreign = await app.inject({
    method: 'POST', url, headers: { cookie, origin: 'https://example.com' }, payload: { op: 'add', title: 'From elsewhere' },
  });
  assert.equal(foreign.statusCode, 403);

  const added = await app.inject({
    method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: 'Top 3 for data transformation tools', note: 'Google US' },
  });
  assert.equal(added.statusCode, 200);
  const [goal] = added.json().goals;
  assert.equal(goal.title, 'Top 3 for data transformation tools');
  assert.equal(goal.reached, false);

  // Another reader with the password sees it, can mark it reached, and can remove it.
  const other = await unlock(app, 'weekly', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: other } })).json().goals, [goal]);
  const reached = await app.inject({
    method: 'POST', url, headers: { cookie: other, origin: ORIGIN }, payload: { op: 'reach', id: goal.id, reached: true },
  });
  assert.equal(reached.json().goals[0].reached, true);
  const bad = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: ' ' } });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().error, 'INVALID_GOAL');
  const removed = await app.inject({
    method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'remove', id: goal.id },
  });
  assert.deepEqual(removed.json(), { goals: [] });
});

test('shared goals outlive a replaced report, and a report without a password takes no writes', async (t) => {
  const app = await createFixture(t);
  const session = await loginUploader(app);
  await upload(app, session, { slug: 'weekly', password: 'viewer password' });
  const url = '/reports/weekly/_shared/goals';
  const cookie = await unlock(app, 'weekly', 'viewer password');
  await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: 'Keep me' } });

  // Next week's build replaces the report; the goals are not part of the package.
  const boundary = '----host-report-test-boundary';
  const replace = await app.inject({
    method: 'POST',
    url: '/upload/reports/weekly/replace',
    headers: {
      origin: ORIGIN, cookie: session.cookie, 'x-csrf-token': session.csrf,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.html"\r\nContent-Type: text/html\r\n\r\n`
      + '<!doctype html><h1>Next week</h1>' + `\r\n--${boundary}--\r\n`,
    ),
  });
  assert.ok(replace.statusCode < 300, replace.body);
  const again = await unlock(app, 'weekly', 'viewer password');
  const kept = await app.inject({ method: 'GET', url, headers: { cookie: again } });
  assert.deepEqual(kept.json().goals.map((goal) => goal.title), ['Keep me']);

  // Anyone can open a report without a password, so nobody may write through it. Reading is as open as the report.
  await upload(app, session, { slug: 'open-report' });
  const open = '/reports/open-report/_shared/goals';
  // The read says so (writable: false), so a page keeps a reader's additions in the browser instead of failing.
  assert.deepEqual((await app.inject({ method: 'GET', url: open })).json(), { goals: [], writable: false });
  const refused = await app.inject({ method: 'POST', url: open, headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Anyone' } });
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error, 'SHARED_NEEDS_PASSWORD');
  assert.equal((await app.inject({ method: 'GET', url: '/reports/no-such-report/_shared/goals' })).statusCode, 404);
});

test('a change to the shared tasks is one of three, and nothing else reaches the list', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const added = applyTaskChange([], { op: 'add', title: '  Send the Q1\ntopic list ', note: 'By Friday' }, { now, newId: () => 'one' });
  assert.deepEqual(added, [{ id: 't-one', title: 'Send the Q1 topic list', note: 'By Friday', done: false, addedAt: '2026-12-10T12:00:00.000Z' }]);
  const long = applyTaskChange([], { op: 'add', title: 'x'.repeat(400), note: 'y'.repeat(900), html: '<script>', done: true }, { now, newId: () => 'two' });
  assert.deepEqual([long[0].title.length, long[0].note.length, long[0].done], [120, 300, false]);
  assert.deepEqual(Object.keys(long[0]), ['id', 'title', 'note', 'done', 'addedAt']);
  assert.equal(applyTaskChange(added, { op: 'done', id: 't-one', done: true })[0].done, true);
  assert.equal(applyTaskChange(added, { op: 'done', id: 't-one', done: 'yes' })[0].done, false);
  assert.deepEqual(applyTaskChange(added, { op: 'remove', id: 't-one' }), []);
  assert.throws(() => applyTaskChange([], { op: 'add', title: '   ' }), { code: 'INVALID_TASK' });
  assert.throws(() => applyTaskChange(added, { op: 'done', id: 't-nope', done: true }), { code: 'TASK_NOT_FOUND' });
  assert.throws(() => applyTaskChange(added, { op: 'reach', id: 't-one', reached: true }), { code: 'INVALID_TASK_CHANGE' });
  const full = Array.from({ length: MAX_SHARED_TASKS }, (_, i) => ({ id: `t-${i}`, title: 't', note: '', done: false }));
  assert.throws(() => applyTaskChange(full, { op: 'add', title: 'one more' }), { code: 'TOO_MANY_TASKS' });
});

test('a shared task added under a goal keeps that goal\'s id', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const [task] = applyTaskChange([], { op: 'add', title: 'Send the Q1 topic list', goal: ' benchmarks-1\n' }, { now, newId: () => 'one' });
  assert.deepEqual(task, { id: 't-one', title: 'Send the Q1 topic list', note: '', done: false, goal: 'benchmarks-1', addedAt: '2026-12-11T12:00:00.000Z' });
  // It is one line of text, cut like the rest; an empty one is left out, as for a task added under the table.
  assert.equal(applyTaskChange([], { op: 'add', title: 't', goal: 'g'.repeat(200) })[0].goal.length, 80);
  assert.equal(applyTaskChange([], { op: 'add', title: 't', goal: 7 })[0].goal, '7');
  for (const goal of ['', '  ', null, undefined]) assert.ok(!('goal' in applyTaskChange([], { op: 'add', title: 't', goal })[0]));
  // A tick keeps it; no other change can set it.
  const ticked = applyTaskChange([task], { op: 'done', id: 't-one', done: true, goal: 'elsewhere' });
  assert.deepEqual([ticked[0].done, ticked[0].goal], [true, 'benchmarks-1']);
});

test('shared tasks follow the report\'s password and are kept apart from the goals', async (t) => {
  const app = await createFixture(t);
  const session = await loginUploader(app);
  await upload(app, session, { slug: 'weekly', password: 'viewer password' });
  const url = '/reports/weekly/_shared/tasks';
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url, headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Sneak in' } })).statusCode, 401);

  const cookie = await unlock(app, 'weekly', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie } })).json(), { tasks: [], writable: true });
  const foreign = await app.inject({ method: 'POST', url, headers: { cookie, origin: 'https://example.com' }, payload: { op: 'add', title: 'From elsewhere' } });
  assert.equal(foreign.statusCode, 403);
  const added = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: 'Send the Q1 topic list', note: 'By Friday' } });
  assert.equal(added.statusCode, 200);
  const [task] = added.json().tasks;
  assert.deepEqual([task.title, task.note, task.done], ['Send the Q1 topic list', 'By Friday', false]);

  // A task added in a goal's side panel comes back with that goal's id, for every reader.
  const tied = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: 'Retitle the TTS hub', goal: 'benchmarks-1' } });
  assert.deepEqual(tied.json().tasks.map((x) => x.goal), [undefined, 'benchmarks-1']);
  const tiedId = tied.json().tasks[1].id;
  assert.equal((await app.inject({ method: 'GET', url, headers: { cookie } })).json().tasks[1].goal, 'benchmarks-1');
  assert.deepEqual((await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'remove', id: tiedId } })).json().tasks, [task]);

  // Another reader sees it, ticks it and removes it; the goals list is untouched by any of this.
  const other = await unlock(app, 'weekly', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: other } })).json().tasks, [task]);
  const ticked = await app.inject({ method: 'POST', url, headers: { cookie: other, origin: ORIGIN }, payload: { op: 'done', id: task.id, done: true } });
  assert.equal(ticked.json().tasks[0].done, true);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/weekly/_shared/goals', headers: { cookie } })).json(), { goals: [], writable: true });
  const bad = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: ' ' } });
  assert.deepEqual([bad.statusCode, bad.json().error], [400, 'INVALID_TASK']);
  assert.deepEqual((await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'remove', id: task.id } })).json(), { tasks: [] });

  // A report without a password takes no writes.
  await upload(app, session, { slug: 'open-report' });
  const refused = await app.inject({ method: 'POST', url: '/reports/open-report/_shared/tasks', headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Anyone' } });
  assert.deepEqual([refused.statusCode, refused.json().error], [403, 'SHARED_NEEDS_PASSWORD']);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/open-report/_shared/tasks' })).json(), { tasks: [], writable: false });
});

test('a change to the shared note is a save or a clear, and nothing else reaches the disk', () => {
  const now = new Date('2026-12-14T09:00:00Z');
  const saved = applyNoteChange(null, {
    op: 'save', title: '  Week 2 on\nacme.example ', items: ['Clicks up 65%.', '   ', 'Five articles\nlive.'], html: '<script>',
  }, { now });
  assert.deepEqual(saved, { title: 'Week 2 on acme.example', items: ['Clicks up 65%.', 'Five articles live.'], updatedAt: '2026-12-14T09:00:00.000Z' });
  // Text is cut to its length; a note with only points, or only a headline, is a note.
  const long = applyNoteChange(saved, { op: 'save', title: 'x'.repeat(300), items: ['y'.repeat(900)] }, { now });
  assert.deepEqual([long.title.length, long.items[0].length], [120, 400]);
  assert.deepEqual(applyNoteChange(null, { op: 'save', items: ['Only a point'] }, { now }).title, '');
  assert.deepEqual(applyNoteChange(null, { op: 'save', title: 'Only a headline', items: 'not a list' }, { now }).items, []);
  // Clear goes back to the note the report was built with.
  assert.equal(applyNoteChange(saved, { op: 'clear' }), null);
  // What it refuses.
  assert.throws(() => applyNoteChange(null, { op: 'save', title: ' ', items: [' '] }), { code: 'INVALID_NOTE' });
  const many = Array.from({ length: MAX_NOTE_POINTS + 1 }, (_, i) => `Point ${i}`);
  assert.throws(() => applyNoteChange(null, { op: 'save', title: 't', items: many }), { code: 'TOO_MANY_POINTS' });
  assert.throws(() => applyNoteChange(null, { op: 'replace', note: {} }), { code: 'INVALID_NOTE_CHANGE' });
  assert.throws(() => applyNoteChange(null, null), { code: 'INVALID_NOTE_CHANGE' });
  // Each report has its own note, even when its client shares one goals list.
  assert.equal(sharedNoteScope({ slug: 'acme-labs-report-2026-12-12', clientSlug: 'acme-labs' }), 'report-acme-labs-report-2026-12-12');
});

test('the shared note is read by everyone who can open the report and written by the team only', async (t) => {
  const app = await createFixture(t);
  const team = await loginUploader(app);
  await upload(app, team, { slug: 'weekly', password: 'viewer password' });
  const url = '/reports/weekly/_shared/note';
  const save = (headers, payload) => app.inject({ method: 'POST', url, headers: { origin: ORIGIN, ...headers }, payload });

  // Locked out: no read, no write.
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  assert.equal((await save({}, { op: 'save', title: 'Sneak in' })).statusCode, 401);

  // A client with the report's password reads it, but cannot write: the read says so.
  const reader = await unlock(app, 'weekly', 'viewer password');
  const empty = await app.inject({ method: 'GET', url, headers: { cookie: reader } });
  assert.deepEqual(empty.json(), { note: null, writable: false });
  assert.equal(empty.headers['cache-control'], 'private, no-store');
  const refused = await save({ cookie: reader }, { op: 'save', title: 'From the client' });
  assert.deepEqual([refused.statusCode, refused.json().error], [403, 'NOTE_TEAM_ONLY']);

  // A teammate signed in to the uploader may write, from the host's own pages only.
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: team.cookie } })).json(), { note: null, writable: true });
  const foreign = await app.inject({
    method: 'POST', url, headers: { cookie: team.cookie, origin: 'https://example.com' }, payload: { op: 'save', title: 'From elsewhere' },
  });
  assert.deepEqual([foreign.statusCode, foreign.json().error], [403, 'INVALID_ORIGIN']);
  const saved = await save({ cookie: team.cookie }, { op: 'save', title: 'Week 2 on acme.example', items: ['Clicks up 65%.', 'Five articles live.'] });
  assert.equal(saved.statusCode, 200);
  const { note } = saved.json();
  assert.deepEqual([note.title, note.items], ['Week 2 on acme.example', ['Clicks up 65%.', 'Five articles live.']]);
  const bad = await save({ cookie: team.cookie }, { op: 'save', title: ' ' });
  assert.deepEqual([bad.statusCode, bad.json().error], [400, 'INVALID_NOTE']);

  // The client sees the team's note, also in another browser.
  const another = await unlock(app, 'weekly', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: another } })).json(), { note, writable: false });

  // Next week's rebuild replaces the report; the note is not part of the package.
  const boundary = '----host-report-test-boundary';
  const replace = await app.inject({
    method: 'POST',
    url: '/upload/reports/weekly/replace',
    headers: {
      origin: ORIGIN, cookie: team.cookie, 'x-csrf-token': team.csrf,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.html"\r\nContent-Type: text/html\r\n\r\n`
      + '<!doctype html><h1>Rebuilt</h1>' + `\r\n--${boundary}--\r\n`,
    ),
  });
  assert.ok(replace.statusCode < 300, replace.body);
  const again = await unlock(app, 'weekly', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: again } })).json().note, note);

  // Clear goes back to the built note, for everyone; the goals and tasks are untouched by any of this.
  assert.deepEqual((await save({ cookie: team.cookie }, { op: 'clear' })).json(), { note: null });
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie: again } })).json(), { note: null, writable: false });
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/weekly/_shared/goals', headers: { cookie: again } })).json(), { goals: [], writable: true });
});

test('a report without a password still has a team-written note, and no one else writes it', async (t) => {
  const app = await createFixture(t);
  const team = await loginUploader(app);
  await upload(app, team, { slug: 'open-report' });
  await upload(app, team, { slug: 'other-week' });
  const url = '/reports/open-report/_shared/note';

  assert.deepEqual((await app.inject({ method: 'GET', url })).json(), { note: null, writable: false });
  const anyone = await app.inject({ method: 'POST', url, headers: { origin: ORIGIN }, payload: { op: 'save', title: 'Anyone' } });
  assert.deepEqual([anyone.statusCode, anyone.json().error], [403, 'NOTE_TEAM_ONLY']);

  const saved = await app.inject({
    method: 'POST', url, headers: { origin: ORIGIN, cookie: team.cookie }, payload: { op: 'save', title: 'Holiday week', items: ['Expect a dip.'] },
  });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual((await app.inject({ method: 'GET', url })).json().note.items, ['Expect a dip.']);
  // Another report keeps its own note.
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/other-week/_shared/note' })).json(), { note: null, writable: false });
  assert.equal((await app.inject({ method: 'GET', url: '/reports/no-such-report/_shared/note' })).statusCode, 404);
});

test('added priorities are kept per report, apart from the goals, under the same rules', async (t) => {
  const app = await createFixture(t);
  const session = await loginUploader(app);
  await upload(app, session, { slug: 'monthly-nov', password: 'viewer password' });
  await upload(app, session, { slug: 'monthly-dec', password: 'viewer password' });
  const url = '/reports/monthly-nov/_shared/priorities';
  // Each month has its own priorities, whether or not the report has a client.
  assert.equal(sharedPrioritiesScope({ slug: 'monthly-nov', clientSlug: 'tidepool' }), 'report-monthly-nov');
  assert.equal(sharedPrioritiesScope({ slug: 'monthly-nov' }), 'report-monthly-nov');

  // Locked out: no read, no write.
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url, headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Sneak in' } })).statusCode, 401);

  const cookie = await unlock(app, 'monthly-nov', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url, headers: { cookie } })).json(), { priorities: [], writable: true });
  // A write must come from the host's own pages.
  const foreign = await app.inject({ method: 'POST', url, headers: { cookie, origin: 'https://example.com' }, payload: { op: 'add', title: 'From elsewhere' } });
  assert.equal(foreign.statusCode, 403);

  const added = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: 'Pricing page refresh', note: 'ETA: January' } });
  assert.equal(added.statusCode, 200);
  const [priority] = added.json().priorities;
  assert.equal(`${priority.title} | ${priority.note} | ${priority.reached}`, 'Pricing page refresh | ETA: January | false');

  // Done, then removed; an empty title is refused.
  const done = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'reach', id: priority.id, reached: true } });
  assert.equal(done.json().priorities[0].reached, true);
  assert.equal((await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'add', title: ' ' } })).statusCode, 400);

  // December's report has none of it, and neither does the goals list of November's.
  const dec = await unlock(app, 'monthly-dec', 'viewer password');
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/monthly-dec/_shared/priorities', headers: { cookie: dec } })).json(), { priorities: [], writable: true });
  assert.deepEqual((await app.inject({ method: 'GET', url: '/reports/monthly-nov/_shared/goals', headers: { cookie } })).json(), { goals: [], writable: true });

  const removed = await app.inject({ method: 'POST', url, headers: { cookie, origin: ORIGIN }, payload: { op: 'remove', id: priority.id } });
  assert.deepEqual(removed.json(), { priorities: [] });

  // A report without a password takes no writes, and says so on a read.
  await upload(app, session, { slug: 'open-month' });
  const open = '/reports/open-month/_shared/priorities';
  assert.deepEqual((await app.inject({ method: 'GET', url: open })).json(), { priorities: [], writable: false });
  const refused = await app.inject({ method: 'POST', url: open, headers: { origin: ORIGIN }, payload: { op: 'add', title: 'Anyone' } });
  assert.equal(refused.json().error, 'SHARED_NEEDS_PASSWORD');
  assert.equal((await app.inject({ method: 'GET', url: '/reports/no-such-report/_shared/priorities' })).statusCode, 404);
});
