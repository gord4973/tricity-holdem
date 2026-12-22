import { useEffect, useRef } from 'react'
import { mountYoutubeSamplerHost, prepareYoutubeSampler } from '../lib/youtubePlayer'

export function YoutubeSamplerHost() {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    mountYoutubeSamplerHost(hostRef.current)
    void prepareYoutubeSampler().catch(() => undefined)
    return () => mountYoutubeSamplerHost(null)
  }, [])

  return (
    <div className="yt-sampler-host" aria-hidden="true">
      <div ref={hostRef} data-testid="youtube-sampler-host" />
    </div>
  )
}
