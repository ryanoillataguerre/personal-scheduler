import { Request, Response, NextFunction, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import {
  param,
  Result,
  ValidationError,
  validationResult,
} from 'express-validator';
import {
  CustomError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
  UnprocessableEntityError,
} from './errors/index.js';
import logger from './logger.js';
import AuthService from '../auth/service.js';
import UsersService from '../users/service.js';

// Validation error handler
export const handleValidationErrors = (
  req: Request,
  _: Response,
  next: NextFunction
) => {
  const validationErrors: Result<ValidationError> = validationResult(req);
  if (!validationErrors.isEmpty()) {
    throw new UnprocessableEntityError('Validation failed', 422, {
      validationErrors: validationErrors.array(),
    });
  }
  next();
};

// Error wrapping Higher order function
// This is used to pass our custom errors into the error handler middleware below
export const errorPassthrough =
  (fn: RequestHandler) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      next(err);
    }
  };

/** For routes with an :id in the path: reject anything that is not a uuid. */
export const validId = [
  param('id').isUUID(),
  errorPassthrough(handleValidationErrors),
];

export const idParam = (req: Request): string => String(req.params.id);

/**
 * Changes must come from the app itself. A custom header cannot be sent by
 * another website's form or image tag, which rules out cross-site requests.
 * The session cookie is SameSite=Lax as well. Keep both.
 */
export const requireDayloopHeader = (
  req: Request,
  _: Response,
  next: NextFunction
) => {
  if (req.method !== 'GET' && req.get('X-Dayloop') !== '1') {
    throw new ForbiddenError('Missing X-Dayloop header.');
  }
  next();
};

/** The session token a request came with, if it has one. */
export const bearerToken = (req: Request): string | null =>
  /^Bearer (\S+)$/.exec(req.get('Authorization') ?? '')?.[1] ?? null;

/**
 * Says whose data a request works on, by setting req.userId. This is the
 * gate: without a session that is still good, nothing gets past it.
 *
 * The web app keeps the session token in a cookie and sends it on as
 * `Authorization: Bearer <token>`. It is mounted once, in services/router.ts,
 * in front of every route that is not part of signing in.
 */
export const requireUser = async (
  req: Request,
  _: Response,
  next: NextFunction
) => {
  const token = bearerToken(req);
  const session = token ? await new AuthService().resolve(token) : null;
  if (!session) throw new UnauthorizedError('Sign in to continue.');
  req.userId = session.userId;
  req.sessionId = session.sessionId;
  next();
};

/**
 * The visitor's address. The backend has no published port, so every request
 * comes from the web container, which passes the visitor's address on in
 * this header. It is trusted only because nothing else can reach the backend.
 */
const visitor = (req: Request): string =>
  ipKeyGenerator(req.get('X-Dayloop-Client') || req.ip || 'unknown');

const tooMany = (_req: Request, _res: Response, next: NextFunction) =>
  next(new TooManyRequestsError());

/** For the sign-in routes, which anyone on the internet can call. */
export const signInLimit = rateLimit({
  windowMs: 10 * 60_000,
  limit: 30,
  keyGenerator: visitor,
  handler: tooMany,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

/**
 * For everything else, counted for each user. Generous: it is there to stop
 * a runaway script, not to get in anyone's way. Goes after requireUser.
 */
export const userLimit = rateLimit({
  windowMs: 60_000,
  limit: 300,
  keyGenerator: (req: Request) => req.userId ?? visitor(req),
  handler: tooMany,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

/**
 * For what costs the owner of the server something each time: the processor,
 * for voice, and money, for the model. Counted for each user and together.
 */
export const helperLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  keyGenerator: (req: Request) => req.userId ?? visitor(req),
  handler: tooMany,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

/** For things that concern the server and not one person's plan, such as backups. */
export const requireOwner = async (
  req: Request,
  _: Response,
  next: NextFunction
) => {
  if (!req.userId || !(await new UsersService().isOwner(req.userId))) {
    throw new ForbiddenError('Only the owner of this server can do that.');
  }
  next();
};

// Error handler
export const errorHandler = (
  error: Error & { status?: unknown },
  req: Request,
  res: Response,
  _: NextFunction
) => {
  let statusCode = 500;
  let name = 'InternalError';
  let message = 'Something went wrong on the server.';
  let details: NonNullable<unknown> | undefined;

  if (error instanceof CustomError) {
    ({ code: statusCode, name, message, details } = error);
  } else if (
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  ) {
    // Raised by Express itself, e.g. a request body that is not valid JSON.
    statusCode = error.status;
    name = 'BadRequestError';
    message = error.message;
  }

  // Client errors (4xx) are expected and caused by the caller, so they are
  // logged as warnings. Only genuine server faults are logged as errors, in
  // full, and their details are kept out of the response.
  if (statusCode >= 500) {
    logger.error(`Error: ${req.method} - ${req.path}`, error);
  } else {
    logger.warn(`Error: ${req.method} - ${req.path}`);
    logger.warn(message);
  }

  const response = {
    error: {
      name,
      message,
      details,
    },
  };
  return res.status(statusCode).send(response);
};

// Extend Express Request type
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    export interface Request {
      userId?: string;
      /** The session the request came with. Set along with userId. */
      sessionId?: string;
    }
  }
}
