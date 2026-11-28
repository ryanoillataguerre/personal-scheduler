import { Request, Response, NextFunction, RequestHandler } from 'express';
import {
  param,
  Result,
  ValidationError,
  validationResult,
} from 'express-validator';
import {
  CustomError,
  ForbiddenError,
  UnprocessableEntityError,
} from './errors/index.js';
import logger from './logger.js';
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
 * Keep this until there is real sign-in.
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

/**
 * Says whose data a request works on, by setting req.userId.
 *
 * Dayloop has no sign-in yet, so every request is the owner's. When accounts
 * arrive, this is the one place that changes: every service already takes a
 * user id and filters on it.
 */
export const requireUser = async (
  req: Request,
  _: Response,
  next: NextFunction
) => {
  req.userId = await new UsersService().ownerId();
  next();
};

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
    }
  }
}
