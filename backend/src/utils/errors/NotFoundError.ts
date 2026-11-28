import CustomError from './CustomError.js';

class NotFoundError extends CustomError {
  constructor(
    message: string,
    code: number = 404,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'NotFoundError';
  }
}

export default NotFoundError;
