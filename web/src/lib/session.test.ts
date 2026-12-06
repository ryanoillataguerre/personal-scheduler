import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  clearSession,
  cookieOptions,
  oauthCookieName,
  readOAuthFlow,
  readSession,
  sessionCookieName,
  setOAuthFlow,
  setSession,
} from './session';

const before = process.env.BASE_URL;
afterEach(() => {
  if (before === undefined) delete process.env.BASE_URL;
  else process.env.BASE_URL = before;
});

const requestWith = (cookie: string) =>
  new NextRequest('http://dayloop.test/', { headers: { cookie } });

describe('session cookies', () => {
  it('are HttpOnly, Secure and __Host- over https', () => {
    process.env.BASE_URL = 'https://dayloop.example';
    expect(sessionCookieName()).toBe('__Host-dayloop_session');
    expect(oauthCookieName()).toBe('__Host-dayloop_oauth');
    const response = NextResponse.json({});
    setSession(response, 'tok');
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toContain('__Host-dayloop_session=tok');
    expect(header).toContain('Path=/');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header.toLowerCase()).toContain('samesite=lax');
    expect(header).toContain(`Max-Age=${30 * 86_400}`);
    // __Host- cookies may not name a domain.
    expect(header.toLowerCase()).not.toContain('domain=');
  });

  it('drop the prefix and Secure over plain http in development', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    expect(sessionCookieName()).toBe('dayloop_session');
    expect(cookieOptions(60)).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60,
    });
    delete process.env.BASE_URL;
    expect(sessionCookieName()).toBe('dayloop_session');
  });

  it('are read back by the name in use, and cleared by expiring them', () => {
    process.env.BASE_URL = 'https://dayloop.example';
    expect(readSession(requestWith('__Host-dayloop_session=abc').cookies)).toBe(
      'abc'
    );
    // A cookie under the development name is not a session over https.
    expect(readSession(requestWith('dayloop_session=abc').cookies)).toBeNull();
    expect(readSession(requestWith('other=1').cookies)).toBeNull();

    const response = NextResponse.json({});
    clearSession(response);
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toContain('__Host-dayloop_session=;');
    expect(header).toContain('Max-Age=0');
  });
});

describe('the sign-in cookie', () => {
  it('carries the state and how the sign-in was started', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    const response = NextResponse.json({});
    const flow = {
      state: 'abc123',
      provider: 'microsoft' as const,
      connect: true,
      consent: true,
    };
    setOAuthFlow(response, flow);
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toContain('Max-Age=600');
    expect(header).toContain('HttpOnly');
    const value = header.split(';')[0].split('=').slice(1).join('=');
    expect(
      readOAuthFlow(requestWith(`dayloop_oauth=${value}`).cookies)
    ).toEqual(flow);
  });

  it('reads as nothing when it is missing or not what was set', () => {
    process.env.BASE_URL = 'http://localhost:3000';
    const read = (value: string) =>
      readOAuthFlow(
        requestWith(`dayloop_oauth=${encodeURIComponent(value)}`).cookies
      );
    expect(readOAuthFlow(requestWith('other=1').cookies)).toBeNull();
    expect(read('not json')).toBeNull();
    expect(read('null')).toBeNull();
    expect(read('{"state":""}')).toBeNull();
    expect(read('{"state":5}')).toBeNull();
    // One begun before there was a choice, or naming no provider we know, is Google's.
    expect(read('{"state":"s","connect":"yes"}')).toEqual({
      state: 's',
      provider: 'google',
      connect: false,
      consent: false,
    });
    expect(read('{"state":"s","provider":"yahoo"}')?.provider).toBe('google');
  });
});
