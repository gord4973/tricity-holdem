import { useEffect, useMemo, useRef, useState } from 'react'
import { FEATURE_CATALOG, type FeatureHelp } from '../data/featureCatalog'
import { publicAsset } from '../lib/assets'

export function tutorialFeatures() {
  const seen = new Set<string>()
  const topics: FeatureHelp[] = []
  for (const feature of FEATURE_CATALOG) {
    if (seen.has(feature.videoTopicId)) continue
    seen.add(feature.videoTopicId)
    topics.push(feature)
  }
  return topics
}

export function ShowMeModal({
  videoId,
  onClose,
  onChange,
}: {
  videoId: string
  onClose: () => void
  onChange: (videoId: string) => void
}) {
  const topics = useMemo(() => tutorialFeatures(), [])
  const feature = topics.find((item) => item.videoTopicId === videoId) || FEATURE_CATALOG.find((item) => item.videoTopicId === videoId)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [missing, setMissing] = useState(false)
  const [picker, setPicker] = useState(false)
  const src = publicAsset(`manual/videos/${videoId}.mp4`)
  const index = Math.max(0, topics.findIndex((item) => item.videoTopicId === videoId))
  const next = topics[(index + 1) % topics.length]

  useEffect(() => {
    setMissing(false)
    setPicker(false)
  }, [videoId])

  function replay() {
    const video = videoRef.current
    if (!video) return
    video.currentTime = 0
    void video.play()
  }

  return (
    <div className="help-video" data-testid="help-video" role="dialog" aria-label="Show Me video">
      <div className="help-video-card">
        <header>
          <strong>{feature ? `Show Me · ${feature.name}` : 'Show Me'}</strong>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        {missing ? (
          <p data-testid="help-video-fallback">This Show Me clip could not be played. The player is ready for {src}.</p>
        ) : (
          <video
            key={videoId}
            ref={videoRef}
            data-testid="help-video-player"
            src={src}
            controls
            playsInline
            autoPlay
            muted
            loop
            onError={() => setMissing(true)}
          />
        )}
        {feature ? (
          <ol className="help-video-steps" data-testid="help-video-steps">
            {feature.howToUse.map((step) => <li key={step}>{step}</li>)}
          </ol>
        ) : null}
        <div className="help-video-actions">
          <button type="button" data-testid="help-video-replay" onClick={replay}>Replay</button>
          <button type="button" data-testid="help-video-next" onClick={() => onChange(next.videoTopicId)}>Next Tutorial</button>
          <button type="button" data-testid="help-video-all" onClick={() => setPicker((open) => !open)}>All Tutorials</button>
        </div>
        {picker ? (
          <div className="help-video-picker" data-testid="help-video-picker">
            {topics.map((item) => (
              <button
                key={item.videoTopicId}
                type="button"
                className={item.videoTopicId === videoId ? 'on' : ''}
                onClick={() => onChange(item.videoTopicId)}
              >
                {item.calloutNumber}. {item.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
