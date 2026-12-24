// API Client - handles all HTTP requests from the browser.
//
// The browser only ever calls same-origin /api/*. A route handler in this app
// (src/app/api/[...path]/route.ts) passes each call on to the backend, which
// is never exposed outside the Docker network.

export class APIError extends Error {
  constructor(
    message: string,
    public statusCode?: number
  ) {
    super(message);
    this.name = 'APIError';
  }
}

export interface RequestConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path on the backend, starting with "/". */
  path: string;
  /** An object is sent as JSON, a recording as it is. */
  body?: object;
}

class APIClient {
  /** Make an API request and return what is inside the { data } wrapper. */
  async request<T>(config: RequestConfig): Promise<T> {
    const { method = 'GET', path, body } = config;

    const headers: Record<string, string> = {
      // The backend refuses changes without this. Another website's form or
      // image tag cannot send a custom header, which rules out cross-site requests.
      'X-Dayloop': '1',
    };
    const file = body instanceof Blob;
    if (body) headers['Content-Type'] = file ? body.type : 'application/json';

    const response = await fetch(`/api${path}`, {
      method,
      headers,
      body: file ? body : body ? JSON.stringify(body) : undefined,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      // The session has ended, here or from another browser. The server has
      // already dropped the cookie; go and sign in again, with a full page
      // load so nothing of the old session stays on screen.
      if (response.status === 401 && window.location.pathname !== '/signin') {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/signin');
      }
      throw new APIError(
        data.error?.message || `The server answered ${response.status}.`,
        response.status
      );
    }

    return data.data as T;
  }
}

// Export singleton instance
export const apiClient = new APIClient();
