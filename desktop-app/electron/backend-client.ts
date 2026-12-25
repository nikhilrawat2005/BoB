import type { ApiProxyRequest, ApiProxyResponse } from './types';

function normalizeBaseUrl(raw: string): string {
  return String(raw || 'http://localhost:3000').trim().replace(/\/+$/, '');
}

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

  try {
    const response = await fetch(url, {
      method: req.method || 'GET',
      headers,
      body:
        req.body !== undefined && req.method && req.method !== 'GET'
          ? JSON.stringify(req.body)
          : undefined,
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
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
    return {
      ok: false,
      status: 0,
      data: null as unknown as T,
      error: err instanceof Error ? err.message : 'Network error connecting to backend',
    };
  }
}
