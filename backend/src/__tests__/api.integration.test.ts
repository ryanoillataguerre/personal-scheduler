// The API over HTTP, as the web app calls it: who gets in, and that one
// person never reaches another's data.
import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import AuthService, { hashToken, SESSION_MS } from '../auth/service.js';
import HabitsService from '../habits/service.js';
import PlanService from '../plan/service.js';
import baseRouter from '../services/router.js';
import UsersService from '../users/service.js';
import dbClient from '../utils/prisma.js';
import {
  addTask,
  type Api,
  at,
  cleanUp,
  makeUser,
  signIn,
  startApi,
} from './helpers.js';

const NOW = at('2026-12-07T08:00');
const ownerBefore = process.env.OWNER_EMAIL;
const invited: string[] = [];
let api: Api;

before(async () => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  process.env.BASE_URL = 'https://dayloop.example';
  api = await startApi();
});
afterEach(() => {
  if (ownerBefore === undefined) delete process.env.OWNER_EMAIL;
  else process.env.OWNER_EMAIL = ownerBefore;
  UsersService.forgetOwner();
});
after(async () => {
  await api.close();
  await dbClient.invite.deleteMany({ where: { email: { in: invited } } });
  await cleanUp();
});

/** An owner and a member, both signed in. */
async function ownerAndMember() {
  const email = `owner-${randomUUID()}@example.com`;
  const owner = await makeUser(undefined, email);
  const member = await makeUser(
    undefined,
    `member-${randomUUID()}@example.com`
  );
  process.env.OWNER_EMAIL = email;
  UsersService.forgetOwner();
  return {
    owner,
    member,
    asOwner: await signIn(owner),
    asMember: await signIn(member),
  };
}

interface Layer {
  rawPath?: string;
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}
/** Every route the API has, as [METHOD, path], with ids filled in. */
function routes(stack: Layer[], prefix = ''): [string, string][] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const path = (prefix + layer.route.path)
        .replace(/:id\b/g, randomUUID())
        .replace(/(.)\/$/, '$1');
      return Object.keys(layer.route.methods).map((m): [string, string] => [
        m.toUpperCase(),
        path,
      ]);
    }
    return layer.handle.stack
      ? routes(layer.handle.stack, prefix + (layer.rawPath ?? ''))
      : [];
  });
}

test('no route but sign-in answers without a session', async () => {
  const all = routes(baseRouter.stack as unknown as Layer[]);
  const isOpen = (path: string) =>
    path === '/auth/providers' || /^\/auth\/(google|microsoft)\//.test(path);
  const open = all.filter(([, path]) => isOpen(path));
  const closed = all.filter(([, path]) => !isOpen(path));
  assert.deepEqual(open, [
    ['GET', '/auth/providers'],
    ['GET', '/auth/google/start'],
    ['POST', '/auth/google/callback'],
    ['GET', '/auth/microsoft/start'],
    ['POST', '/auth/microsoft/callback'],
  ]);
  // A sample, to be sure the walk above really finds the routes.
  for (const route of [
    'GET /state',
    'POST /tasks',
    'DELETE /users/me',
    'GET /invites',
    'POST /backups',
    'POST /calendar/disconnect',
    'GET /auth/sessions',
  ]) {
    assert.ok(
      closed.some(([m, p]) => `${m} ${p}` === route),
      `${route} should be among the routes`
    );
  }
  assert.ok(closed.length >= 30, `found only ${closed.length} routes`);

  for (const [method, path] of closed) {
    const res = await api.call(method, path, {
      body: method === 'GET' ? undefined : {},
    });
    assert.equal(res.status, 401, `${method} ${path} without a session`);
    assert.deepEqual(res.body, {
      error: { name: 'UnauthorizedError', message: 'Sign in to continue.' },
    });
  }
  // Nor does an address that is not a route say so to a stranger.
  assert.equal((await api.call('GET', '/nothing-here')).status, 401);
  // The health check is the one other thing that answers.
  assert.equal((await api.call('GET', '/healthcheck')).status, 200);
});

