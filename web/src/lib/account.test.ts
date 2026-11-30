import { describe, expect, it } from 'vitest';
import { deviceName } from './account';

describe('deviceName', () => {
  it('names the browser and the device', () => {
    expect(
      deviceName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
      )
    ).toBe('Safari on iPhone');
    expect(
      deviceName(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
      )
    ).toBe('Chrome on Mac');
    expect(
      deviceName(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0'
      )
    ).toBe('Edge on Windows');
    expect(
      deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')
    ).toBe('Firefox on Linux');
    expect(
      deviceName(
        'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
      )
    ).toBe('Chrome on Android');
  });

  it('says what it can when it cannot tell', () => {
    expect(deviceName(null)).toBe('A browser');
    expect(deviceName('curl/8.7.1')).toBe('A browser');
    expect(deviceName('Something (Macintosh)')).toBe('Mac');
  });
});
