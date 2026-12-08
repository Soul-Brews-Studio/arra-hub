// How the door answers. Core's routes return plain objects and arra's hooks wrap them (src/middleware/response-format.ts:
// { success, data, ...body } or { success: false, error, ...body }) and set `application/json`. A plugin route is not
// wrapped, so this file does the same wrapping itself, key for key, and a Response from here is what core's was.
// tests/reply.test.ts compares standard() with core's standardizeJsonResponse().
type Json = Record<string, unknown>;

const isPlain = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Response) && !(v instanceof Uint8Array);

/** core's standardizeJsonResponse for the bodies the door sends. */
export function standardBody(body: unknown, status: number): unknown {
  const success = status < 400;
  if (body === undefined || typeof body === 'string' || body instanceof Uint8Array) return body; // core leaves these alone
  if (Array.isArray(body)) return { success, data: body, ...(success ? {} : { error: 'Request failed' }) };
  if (!isPlain(body)) return { success, data: body };
  if (typeof body.success === 'boolean') return body;
  if (!success || typeof body.error === 'string') {
    const error = typeof body.error === 'string' ? body.error : body.error != null ? String(body.error) : typeof body.message === 'string' ? body.message : 'Request failed';
    return { success: false, error, ...body };
  }
  return { success: true, data: body, ...body };
}

export function reply(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(standardBody(body, status)), { status, headers: { 'content-type': 'application/json', ...headers } });
}

/** core's guard.ts denied(): 401 or 403 with { ok: false, error }. */
export const denied = (status: 401 | 403, error: string): Response => reply({ ok: false, error }, status);

/** core's guard.ts failed(): { ok: false, error } with the message of an Error or the string. */
export const failed = (error: unknown, status = 400): Response => reply({ ok: false, error: error instanceof Error ? error.message : String(error) }, status);

/**
 * 422 for a body or query that breaks the schema core's route declared. Core answers { success:false, error:'Unprocessable
 * Entity', code:422, details:{ message, correlationId } } where `message` is TypeBox's long text; here `message` is one line
 * naming the field. Same status, same envelope keys: a client that reads `status` and `error` sees no difference.
 */
export function unprocessable(request: Request, message: string): Response {
  const correlationId = request.headers.get('x-request-id') ?? request.headers.get('x-correlation-id') ?? crypto.randomUUID();
  return new Response(JSON.stringify({ success: false, error: 'Unprocessable Entity', code: 422, details: { message, correlationId } }),
    { status: 422, headers: { 'content-type': 'application/json', 'x-request-id': correlationId, 'x-correlation-id': correlationId } });
}

/** The 500 core's error middleware makes of a route that threw: { success:false, error:'Internal Server Error', code:500, details }. */
export function serverError(request: Request, error: unknown): Response {
  const correlationId = request.headers.get('x-request-id') ?? request.headers.get('x-correlation-id') ?? crypto.randomUUID();
  return new Response(JSON.stringify({ success: false, error: 'Internal Server Error', code: 500, details: { message: error instanceof Error ? error.message : String(error), correlationId } }),
    { status: 500, headers: { 'content-type': 'application/json', 'x-request-id': correlationId, 'x-correlation-id': correlationId } });
}
