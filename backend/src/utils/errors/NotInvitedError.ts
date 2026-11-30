import CustomError from './CustomError.js';

/** A Google account that is not on the invite list tried to sign in. */
class NotInvitedError extends CustomError {
  constructor(email: string) {
    super('This Google account is not on the invite list.', 403, { email });
    this.name = 'NotInvited';
  }
}

export default NotInvitedError;
