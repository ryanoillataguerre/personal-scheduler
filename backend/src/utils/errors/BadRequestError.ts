import CustomError from './CustomError.js';

class BadRequestError extends CustomError {
  constructor(
    message: string,
    code: number = 400,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'BadRequestError';
  }
}

export default BadRequestError;