test('an unknown, malformed or ended session is turned away', async () => {
  const userId = await makeUser();
  const good = await signIn(userId);
  assert.equal(
    (await api.call('GET', '/state', { headers: good })).status,
    200
  );

  for (const Authorization of [
    'Bearer not-a-real-token',
    `Bearer ${hashToken(good.token)}`, // what is stored is not what signs in
    good.token, // no "Bearer"
    `Basic ${good.token}`,
    'Bearer ',
  ]) {
    const res = await api.call('GET', '/state', { headers: { Authorization } });
    assert.equal(res.status, 401, Authorization);
  }

  const ended = await new AuthService().createSession(
    userId,
    'old',
    Date.now() - SESSION_MS - 1000
  );
  const res = await api.call('GET', '/state', {
    headers: { Authorization: `Bearer ${ended.token}` },
  });
  assert.equal(res.status, 401);
});

test('a request does not write to the session it came with', async () => {
  const userId = await makeUser();
  const me = await signIn(userId);
  const row = () =>
    dbClient.session.findUniqueOrThrow({
      where: { tokenHash: hashToken(me.token) },
    });
  const before = await row();
  for (let i = 0; i < 3; i++) {
    assert.equal(
      (await api.call('GET', '/state', { headers: me })).status,
      200
    );
  }
  assert.deepEqual(await row(), before);
});

test('changes still need the X-Dayloop header, session or not', async () => {
  const me = await signIn(await makeUser());
  const res = await api.call('POST', '/plan/replan', {
    headers: { ...me, 'X-Dayloop': '' },
  });
  assert.equal(res.status, 403);
});

test('signing out over the API ends that session, or all of them', async () => {
  const userId = await makeUser();
  const phone = await signIn(userId);
  const laptop = await signIn(userId);
  const tablet = await signIn(userId);
  const other = await signIn(await makeUser());
  const state = (as: { Authorization: string }) =>
    api.call('GET', '/state', { headers: as }).then((r) => r.status);

  const listed = await api.call('GET', '/auth/sessions', { headers: phone });
  assert.equal(listed.body.data.length, 3);
  assert.equal(
    listed.body.data.filter((s: { current: boolean }) => s.current).length,
    1
  );

  await api.call('POST', '/auth/signout', { headers: phone });
  assert.deepEqual(
    [await state(phone), await state(laptop), await state(tablet)],
    [401, 200, 200]
  );

  await api.call('POST', '/auth/signout-all', { headers: laptop });
  assert.deepEqual([await state(laptop), await state(tablet)], [401, 401]);
  assert.equal(await state(other), 200);
});

