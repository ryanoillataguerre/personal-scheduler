import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { cleanUp, makeUser, signIn } from '../../__tests__/helpers.js';
import UsersService from '../../users/service.js';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../errors/index.js';
import {
  errorHandler,
  requireDayloopHeader,
  requireOwner,
  requireUser,
} from '../express.js';

const before = process.env.OWNER_EMAIL;
const noop: NextFunction = () => {};
const request = (o: {
  method?: string;
  header?: string;
  userId?: string;
  authorization?: string;
}) =>
  ({
    method: o.method ?? 'GET',
    path: '/tasks',
    userId: o.userId,
    get: (name: string) =>
      ({ 'x-dayloop': o.header, authorization: o.authorization })[
        name.toLowerCase()
      ],
  }) as unknown as Request;
/** A response that records what it was told to send. */
const response = () => {
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    send(body: unknown) {
      sent.body = body;
      return res;
    },
  };
  return { res: res as unknown as Response, sent };
};

afterEach(() => {
  if (before === undefined) delete process.env.OWNER_EMAIL;
  else process.env.OWNER_EMAIL = before;
  UsersService.forgetOwner();
});
after(cleanUp);

test('changes need the X-Dayloop header; reading does not', () => {
  const { res } = response();
  requireDayloopHeader(request({ method: 'GET' }), res, noop);
  requireDayloopHeader(request({ method: 'POST', header: '1' }), res, noop);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.throws(
      () => requireDayloopHeader(request({ method }), res, noop),
      ForbiddenError
    );
  }
  assert.throws(
    () =>
      requireDayloopHeader(
        request({ method: 'POST', header: 'yes' }),
        res,
        noop
      ),
    /Missing X-Dayloop header/
  );
});

test('a request is whoever its session says, and nobody without one', async () => {
  const mine = await makeUser();
  const theirs = await makeUser();
  const { Authorization } = await signIn(mine);
  await signIn(theirs);
  const { res } = response();

  const req = request({ authorization: Authorization });
  let passed = false;
  await requireUser(req, res, () => {
    passed = true;
  });
  assert.equal(passed, true);
  assert.equal(req.userId, mine);
  assert.equal(typeof req.sessionId, 'string');

  for (const authorization of [undefined, 'Bearer nope', 'nope']) {
    const anon = request({ authorization });
    await assert.rejects(
      requireUser(anon, res, noop),
      (e: Error) =>
        e instanceof UnauthorizedError && e.message === 'Sign in to continue.'
    );
    assert.equal(anon.userId, undefined);
  }
});

test('only the owner passes the owner check', async () => {
  const email = `owner-${randomUUID()}@example.com`;
  const owner = await makeUser(undefined, email);
  const friend = await makeUser();
  process.env.OWNER_EMAIL = email;
  UsersService.forgetOwner();
  const { res } = response();

  let passed = false;
  await requireOwner(request({ userId: owner }), res, () => {
    passed = true;
  });
  assert.equal(passed, true);
  await assert.rejects(
    requireOwner(request({ userId: friend }), res, noop),
    (e: Error) =>
      e instanceof ForbiddenError && /Only the owner/.test(e.message)
  );
  await assert.rejects(requireOwner(request({}), res, noop), ForbiddenError);
});

test('errors are answered in one shape, and server faults do not leak their details', () => {
  const mistake = response();
  errorHandler(
    new BadRequestError('Give the task a title.'),
    request({}),
    mistake.res,
    noop
  );
  assert.deepEqual(mistake.sent, {
    status: 400,
    body: {
      error: {
        name: 'BadRequestError',
        message: 'Give the task a title.',
        details: undefined,
      },
    },
  });

  const fault = response();
  errorHandler(
    new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2'),
    request({}),
    fault.res,
    noop
  );
  assert.deepEqual(fault.sent, {
    status: 500,
    body: {
      error: {
        name: 'InternalError',
        message: 'Something went wrong on the server.',
        details: undefined,
      },
    },
  });

  // What Express raises for a body that is not valid JSON.
  const malformed = response();
  errorHandler(
    Object.assign(new Error('Unexpected token'), { status: 400 }),
    request({}),
    malformed.res,
    noop
  );
  assert.equal(malformed.sent.status, 400);
  assert.equal(
    (malformed.sent.body as { error: { name: string } }).error.name,
    'BadRequestError'
  );
});
