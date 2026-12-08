export const API_BASE: string = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
export const TOKEN_KEY = "pickle_auth_token";

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const r = await fetch(API_BASE + path, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as any).error ?? "Something went wrong");
  return data as T;
}
