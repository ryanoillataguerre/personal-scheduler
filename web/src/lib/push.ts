// Turning notifications on and off in this browser.
import { notices } from './endpoints';

/** What this browser can do about notifications, and where they stand. */
export type PushStatus =
  | 'on'
  | 'off'
  /** Refused, which only the browser's own settings can change. */
  | 'blocked'
  /** An iPhone or iPad, where only an app on the Home Screen may have them. */
  | 'install'
  /** Browsers allow them on https:// addresses only. */
  | 'insecure'
  | 'unsupported';

export interface Browser {
  secure: boolean;
  worker: boolean;
  push: boolean;
  apple: boolean;
  standalone: boolean;
  permission: NotificationPermission | null;
  subscribed: boolean;
}

export function statusOf(b: Browser): PushStatus {
  if (!b.secure) return 'insecure';
  if (!b.worker || !b.push || b.permission === null) {
    return b.apple && !b.standalone ? 'install' : 'unsupported';
  }
  if (b.permission === 'denied') return 'blocked';
  return b.permission === 'granted' && b.subscribed ? 'on' : 'off';
}

/** The server's key as the browser wants it. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

const subscription = async (): Promise<PushSubscription | null> => {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
};

export async function pushStatus(): Promise<PushStatus> {
  const worker = 'serviceWorker' in navigator;
  const push = 'PushManager' in window;
  return statusOf({
    secure: window.isSecureContext,
    worker,
    push,
    // An iPad calls itself a Mac, but no Mac has a touch screen.
    apple:
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1),
    standalone: window.matchMedia('(display-mode: standalone)').matches,
    permission: 'Notification' in window ? Notification.permission : null,
    subscribed: worker && push && (await subscription()) !== null,
  });
}

/**
 * Turn them on. Call it from a tap: phones ask for permission only then.
 * Returns whether they were allowed.
 */
export async function turnOn(): Promise<boolean> {
  // First, before anything that takes time: Safari forgets the tap.
  if ((await Notification.requestPermission()) !== 'granted') return false;
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  const { publicKey } = await notices.setup();
  // One made with another key would be refused, so it is made again.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const made = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  await notices.addDevice(made.toJSON());
  return true;
}

export async function turnOff(): Promise<void> {
  const current = await subscription();
  if (!current) return;
  await notices.removeDevice(current.endpoint);
  await current.unsubscribe();
}

/**
 * Tell the server about this browser again if it is on. Browsers change the
 * address now and then, and the server drops one that stopped answering.
 */
export async function keepOn(): Promise<void> {
  if ((await pushStatus()) !== 'on') return;
  const current = await subscription();
  if (current) await notices.addDevice(current.toJSON());
}
