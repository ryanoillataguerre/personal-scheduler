// Small pieces of the Account card that are worth testing on their own.

/**
 * What to call a signed-in browser, from its user agent: "Safari on iPhone".
 * A rough reading is enough. It is there so people can tell their own
 * sessions apart.
 */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Macintosh|Mac OS X/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux|CrOS/.test(ua)
              ? 'Linux'
              : null;
  // Order matters: Edge and Chrome both say "Safari", and Edge says "Chrome".
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\/|FxiOS/.test(ua)
      ? 'Firefox'
      : /Chrome\/|CriOS/.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : null;
  if (browser && device) return `${browser} on ${device}`;
  return browser ?? device ?? 'A browser';
}