test("one person cannot read, change or delete another's tasks, habits or blocks", async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const asThem = await signIn(theirs);
  const asMe = await signIn(mine);
  const taskId = await addTask(mine, 'Mine', 60);
  const habit = await new HabitsService().create(
    mine,
    { title: 'Stretch', kind: 'daily', sessionMin: 30 },
    NOW
  );
  await new PlanService().planNow(mine, Date.now(), []);
  const block = await dbClient.block.findFirstOrThrow({
    where: { userId: mine },
  });
  const snapshot = async () => ({
    tasks: await dbClient.task.findMany({
      where: { userId: mine },
      orderBy: { id: 'asc' },
    }),
    habits: await dbClient.habit.findMany({ where: { userId: mine } }),
    blocks: await dbClient.block.findMany({
      where: { userId: mine },
      orderBy: { id: 'asc' },
    }),
    plan: (
      await dbClient.userSettings.findUniqueOrThrow({ where: { userId: mine } })
    ).plan,
  });
  const before = await snapshot();
  assert.ok(before.blocks.length > 0);

  const attempts: [string, string, unknown?][] = [
    ['PATCH', `/tasks/${taskId}`, { title: 'Taken over' }],
    ['DELETE', `/tasks/${taskId}`],
    ['POST', `/tasks/${taskId}/done`],
    ['POST', `/tasks/${taskId}/log`, { minutes: 30 }],
    ['POST', `/tasks/${taskId}/reopen`],
    ['PATCH', `/habits/${habit.id}`, { title: 'Taken over' }],
    ['DELETE', `/habits/${habit.id}`],
    ['POST', `/habits/${habit.id}/log`, { minutes: 30 }],
    ['POST', `/habits/${habit.id}/pause`],
    ['POST', `/habits/${habit.id}/resume`],
    ['POST', `/blocks/${block.id}/done`],
    ['POST', `/blocks/${block.id}/skip`],
    ['POST', `/blocks/${block.id}/undo`],
  ];
  for (const [method, path, body] of attempts) {
    const res = await api.call(method, path, { headers: asThem, body });
    // Answered exactly as an id that does not exist would be. For a block
    // that is "no longer on the plan"; for the rest, not found.
    const unknown = await api.call(
      method,
      path.replace(/[0-9a-f-]{36}/, randomUUID()),
      { headers: asThem, body }
    );
    assert.ok(
      res.status === (path.startsWith('/blocks/') ? 400 : 404),
      `${method} ${path} as someone else answered ${res.status}`
    );
    assert.deepEqual(res.body, unknown.body, `${method} ${path}`);
  }
  // Nothing of mine moved, and none of it was planned again on their account.
  assert.deepEqual(await snapshot(), before);

  // Each sees only their own state.
  const theirState = (await api.call('GET', '/state', { headers: asThem })).body
    .data;
  assert.deepEqual(
    [theirState.tasks, theirState.habits, theirState.blocks],
    [[], [], []]
  );
  const myState = (await api.call('GET', '/state', { headers: asMe })).body
    .data;
  assert.ok(
    myState.tasks.some((t: { id: string }) => t.id === taskId) &&
      myState.habits.some((h: { id: string }) => h.id === habit.id) &&
      myState.blocks.some((b: { id: string }) => b.id === block.id)
  );

  // A change of theirs replans them and leaves my plan as it was.
  const made = await api.call('POST', '/tasks', {
    headers: asThem,
    body: { title: 'Theirs', durationMin: 60 },
  });
  assert.equal(made.status, 200);
  assert.deepEqual(
    made.body.data.tasks.map((t: { title: string }) => t.title),
    ['Theirs']
  );
  assert.ok(made.body.data.plan.at > 0);
  assert.deepEqual(await snapshot(), before);
});

test('state says who is signed in, and tells only the owner about backups', async () => {
  const { asOwner, asMember } = await ownerAndMember();
  const mine = (await api.call('GET', '/state', { headers: asOwner })).body
    .data;
  const theirs = (await api.call('GET', '/state', { headers: asMember })).body
    .data;
  assert.deepEqual(mine.me, {
    email: process.env.OWNER_EMAIL,
    displayName: null,
    isOwner: true,
  });
  assert.ok(mine.backup);
  assert.equal(theirs.me.isOwner, false);
  assert.match(theirs.me.email, /^member-/);
  assert.equal(theirs.backup, null);
});

test('invites, members and backups are for the owner only', async () => {
  const { owner, member, asOwner, asMember } = await ownerAndMember();
  const id = randomUUID();
  for (const [method, path, body] of [
    ['GET', '/invites'],
    ['POST', '/invites', { email: 'x@example.com' }],
    ['DELETE', `/invites/${id}`],
    ['GET', '/users'],
    ['DELETE', `/users/${owner}`],
    ['POST', '/backups'],
  ] as [string, string, unknown?][]) {
    const res = await api.call(method, path, { headers: asMember, body });
    assert.equal(res.status, 403, `${method} ${path} as a member`);
    assert.equal(
      res.body.error.message,
      'Only the owner of this server can do that.'
    );
  }

  // The owner adds an address. It is stored trimmed and in lower case.
  const email = `Friend-${randomUUID()}@Example.com`;
  invited.push(email.toLowerCase());
  const added = await api.call('POST', '/invites', {
    headers: asOwner,
    body: { email: `  ${email} ` },
  });
  assert.equal(added.status, 200);
  const invite = added.body.data.find(
    (i: { email: string }) => i.email === email.toLowerCase()
  );
  assert.ok(invite);
  assert.equal(invite.acceptedAt, null);

  // Not twice, not someone who already has an account, and not nonsense.
  for (const bad of [email, process.env.OWNER_EMAIL, 'not an address', '']) {
    const res = await api.call('POST', '/invites', {
      headers: asOwner,
      body: { email: bad },
    });
    assert.equal(res.status, 400, String(bad));
  }

  // An invite still waiting can be taken back. One already used cannot.
  const removed = await api.call('DELETE', `/invites/${invite.id}`, {
    headers: asOwner,
  });
  assert.equal(removed.status, 200);
  assert.ok(!removed.body.data.some((i: { id: string }) => i.id === invite.id));
  const used = await dbClient.invite.create({
    data: { email: `used-${randomUUID()}@example.com`, acceptedAt: new Date() },
  });
  invited.push(used.email);
  assert.equal(
    (await api.call('DELETE', `/invites/${used.id}`, { headers: asOwner }))
      .status,
    400
  );
  assert.equal(
    (await api.call('DELETE', `/invites/${id}`, { headers: asOwner })).status,
    404
  );

  // The owner sees who has an account, and when they were last here.
  const members = (await api.call('GET', '/users', { headers: asOwner })).body
    .data as { id: string; isOwner: boolean; lastSeenAt: number | null }[];
  const row = (userId: string) => members.find((m) => m.id === userId)!;
  assert.deepEqual([row(owner).isOwner, row(member).isOwner], [true, false]);
  assert.equal(typeof row(member).lastSeenAt, 'number');
});

