import { NextRequest, NextResponse } from 'next/server';
import { serverRequest, ServerAPIError } from '@/lib/api-server';

// The browser only ever calls same-origin /api/*. This one handler passes
// every such call on to the backend, which is not reachable from outside the
// Docker network. /api/tasks/123 here is /tasks/123 there.

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: NextRequest, { params }: Context) {
  const { path } = await params;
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
      },
    });
    return NextResponse.json(
      { data },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof ServerAPIError) {
      return NextResponse.json(
        {
          error: {
            name: error.errorName,
            message: error.message,
            details: error.details,
          },
        },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: { name: 'InternalError', message: 'Internal server error' } },
      { status: 500 }
    );
  }
}

export {
  forward as GET,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
};
