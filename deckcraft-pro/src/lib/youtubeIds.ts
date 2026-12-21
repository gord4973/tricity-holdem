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
    const response = await fetch(`/api/club/youtube-search?q=${encodeURIComponent(query)}&original=1`)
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
  const best = videoIdFromUnknown(row.best)
  if (best) return best
  const direct = videoIdFromUnknown(row)
  if (direct) return direct
  for (const list of [row.results, row.items]) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const id = videoIdFromUnknown(item)
      if (id) return id
    }
  }
  return ''
}

function videoIdFromUnknown(value: unknown) {
  if (typeof value === 'string') return VIDEO_ID.test(value) ? value : ''
  if (!value || typeof value !== 'object') return ''
  const row = value as Record<string, unknown>
  for (const key of ['videoId', 'video_id', 'id']) {
    const nested = row[key]
    if (typeof nested === 'string' && VIDEO_ID.test(nested)) return nested
    if (nested && typeof nested === 'object') {
      const id = String((nested as Record<string, unknown>).videoId || '')
      if (VIDEO_ID.test(id)) return id
    }
  }
  return ''
}