test('deleting an account removes every row of theirs and none of anyone else', async () => {
  const { owner, member, asOwner, asMember } = await ownerAndMember();
  const bystander = await makeUser();
  const memberEmail = (
    await dbClient.user.findUniqueOrThrow({ where: { id: member } })
  ).email!;
  await dbClient.invite.create({
    data: { email: memberEmail, acceptedAt: new Date() },
  });
  invited.push(memberEmail);
  for (const userId of [member, bystander, owner]) {
    await addTask(userId, 'Task', 60);
    await new HabitsService().create(
      userId,
      { title: 'Habit', kind: 'daily', sessionMin: 30 },
      NOW
    );
    await new PlanService().planNow(userId, Date.now(), []);
    await dbClient.pendingEventDelete.create({
      data: { userId, eventId: `evt-${userId}` },
    });
    const task = await dbClient.task.findFirstOrThrow({ where: { userId } });
    await dbClient.blockOutcome.create({
      data: {
        userId,
        taskId: task.id,
        title: 'Task',
        kind: 'Missed',
        start: new Date(NOW),
        end: new Date(NOW + 1),
        at: new Date(NOW),
      },
    });
  }
  await signIn(bystander);
  const count = async (userId: string) => ({
    user: await dbClient.user.count({ where: { id: userId } }),
    settings: await dbClient.userSettings.count({ where: { userId } }),
    sessions: await dbClient.session.count({ where: { userId } }),
    tasks: await dbClient.task.count({ where: { userId } }),
    habits: await dbClient.habit.count({ where: { userId } }),
    blocks: await dbClient.block.count({ where: { userId } }),
    outcomes: await dbClient.blockOutcome.count({ where: { userId } }),
    deletes: await dbClient.pendingEventDelete.count({ where: { userId } }),
  });
  const bystanderBefore = await count(bystander);
  const ownerBefore = await count(owner);
  assert.ok(Object.values(await count(member)).every((n) => n > 0));

  // The owner cannot delete their own account, either way.
  for (const path of ['/users/me', `/users/${owner}`]) {
    const res = await api.call('DELETE', path, { headers: asOwner });
    assert.equal(res.status, 403, path);
  }

  const res = await api.call('DELETE', '/users/me', { headers: asMember });
  assert.deepEqual([res.status, res.body], [200, { data: { ok: true } }]);

  assert.ok(Object.values(await count(member)).every((n) => n === 0));
  assert.deepEqual(await count(bystander), bystanderBefore);
  assert.deepEqual(await count(owner), ownerBefore);
  // They are signed out, and need a new invite to come back.
  assert.equal(
    (await api.call('GET', '/state', { headers: asMember })).status,
    401
  );
  assert.equal(
    await dbClient.invite.count({ where: { email: memberEmail } }),
    0
  );

  // The owner removes the other one, and gets the list back without them.
  const gone = await api.call('DELETE', `/users/${bystander}`, {
    headers: asOwner,
  });
  assert.equal(gone.status, 200);
  assert.ok(!gone.body.data.some((m: { id: string }) => m.id === bystander));
  assert.ok(Object.values(await count(bystander)).every((n) => n === 0));
  assert.deepEqual(await count(owner), ownerBefore);
  assert.equal(
    (await api.call('DELETE', `/users/${bystander}`, { headers: asOwner }))
      .status,
    404
  );
});

