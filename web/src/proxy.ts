import { NextRequest, NextResponse } from 'next/server';
import { isSecure, readSession } from '@/lib/session';

// Runs in front of every page and route (Next 16's name for middleware).
//
// It sends a visitor with no session cookie to /signin. That is only for a
// tidy redirect: a cookie's being there says nothing about whether it is
// good. The real gate is the backend, which checks the session on every call.

/** Reachable signed out: signing in, the API (the backend answers 401), and what a browser fetches by itself. */
const OPEN = new Set([
  '/signin',
  '/not-invited',
  '/robots.txt',
  '/manifest.webmanifest',
  '/sw.js',
  '/icon.svg',
  '/icon-180.png',
  '/icon-512.png',
]);

export const isOpen = (pathname: string): boolean =>
  OPEN.has(pathname) || /^\/(api|oauth)(\/|$)/.test(pathname);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let response: NextResponse;
  if (isOpen(pathname) || readSession(request.cookies)) {
    response = NextResponse.next();
  } else {
    const signin = request.nextUrl.clone();
    signin.pathname = '/signin';
    signin.search = '';
    response = NextResponse.redirect(signin);
  }
  // Decided here and not in next.config.ts, because BASE_URL is a setting of
  // the running container and is not known when the app is built.
  if (isSecure()) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000'
    );
  }
  return response;
}

export const config = {
  // Everything but the build's own static files.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
