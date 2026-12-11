const configuredOrigin = (import.meta.env.VITE_API_ORIGIN ?? "").trim().replace(/\/$/, "");

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return configuredOrigin ? `${configuredOrigin}/${path.replace(/^\/+/, "")}` : path;
}

export const apiOrigin = configuredOrigin;