const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

export function parseYoutubeVideoId(input: string) {
  const raw = input.trim()
  if (VIDEO_ID.test(raw)) return raw
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] || ''
      return VIDEO_ID.test(id) ? id : ''
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const fromQuery = url.searchParams.get('v') || ''
      if (VIDEO_ID.test(fromQuery)) return fromQuery
      const parts = url.pathname.split('/').filter(Boolean)
      const marker = parts.findIndex((part) => part === 'embed' || part === 'shorts' || part === 'live' || part === 'v')
      const id = marker >= 0 ? parts[marker + 1] || '' : ''
      return VIDEO_ID.test(id) ? id : ''
    }
  } catch {
    return ''
  }
  return ''
}

export function savedYoutubeVideoId(songId: string) {
  const saved = localStorage.getItem(videoKey(songId)) || ''
  return VIDEO_ID.test(saved) ? saved : ''
}

export function saveYoutubeVideoId(songId: string, videoId: string) {
  if (!VIDEO_ID.test(videoId)) throw new Error('That YouTube video id is not valid.')
  localStorage.setItem(videoKey(songId), videoId)
  return videoId
}

export async function resolveYoutubeVideoId(songId: string, query: string) {
  const saved = savedYoutubeVideoId(songId)
  if (saved) return saved
  try {
    const response = await fetch(`/api/club/youtube-search?original=1&q=${encodeURIComponent(query)}`)
    if (!response.ok) return ''
    const data = await response.json() as unknown
    const found = videoIdFromSearch(data)
    if (found) saveYoutubeVideoId(songId, found)
    return found
  } catch {
    return ''
  }
}

function videoKey(songId: string) {
  return `deckcraft-yt-video:${songId}`
}

function videoIdFromSearch(data: unknown) {
  if (!data || typeof data !== 'object') return ''
  const row = data as Record<string, unknown>
  const direct = [row.videoId, row.video_id, row.id].map((value) => String(value || ''))
  for (const value of direct) if (VIDEO_ID.test(value)) return value
  // TriCity Club's /api/club/youtube-search answers { ok, best, results: [{ id, embeddable }] }.
  const best = String(row.best || '')
  if (VIDEO_ID.test(best)) return best
  const items = Array.isArray(row.items) ? row.items : Array.isArray(row.results) ? row.results : []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    const nested = entry.id && typeof entry.id === 'object' ? (entry.id as Record<string, unknown>).videoId : entry.id
    const id = String(nested || entry.videoId || '')
    if (VIDEO_ID.test(id)) return id
  }
  return ''
}
