import type { ApiProxyRequest, ApiProxyResponse } from './types';

function normalizeBaseUrl(raw: string): string {
  return String(raw || 'http://localhost:3000').trim().replace(/\/+$/, '');
}

const BACKEND_TIMEOUT_MS = 45000;

export async function proxyBackendApi<T = unknown>(
  baseUrl: string,
  req: ApiProxyRequest,
): Promise<ApiProxyResponse<T>> {
  const cleanPath = req.path.startsWith('/') ? req.path : `/${req.path}`;
  const url = `${normalizeBaseUrl(baseUrl)}${cleanPath}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (req.token) {
    headers.Authorization = `Bearer ${req.token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BACKEND_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: req.method || 'GET',
      headers,
      body:
        req.body !== undefined && req.method && req.method !== 'GET'
          ? JSON.stringify(req.body)
          : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const data =
      response.status === 204
        ? (null as unknown as T)
        : contentType.includes('application/json')
          ? ((await response.json()) as T)
          : ((await response.text()) as unknown as T);

    if (!response.ok) {
      const errMsg =
        data && typeof data === 'object' && 'error' in data
          ? String((data as Record<string, unknown>).error)
          : `Request failed (${response.status})`;
      return { ok: false, status: response.status, data, error: errMsg };
    }

    return { ok: true, status: response.status, data };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null as unknown as T,
      error: isTimeout
        ? `Request timed out after ${Math.round(BACKEND_TIMEOUT_MS / 1000)}s`
        : err instanceof Error
          ? err.message
          : 'Network error connecting to backend',
    };
  } finally {
    clearTimeout(timer);
  }
}
