// Sending to phones and browsers, by the Web Push standard. The message is
// encrypted for the device; its maker passes it on and cannot read it.
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { config } from '../utils/env.js';
import { BadRequestError } from '../utils/errors/index.js';
import { asRecord } from '../utils/validation.js';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushKeys {
  publicKey: string;
  privateKey: string;
}

/** Sends one message. "gone" means the device no longer takes them. */
export type Send = (
  to: PushTarget,
  payload: string,
  keys: PushKeys
) => Promise<'sent' | 'gone'>;

export const makeKeys = (): PushKeys => generateVAPIDKeys();

/**
 * The makers' own servers. A device says where messages for it go, and this
 * keeps that from being used to have the server call anything else.
 */
const HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

/** Read what a browser sends when it agrees to notifications. */
export function parseTarget(body: unknown): PushTarget {
  const { endpoint, keys } = asRecord(body);
  const { p256dh, auth } = asRecord(keys);
  const url = URL.canParse(String(endpoint)) ? new URL(String(endpoint)) : null;
  const key = /^[\w-]{10,200}={0,2}$/;
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.port ||
    url.href.length > 1000 ||
    !HOSTS.some((h) => h.test(url.hostname)) ||
    !key.test(String(p256dh)) ||
    !key.test(String(auth))
  ) {
    throw new BadRequestError("This browser can't be sent notifications.");
  }
  return { endpoint: url.href, p256dh: String(p256dh), auth: String(auth) };
}

export const send: Send = async (to, payload, keys) => {
  try {
    await sendNotification(
      { endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } },
      payload,
      {
        vapidDetails: {
          // Who is sending, as the makers ask to know. Never an email address.
          subject: config.baseUrl.startsWith('https://')
            ? config.baseUrl
            : 'https://localhost',
          ...keys,
        },
        // Old news is not worth waking a phone for.
        TTL: 3 * 60 * 60,
        urgency: 'high',
        timeout: 10_000,
      }
    );
    return 'sent';
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    throw new Error(
      status
        ? `The push service answered ${status}: ${String((e as { body?: string }).body ?? '').slice(0, 200)}`
        : (e as Error).message,
      { cause: e }
    );
  }
};
