import CustomError from './CustomError.js';

/**
 * Someone tried to sign in with one provider to an account that signs in with
 * the other. `provider` in the details is the one the account uses.
 */
class WrongProviderError extends CustomError {
  constructor(provider: 'google' | 'microsoft') {
    super(
      `This address signs in with ${provider === 'google' ? 'Google' : 'Microsoft'}.`,
      403,
      { provider }
    );
    this.name = 'WrongProvider';
  }
}

export default WrongProviderError;
