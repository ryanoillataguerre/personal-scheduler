import { describe, expect, test } from 'vitest';
import { keyBytes, statusOf, type Browser } from './push';

const browser: Browser = {
  secure: true, worker: true, push: true, apple: false, standalone: false,
  permission: 'default', subscribed: false,
};

describe('statusOf', () => {
  const is = (over: Partial<Browser>) => statusOf({ ...browser, ...over });
  test('on only when allowed and subscribed', () => {
    expect(is({})).toBe('off');
    expect(is({ permission: 'granted' })).toBe('off');
    expect(is({ permission: 'granted', subscribed: true })).toBe('on');
    expect(is({ permission: 'denied', subscribed: true })).toBe('blocked');
  });
  test('says what stands in the way', () => {
    expect(is({ secure: false })).toBe('insecure');
    expect(is({ push: false })).toBe('unsupported');
    // Safari on an iPhone has them only once the app is on the Home Screen.
    expect(is({ push: false, permission: null, apple: true })).toBe('install');
    expect(is({ push: false, permission: null, apple: true, standalone: true })).toBe('unsupported');
  });
});

test('keyBytes reads the server key, which has no padding', () => {
  expect([...keyBytes('-_8B')]).toEqual([251, 255, 1]);
  expect([...keyBytes('AQI')]).toEqual([1, 2]);
});
