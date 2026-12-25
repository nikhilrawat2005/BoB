import { getDesktopIdToken } from './firebaseClient';

export async function apiCall<T = unknown>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {},
) {
  const token = await getDesktopIdToken();
  return window.bobDesktop.apiRequest<T>({
    path,
    method: options.method || 'GET',
    body: options.body,
    token,
  });
}
