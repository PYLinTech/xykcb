import { ApiError, type APIResponse } from './types';

const DEFAULT_API_BASE_URL = 'https://xykcb-server.pylin.cn';
const DEFAULT_TIMEOUT_MS = 30_000;

interface ApiAuthHooks {
  getToken: () => string | null;
  getCredential?: () => string | null;
  getAccountKey?: () => string;
  onSessionRefreshed?: (sessionToken: string, expiresAt: number, accountKey: string) => void;
  refreshSession: (triggerError?: ApiError) => Promise<string>;
}

let authHooks: ApiAuthHooks = {
  getToken: () => null,
  refreshSession: () => Promise.reject(new ApiError(401, 'SESSION_EXPIRED', 'Session expired')),
};

let refreshPromise: Promise<string> | null = null;
let refreshAccountKey: string | null = null;

export function configureApiAuthHooks(hooks: ApiAuthHooks): void {
  authHooks = hooks;
}

function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (import.meta.env.DEV && String(import.meta.env.VITE_DEV_PROXY_TARGET || '').trim()) {
    return '';
  }
  return DEFAULT_API_BASE_URL;
}

interface ApiRequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, string | number | undefined | null>;
  body?: unknown;
  auth?: boolean;
  overrideToken?: string;
  overrideCredential?: string;
  onSessionRefreshed?: (sessionToken: string, expiresAt: number) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | undefined | null>
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = `${getApiBaseUrl()}${normalizedPath}`;
  if (!query) return base;

  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val === undefined || val === null) continue;
    const str = String(val).trim();
    if (str !== '') {
      params.set(key, str);
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function runSingleFlightRefresh(
  usedToken: string | null,
  requestAccountKey: string,
  triggerError?: ApiError
): Promise<string> {
  if (requestAccountKey && (authHooks.getAccountKey?.() ?? '') !== requestAccountKey) {
    throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
  }
  const latest = authHooks.getToken();
  if (latest && latest !== usedToken) {
    return latest;
  }
  if (!refreshPromise || refreshAccountKey !== requestAccountKey) {
    const activeRefresh = authHooks.refreshSession(triggerError).finally(() => {
      if (refreshPromise === activeRefresh) {
        refreshPromise = null;
        refreshAccountKey = null;
      }
    });
    refreshAccountKey = requestAccountKey;
    refreshPromise = activeRefresh;
  }
  const nextToken = await refreshPromise;
  if (requestAccountKey && (authHooks.getAccountKey?.() ?? '') !== requestAccountKey) {
    throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
  }
  return nextToken;
}

async function executeRequest<T>(
  path: string,
  options: ApiRequestOptions,
  retried: boolean
): Promise<T> {
  if (options.signal?.aborted) {
    throw new ApiError(0, 'REQUEST_ABORTED', 'Request canceled');
  }

  const method = options.method ?? 'GET';
  const requireAuth = options.auth !== false;
  const overrideToken = options.overrideToken?.trim() || '';
  const overrideCredential = options.overrideCredential?.trim() || '';
  const isOverride = Boolean(overrideToken || overrideCredential);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildUrl(path, options.query);
  const requestAccountKey = requireAuth && !isOverride ? (authHooks.getAccountKey?.() ?? '') : '';

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  let usedToken: string | null = null;
  let usedCredential = '';
  if (requireAuth) {
    if (isOverride) {
      usedToken = overrideToken || null;
      usedCredential = overrideCredential;
    } else {
      usedToken = authHooks.getToken();
      usedCredential = authHooks.getCredential?.()?.trim() || '';
    }
    if (usedToken) {
      headers.Authorization = `Bearer ${usedToken}`;
    }
    if (usedCredential) {
      headers['X-XYKCB-Credential'] = usedCredential;
    }
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  let timedOut = false;
  let abortedExternally = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  let response: Response;
  let rawText = '';
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    rawText = await response.text();
  } catch (err) {
    if (abortedExternally) {
      throw new ApiError(0, 'REQUEST_ABORTED', 'Request canceled');
    }
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      throw new ApiError(0, 'UPSTREAM_TIMEOUT', 'Request timed out');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Network request failed');
  } finally {
    globalThis.clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }

  let parsed: APIResponse<T> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as APIResponse<T>;
    } catch {
      parsed = null;
    }
  }

  const refreshedToken = response.headers?.get('X-XYKCB-Session-Token')?.trim() || '';
  if (refreshedToken) {
    const rawExp = Number(response.headers?.get('X-XYKCB-Session-Expires-At') || 0);
    const refreshedExp = Number.isFinite(rawExp) ? rawExp : 0;
    if (isOverride) {
      options.onSessionRefreshed?.(refreshedToken, refreshedExp);
    } else {
      authHooks.onSessionRefreshed?.(refreshedToken, refreshedExp, requestAccountKey);
    }
  }

  if (!response.ok || !parsed || parsed.code !== 'OK') {
    const code = parsed?.code || (response.status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST');
    const message = parsed?.message || response.statusText || 'Request failed';
    const apiErr = new ApiError(response.status, code, message, parsed?.data);

    const isBadCredential =
      apiErr.status === 400 &&
      apiErr.code === 'BAD_REQUEST' &&
      /credential/i.test(apiErr.message);

    const shouldRefresh =
      requireAuth &&
      !isOverride &&
      !retried &&
      (apiErr.status === 401 ||
        apiErr.status === 428 ||
        isBadCredential ||
        apiErr.code === 'SESSION_EXPIRED' ||
        apiErr.code === 'UNAUTHORIZED' ||
        apiErr.code === 'CREDENTIAL_KEY_EXPIRED' ||
        apiErr.code === 'INVALID_CREDENTIALS' ||
        apiErr.code === 'CAPTCHA_REQUIRED' ||
        apiErr.code === 'INVALID_CAPTCHA');

    if (shouldRefresh) {
      const currentAccountKey = authHooks.getAccountKey?.() ?? '';
      if (requestAccountKey && currentAccountKey !== requestAccountKey) {
        throw new ApiError(401, 'SESSION_EXPIRED', 'Account switched');
      }
      const sig = options.signal;
      if (sig?.aborted) {
        throw new ApiError(0, 'REQUEST_ABORTED', 'Request canceled');
      }
      const refreshTask = runSingleFlightRefresh(usedToken, requestAccountKey, apiErr);
      if (sig) {
        refreshTask.catch(() => undefined);
        let onSigAbort: (() => void) | null = null;
        try {
          await Promise.race([
            refreshTask,
            new Promise<never>((_, reject) => {
              onSigAbort = () => reject(new ApiError(0, 'REQUEST_ABORTED', 'Request canceled'));
              sig.addEventListener('abort', onSigAbort, { once: true });
            }),
          ]);
        } finally {
          if (onSigAbort) sig.removeEventListener('abort', onSigAbort);
        }
      } else {
        await refreshTask;
      }
      return executeRequest<T>(path, options, true);
    }

    throw apiErr;
  }

  return parsed.data as T;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  return executeRequest<T>(path, options, false);
}
