/**
 * The one thing the hub pages took from core's shared-ui that `@arra/ui` does not lend: `apiUrl`, a path on the backend the
 * Studio is connected to. The host hands the page the same thing as `host.api(path)`; the page gives it here once per render
 * (`useHostApi`), and the api modules call `apiUrl` as they always did.
 */
let current: (path: string) => string = (path) => path;

/** Point `apiUrl` at the host the page was given. Safe to call on every render. */
export function useHostApi(api: (path: string) => string): void {
  current = api;
}

/** `/api/...` on the server this Studio is connected to. */
export function apiUrl(path: string): string {
  return current(path);
}
