import CustomError from './CustomError.js';

class ForbiddenError extends CustomError {
  constructor(
    message: string,
    code: number = 403,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'ForbiddenError';
  }
}

export default ForbiddenError;
