import CustomError from './CustomError.js';

class BadGatewayError extends CustomError {
  constructor(
    message: string,
    code: number = 502,
    details?: NonNullable<unknown>
  ) {
    super(message, code, details);
    this.name = 'BadGatewayError';
  }
}

export default BadGatewayError;
