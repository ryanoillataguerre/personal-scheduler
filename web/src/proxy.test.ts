import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { isOpen, proxy } from './proxy';

const before = process.env.BASE_URL;
afterEach(() => {
  if (before === undefined) delete process.env.BASE_URL;
  else process.env.BASE_URL = before;
});

const visit = (path: string, cookie?: string) =>
  proxy(
    new NextRequest(`http://dayloop.test${path}`, {
      headers: cookie ? { cookie } : {},
    })
  );

describe('proxy', () => {
  it('sends a page request without a session cookie to /signin', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    for (const path of ['/', '/tasks', '/habits', '/hours', '/settings?tab=1', '/anything/else']) {
      const response = visit(path);
      expect(response.status, path).toBe(307);
      expect(response.headers.get('location'), path).toBe(
        'http://dayloop.test/signin'
      );
    }
  });

  it('lets a request with a session cookie through', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    const response = visit('/tasks', 'dayloop_session=abc');
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('wants the cookie by the name in use', () => {
    process.env.BASE_URL = 'https://dayloop.example';
    expect(visit('/', 'dayloop_session=abc').status).toBe(307);
    expect(visit('/', '__Host-dayloop_session=abc').status).toBe(200);
  });

  it('leaves sign-in, the API and what browsers fetch on their own alone', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    for (const path of [
      '/signin',
      '/not-invited',
      '/oauth/start',
      '/oauth/callback',
      '/api/state',
      '/api/health',
      '/robots.txt',
      '/manifest.webmanifest',
      '/icon.svg',
      '/icon-180.png',
    ]) {
      expect(isOpen(path), path).toBe(true);
      expect(visit(path).status, path).toBe(200);
    }
    // Not fooled by a page whose name merely starts the same way.
    for (const path of ['/apiary', '/oauthx', '/signin/extra', '/settings']) {
      expect(isOpen(path), path).toBe(false);
    }
  });

  it('adds Strict-Transport-Security only when served over https', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    expect(visit('/signin').headers.get('strict-transport-security')).toBeNull();
    process.env.BASE_URL = 'https://dayloop.example';
    expect(visit('/signin').headers.get('strict-transport-security')).toBe(
      'max-age=31536000'
    );
    expect(visit('/').headers.get('strict-transport-security')).toBe(
      'max-age=31536000'
    );
  });
});
