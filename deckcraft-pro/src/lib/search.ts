/** Split a search box into lowercase words. Extra spaces are ignored. */
export function searchTokens(query: string) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/** True when every token appears somewhere in the searchable text, in any order. */
export function matchesSearch(haystack: string, tokens: string[]) {
  if (!tokens.length) return true
  const text = haystack.toLowerCase()
  for (const token of tokens) {
    if (!text.includes(token)) return false
  }
  return true
}

export function trackSearchText(track: {
  title?: string
  artist?: string
  album?: string
  key?: string | null
  relPath?: string
  genre?: string
  decade?: string
  year?: number | null
}) {
  const path = track.relPath || ''
  const filename = path.split('/').filter(Boolean).pop() || ''
  return `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${track.key || ''} ${track.genre || ''} ${track.decade || ''} ${track.year || ''} ${path} ${filename}`
}
