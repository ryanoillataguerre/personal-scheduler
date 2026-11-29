import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, ServerAPIError } from '@/lib/api-server';

// Google sign-in. The OAuth client registered with Google sends people back
// to BASE_URL/oauth/callback, so these two addresses are served here and
// passed on to the backend's /google/oauth/*.
//
//   /oauth/start     → the backend redirects to Google
//   /oauth/callback  → the backend finishes the sign-in and redirects to /settings

type Context = { params: Promise<{ action: string }> };

const text = (message: string, status: number) =>
  new NextResponse(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });

export async function GET(request: NextRequest, { params }: Context) {
  const { action } = await params;
  if (action !== 'start' && action !== 'callback') {
    return text('Not found.', 404);
  }

  let response: Response;
  try {
    response = await backendFetch({
      path: `/google/oauth/${action}`,
      search: request.nextUrl.search,
    });
  } catch (error) {
    const message =
      error instanceof ServerAPIError ? error.message : 'Something went wrong.';
    return text(message, 502);
  }

  // Hand the backend's redirect to the browser as it is. A relative one
  // ("/settings") is then resolved against the address the person is using.
  const location = response.headers.get('location');
  if (location && response.status >= 300 && response.status < 400) {
    return new NextResponse(null, {
      status: 302,
      headers: { Location: location },
    });
  }

  // Anything else is an error. This is a page someone is looking at, so show
  // the message itself and not the JSON around it.
  const body = await response.json().catch(() => null);
  return text(
    body?.error?.message ?? `The server answered ${response.status}.`,
    response.ok ? 502 : response.status
  );
}
