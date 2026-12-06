import { NextRequest, NextResponse } from 'next/server';
import {
  callerHeaders,
  serverRequest,
  ServerAPIError,
} from '@/lib/api-server';
import { isProvider } from '@/lib/providers';
import { clearSession, readSession, setSession } from '@/lib/session';

// The browser only ever calls same-origin /api/*. This one handler passes
// every such call on to the backend, which is not reachable from outside the
// Docker network. /api/tasks/123 here is /tasks/123 there.
//
// The session token lives in an HttpOnly cookie. It is added here as a
// bearer token; whether it is any good is for the backend to say.

type Context = { params: Promise<{ path: string[] }> };

const failure = (
  status: number,
  name: string,
  message: string,
  details?: unknown
) => NextResponse.json({ error: { name, message, details } }, { status });

async function forward(request: NextRequest, { params }: Context) {
  const { path } = await params;
  // A "." or ".." part would be resolved by fetch, and could lead to a path
  // that the checks below never saw. No backend path has one.
  if (path.some((part) => part === '.' || part === '..')) {
    return failure(404, 'NotFoundError', 'Nothing here.');
  }
  // Signing in goes through /oauth/*, which checks the `state` cookie and
  // sets the session cookie. The backend's own sign-in routes are not for
  // the browser.
  // Compared in lower case: the backend matches paths whatever their case.
  const [first, second] = path.map((part) => part.toLowerCase());
  if (first === 'auth' && (isProvider(second) || second === 'providers')) {
    return failure(404, 'NotFoundError', 'Nothing here.');
  }
  try {
    const data = await serverRequest<unknown>({
      method: request.method,
      // Each part is encoded again, so nothing in the address can lead
      // anywhere but a path on the backend.
      path: `/${path.map(encodeURIComponent).join('/')}`,
      search: request.nextUrl.search,
      body: await request.text(),
      headers: {
        'Content-Type': request.headers.get('content-type'),
        // Passed on only when the browser sent it. The backend refuses changes
        // without it, which is what stops another website from making them.
        // Adding it here would undo that.
        'X-Dayloop': request.headers.get('x-dayloop'),
        ...callerHeaders(request),
      },
    });
    const response = NextResponse.json(
      { data },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    // The backend gives a session in use more time. Give the cookie the same,
    // on the one call the app makes every minute. Not on the others: an
    // answer to a call that ended the session, or one that arrives after
    // signing out, must not put the old token back.
    const token = readSession(request.cookies);
    if (token && request.method === 'GET' && first === 'state') {
      setSession(response, token);
    }
    return response;
  } catch (error) {
    if (error instanceof ServerAPIError) {
      const response = failure(
        error.statusCode,
        error.errorName,
        error.message,
        error.details
      );
      // The session has ended or never was. Drop the cookie, so the next
      // page load goes straight to /signin.
      if (error.statusCode === 401) clearSession(response);
      return response;
    }
    return failure(500, 'InternalError', 'Internal server error');
  }
}

export {
  forward as GET,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
};
