export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  if (!res.ok) {
    throw new ApiError(publicModeText(res.status, body) ?? `HTTP ${res.status} ${path}`, res.status, body);
  }
  return body as T;
}

const PUBLIC_MODE_FALLBACK = 'This feature is disabled on the public site. Run the workbench locally to use it.';

function publicModeText(status: number, body: unknown): string | null {
  if (status !== 403 || !body || typeof body !== 'object') return null;
  const b = body as { error?: unknown; message?: unknown };
  if (b.error !== 'disabled_in_public_mode') return null;
  return typeof b.message === 'string' && b.message ? b.message : PUBLIC_MODE_FALLBACK;
}

/** Server message when a tool is disabled in public mode, otherwise the page's own fallback text. */
export function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return publicModeText(err.status, err.body) ?? fallback;
  return fallback;
}

export function catalogPath(path: string): string {
  return `/catalog${path}`;
}

export function dataPath(path: string): string {
  return `/data${path}`;
}
