const BASE = '';

export async function api<T = any>(path: string, options?: RequestInit): Promise<T> {
  const r = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.error ?? `HTTP ${r.status}`);
  return data as T;
}

export const post = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
