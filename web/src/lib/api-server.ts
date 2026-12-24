// Server-side API client for Next.js route handlers.
// This is used by route handlers to call the backend, NOT for client-side use.

import { readSession } from './session';

/**
 * Where the backend answers. Read on every call, not when this file loads, so
 * the address is a runtime setting of the container and not baked into the build.
 */
const apiBaseUrl = () =>
  (process.env.API_URL || 'http://localhost:8080').replace(/\/$/, '');

export class ServerAPIError extends Error {
  constructor(
    message: string,
    public statusCode: number = 500,
    public errorName: string = 'InternalError',
    public details?: unknown
  ) {
    super(message);
    this.name = 'ServerAPIError';
  }
}

interface ServerRequestConfig {
  method?: string;
  /** Path on the backend, starting with "/". */
  path: string;
  /** Query string, including the "?". */
  search?: string;
  /** The request body, already serialized. */
  body?: string | ArrayBuffer;
  /** Headers to pass on. Only the ones named here reach the backend. */
  headers?: Record<string, string | null>;
}

/** What identifies the caller of a request: `NextRequest` has both. */
interface Incoming {
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
}

/**
 * The visitor's address, for the backend's rate limits.
 *
 * The proxy in front of this app (Traefik or Caddy under Coolify) adds the
 * address it accepted the connection from to the end of X-Forwarded-For.
 * Anything before that was sent by the visitor and could be made up, so only
 * the last entry is used. With no proxy, Next fills the header in itself.
 */
export const visitorAddress = (headers: Incoming['headers']): string | null => {
  const forwarded = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return forwarded.at(-1) ?? headers.get('x-real-ip');
};

/**
 * The headers that tell the backend who is asking: the session token from
 * the cookie, as a bearer token, and the visitor's address. The backend
 * believes the address only because nothing but this app can reach it.
 */
export const callerHeaders = (
  request: Incoming
): Record<string, string | null> => {
  const token = readSession(request.cookies);
  return {
    Authorization: token ? `Bearer ${token}` : null,
    'X-Dayloop-Client': visitorAddress(request.headers),
  };
};

/** Call the backend and hand back its response as it is. Redirects are not followed. */
export async function backendFetch(
  config: ServerRequestConfig
): Promise<Response> {
  const { method = 'GET', path, search = '', body, headers = {} } = config;
  const passed: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value) passed[name] = value;
  }
  try {
    return await fetch(`${apiBaseUrl()}${path}${search}`, {
      method,
      headers: passed,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    throw new ServerAPIError(
      "The Dayloop server isn't answering.",
      502,
      'BadGatewayError'
    );
  }
}

/**
 * Call the backend and return what is inside its { data } wrapper. A failure
 * is thrown as a ServerAPIError carrying the backend's own message and status.
 */
export async function serverRequest<T>(config: ServerRequestConfig): Promise<T> {
  const response = await backendFetch(config);

  if (!response.ok) {
    let errorMessage = `The server answered ${response.status}.`;
    let errorName = 'InternalError';
    let details: unknown;
    try {
      const errorData = await response.json();
      if (errorData.error?.message) {
        errorMessage = errorData.error.message;
        errorName = errorData.error.name ?? errorName;
        details = errorData.error.details;
      }
    } catch {
      // Ignore JSON parse errors
    }
    throw new ServerAPIError(errorMessage, response.status, errorName, details);
  }

  const data = await response.json();

  // Handle wrapped responses
  if (data.data !== undefined) {
    return data.data as T;
  }

  return data as T;
}
