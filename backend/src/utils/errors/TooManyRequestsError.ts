import CustomError from './CustomError.js';

class TooManyRequestsError extends CustomError {
  constructor(
    message: string = 'Too many requests. Wait a minute and try again.',
    code: number = 429,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'TooManyRequestsError';
  }
}

export default TooManyRequestsError;
