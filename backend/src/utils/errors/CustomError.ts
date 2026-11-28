class CustomError extends Error {
  code: number;
  details?: NonNullable<unknown>;

  constructor(message: string, code: number, details?: NonNullable<unknown>) {
    super(message);
    this.code = code;
    this.name = 'CustomError';

    if (details) {
      this.details = details;
    }
  }
}

export default CustomError;
