import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, callerHeaders } from '@/lib/api-server';
import { clearSession } from '@/lib/session';

// Sign out of this browser: end the session on the backend, and drop the
// cookie. A POST with the X-Dayloop header, like every other change, so
// another website cannot sign someone out.
export async function POST(request: NextRequest) {
  if (request.headers.get('x-dayloop') !== '1') {
    return NextResponse.json(
      { error: { name: 'ForbiddenError', message: 'Missing X-Dayloop header.' } },
      { status: 403 }
    );
  }
  try {
    await backendFetch({
      method: 'POST',
      path: '/auth/signout',
      headers: { 'X-Dayloop': '1', ...callerHeaders(request) },
    });
  } catch {
    // The cookie goes whether or not the backend could be told.
  }
  const response = NextResponse.json(
    { data: { ok: true } },
    { headers: { 'Cache-Control': 'no-store' } }
  );
  clearSession(response);
  return response;
}