test('starting a sign-in gives a Google address that asks for the calendar and comes back here', async () => {
  const res = await api.call('GET', '/auth/google/start');
  assert.equal(res.status, 200);
  const url = new URL(res.body.data.url);
  assert.equal(url.hostname, 'accounts.google.com');
  assert.equal(url.searchParams.get('state'), res.body.data.state);
  assert.equal(
    url.searchParams.get('redirect_uri'),
    'https://dayloop.example/oauth/callback'
  );
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('include_granted_scopes'), 'true');
  assert.equal(url.searchParams.get('prompt'), null);
  const scopes = url.searchParams.get('scope')!.split(' ');
  for (const scope of ['openid', 'email', 'profile']) {
    assert.ok(scopes.includes(scope), scope);
  }
  assert.equal(scopes.filter((s) => s.includes('/auth/calendar')).length, 3);

  const again = await api.call('GET', '/auth/google/start?consent=1');
  assert.equal(
    new URL(again.body.data.url).searchParams.get('prompt'),
    'consent'
  );

  // A callback with nothing in it is refused before Google is asked anything.
  const empty = await api.call('POST', '/auth/google/callback', { body: {} });
  assert.deepEqual(
    [empty.status, empty.body.error.message],
    [400, 'Sign-in did not work. Try again.']
  );
});

test('starting a Microsoft sign-in gives an address that asks for the calendar and comes back here', async () => {
  // Not set up yet: no button, and a start says what to set.
  delete process.env.MICROSOFT_CLIENT_ID;
  delete process.env.MICROSOFT_CLIENT_SECRET;
  assert.deepEqual((await api.call('GET', '/auth/providers')).body, {
    data: { google: true, microsoft: false },
  });
  const unset = await api.call('GET', '/auth/microsoft/start');
  assert.equal(unset.status, 400);
  assert.match(unset.body.error.message, /MICROSOFT_CLIENT_ID/);

  process.env.MICROSOFT_CLIENT_ID = 'ms-client-id';
  process.env.MICROSOFT_CLIENT_SECRET = 'ms-client-secret';
  try {
    assert.deepEqual((await api.call('GET', '/auth/providers')).body, {
      data: { google: true, microsoft: true },
    });
    const res = await api.call('GET', '/auth/microsoft/start');
    assert.equal(res.status, 200);
    const url = new URL(res.body.data.url);
    assert.equal(
      `${url.origin}${url.pathname}`,
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
    );
    const q = url.searchParams;
    assert.equal(q.get('client_id'), 'ms-client-id');
    assert.equal(q.get('response_type'), 'code');
    assert.equal(q.get('state'), res.body.data.state);
    assert.equal(
      q.get('redirect_uri'),
      'https://dayloop.example/oauth/callback'
    );
    assert.equal(q.get('prompt'), 'select_account');
    assert.deepEqual(q.get('scope')!.split(' ').sort(), [
      'email',
      'https://graph.microsoft.com/Calendars.ReadWrite',
      'offline_access',
      'openid',
      'profile',
    ]);
    // The secret never goes to the browser.
    assert.ok(!res.body.data.url.includes('ms-client-secret'));

    const again = await api.call('GET', '/auth/microsoft/start?consent=1');
    assert.equal(
      new URL(again.body.data.url).searchParams.get('prompt'),
      'consent'
    );

    const empty = await api.call('POST', '/auth/microsoft/callback', {
      body: {},
    });
    assert.deepEqual(
      [empty.status, empty.body.error.message],
      [400, 'Sign-in did not work. Try again.']
    );
  } finally {
    delete process.env.MICROSOFT_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_SECRET;
  }
});
