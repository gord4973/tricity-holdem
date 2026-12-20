/** Resolve a public file under Vite's base (`/host/dj/` in the TriCity Club embed). */
export function publicAsset(path: string) {
  const base = import.meta.env.BASE_URL || '/'
  return `${base}${path.replace(/^\/+/, '')}`
}
