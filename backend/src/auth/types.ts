/** What a finished sign-in answers with. */
export interface SignInResult {
  userId: string;
  /** The session token, for the cookie. This is the only time it exists in the clear. */
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  /** The calendar is connected and in use. */
  calendarConnected: boolean;
  /**
   * The calendar was granted but Google sent no refresh token, so nothing
   * could be stored. Sending the person through Google's consent screen once
   * more gets one.
   */
  reconsent: boolean;
}

/** One signed-in browser, as Settings lists it. */
export interface SessionDto {
  id: string;
  userAgent: string | null;
  /** Epoch milliseconds. */
  createdAt: number;
  lastSeenAt: number;
  /** The session this request came from. */
  current: boolean;
}
