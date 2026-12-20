import type { TrackSource } from '../audio/types'

export type CloudLink = {
  url: string
  source: TrackSource
  note: string
}

export function safeHttpUrl(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.toString()
  } catch {
    return null
  }
}

export function normalizeCloudUrl(input: string): CloudLink | null {
  const raw = safeHttpUrl(input)
  if (!raw) return null
  const url = new URL(raw)
  const host = url.hostname.toLowerCase()

  if (host.includes('drive.google.com') || host.includes('docs.google.com')) {
    const file = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)
    const id = file?.[1] || url.searchParams.get('id')
    if (!id) {
      return {
        url: raw,
        source: 'google-drive',
        note: 'This Google Drive link has no file id. Open it, choose Share, and paste the file link.',
      }
    }
    return {
      url: `https://drive.google.com/uc?export=download&id=${id}`,
      source: 'google-drive',
      note: 'Drive links are stored and normalized. Browsers often block the download (CORS). If playback fails, open the link or import the file from the Files app, where Google Drive appears directly.',
    }
  }

  if (host.includes('1drv.ms') || host.includes('onedrive.live.com') || host.includes('sharepoint.com')) {
    if (!url.searchParams.has('download')) url.searchParams.set('download', '1')
    return {
      url: url.toString(),
      source: 'onedrive',
      note: 'OneDrive share links are stored with a download flag. If the browser cannot decode them, use Open Link or import through Files → OneDrive.',
    }
  }

  return {
    url: raw,
    source: 'url',
    note: 'Direct audio URLs must allow cross-origin playback. If the host blocks CORS, download the file and import it.',
  }
}
