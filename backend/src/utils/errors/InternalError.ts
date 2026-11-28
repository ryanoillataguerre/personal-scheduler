import CustomError from './CustomError.js';

class InternalError extends CustomError {
  constructor(
    message: string,
    code: number = 500,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'InternalError';
  }
}

export default InternalError;
