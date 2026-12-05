// HTTP helpers for Vercel Web-standard handlers.

export function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/** Error response. `message` must be safe to show to users (no secrets). */
export function fail(status, code, message, extra = {}) {
  return json(status, { error: { code, message, ...extra } });
}

export function methodNotAllowed() {
  return fail(405, 'method_not_allowed', 'Method not allowed.');
}

/** True when a browser sent an Origin header from another site (state-changing requests only). */
export function badOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

/** Same response with Set-Cookie added. */
export function withCookie(response, cookie) {
  response.headers.append('Set-Cookie', cookie);
  return response;
}

export class HttpError extends Error {
  constructor(response) {
    super('http error');
    this.response = response;
  }
}

/** Reads a JSON object body, rejecting bodies over `maxChars` with 413. */
export async function readJson(request, maxChars) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxChars) throw new HttpError(fail(413, 'too_large', 'The request is too large.'));
  const text = await request.text();
  if (text.length > maxChars) throw new HttpError(fail(413, 'too_large', 'The request is too large.'));
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(fail(400, 'bad_request', 'The request body must be JSON.'));
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(fail(400, 'bad_request', 'The request body must be a JSON object.'));
  }
  return body;
}
