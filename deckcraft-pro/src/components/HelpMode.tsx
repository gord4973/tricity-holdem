import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FeatureHelp } from '../data/featureCatalog'
import { featureForHelpTarget, resolveHelpHost } from '../lib/helpTargets'
import { useEngineRevision } from '../hooks'
import { ShowMeModal } from './ShowMeModal'

type Dot = { key: string; target: string; x: number; y: number }

type OpenHelp = {
  feature: FeatureHelp
  target: string
  anchor: DOMRect
}

export function HelpMode({
  on,
  onReadManual,
}: {
  on: boolean
  onReadManual: (sectionId: string) => void
}) {
  useEngineRevision()
  const [dots, setDots] = useState<Dot[]>([])
  const [bannerStyle, setBannerStyle] = useState({ left: 12, top: 48, width: 280 })
  const [open, setOpen] = useState<OpenHelp | null>(null)
  const [videoId, setVideoId] = useState('')
  const cardRef = useRef<HTMLDivElement>(null)
  const [cardPos, setCardPos] = useState({ left: 12, top: 12 })

  useEffect(() => {
    if (!on) {
      setDots([])
      setOpen(null)
      setVideoId('')
      document.querySelectorAll('.help-lit').forEach((node) => node.classList.remove('help-lit'))
      return
    }

    const place = () => {
      const next: Dot[] = []
      document.querySelectorAll<HTMLElement>('[data-help]').forEach((node, index) => {
        const target = node.dataset.help || ''
        if (!featureForHelpTarget(target)) return
        const rect = node.getBoundingClientRect()
        if (rect.width < 4 || rect.height < 4) return
        if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) return
        next.push({
          key: `${target}-${index}`,
          target,
          x: Math.min(window.innerWidth - 10, Math.max(10, rect.right - 2)),
          y: Math.min(window.innerHeight - 10, Math.max(10, rect.top + 2)),
        })
      })
      setDots(next)
      const center = document.querySelector('.center')?.getBoundingClientRect()
      if (center && center.width > 40) {
        const nextBanner = {
          left: center.left + 4,
          top: center.top + 4,
          width: Math.max(140, center.width - 8),
        }
        setBannerStyle((current) => (
          current.left === nextBanner.left && current.top === nextBanner.top && current.width === nextBanner.width
            ? current
            : nextBanner
        ))
      }
    }

    const openFrom = (target: string, node: Element | null) => {
      const feature = featureForHelpTarget(target)
      if (!feature || !node) return
      document.querySelectorAll('.help-lit').forEach((item) => item.classList.remove('help-lit'))
      node.classList.add('help-lit')
      setOpen({ feature, target, anchor: node.getBoundingClientRect() })
    }

    const blockKeys = (event: KeyboardEvent) => {
      if (event.code === 'Escape') return
      const node = event.target instanceof Element ? event.target : null
      if (node?.closest('input, textarea, select, [contenteditable="true"]')) return
      event.preventDefault()
      event.stopPropagation()
    }

    const intercept = (event: Event) => {
      const node = event.target instanceof Element ? event.target : null
      if (!node) return
      if (node.closest('.help-card, .help-video, [data-help-ui]')) return
      const dot = node.closest('[data-help-dot]')
      const resolved = dot
        ? (() => {
            const target = dot.getAttribute('data-help-dot') || ''
            const feature = featureForHelpTarget(target)
            const host = document.querySelector(`[data-help="${CSS.escape(target)}"]`)
            return feature && host ? { target, feature, host } : null
          })()
        : resolveHelpHost(node)
      const control = node.closest('button, [role="slider"], canvas, select, input, .knob, .fader, [data-help], [data-help-dot]')
      if (!resolved && !control) return
      if (!resolved && !node.closest('.console, .topbar, .drawer, .overlay, .sheet')) return
      event.preventDefault()
      event.stopPropagation()
      if ('stopImmediatePropagation' in event) event.stopImmediatePropagation()
      if (resolved && (event.type === 'pointerdown' || event.type === 'click')) {
        openFrom(resolved.target, resolved.host)
      }
    }

    place()
    const timer = window.setInterval(place, 500)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const types = ['pointerdown', 'pointerup', 'pointermove', 'click', 'wheel', 'dblclick'] as const
    for (const type of types) window.addEventListener(type, intercept, { capture: true, passive: false })
    window.addEventListener('keydown', blockKeys, true)
    window.addEventListener('keyup', blockKeys, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      for (const type of types) window.removeEventListener(type, intercept, true)
      window.removeEventListener('keydown', blockKeys, true)
      window.removeEventListener('keyup', blockKeys, true)
      document.querySelectorAll('.help-lit').forEach((node) => node.classList.remove('help-lit'))
    }
  }, [on])

  useLayoutEffect(() => {
    if (!on) return
    const center = document.querySelector('.center')?.getBoundingClientRect()
    if (!center || center.width <= 40) return
    setBannerStyle({
      left: center.left + 4,
      top: center.top + 4,
      width: Math.max(140, center.width - 8),
    })
  }, [on])

  useLayoutEffect(() => {
    if (!open || !cardRef.current) return
    const card = cardRef.current.getBoundingClientRect()
    const gap = 10
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = open.anchor.right + gap
    let top = open.anchor.top
    if (left + card.width > vw - 8) left = open.anchor.left - card.width - gap
    if (left < 8) left = 8
    if (left + card.width > vw - 8) left = Math.max(8, vw - card.width - 8)
    if (top + card.height > vh - 8) top = vh - card.height - 8
    if (top < 8) top = 8
    setCardPos({ left, top })
  }, [open])

  if (!on) return null

  return (
    <>
      <div className="help-banner" data-testid="help-banner" style={bannerStyle}>Help Mode ON — Tap any dot or control to learn what it does</div>
      <div className="help-dots" aria-hidden={false}>
        {dots.map((dot) => (
          <button
            key={dot.key}
            type="button"
            className="help-dot"
            data-help-dot={dot.target}
            data-testid={`help-dot-${dot.target}`}
            style={{ left: dot.x, top: dot.y }}
            aria-label={`Help for ${featureForHelpTarget(dot.target)?.name || dot.target}`}
          >
            ?
          </button>
        ))}
      </div>
      {open ? (
        <div
          ref={cardRef}
          className="help-card"
          data-testid="help-card"
          role="dialog"
          aria-label={open.feature.name}
          style={{ left: cardPos.left, top: cardPos.top }}
        >
          <header>
            <span className="help-callout">{open.feature.calloutNumber}</span>
            <div>
              <strong>{open.feature.name}</strong>
              <em className="help-category">{open.feature.category}</em>
            </div>
            <button type="button" data-testid="help-card-close" onClick={() => setOpen(null)}>Close</button>
          </header>
          <p className="help-what"><b>What it does.</b> {open.feature.whatItDoes}</p>
          <b>How to use it</b>
          <ol>
            {open.feature.howToUse.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <p className="help-hint">Touch: {open.feature.controls.touch}</p>
          <p className="help-hint">Mouse: {open.feature.controls.pointer}</p>
          <p className="help-hint">Keyboard: {open.feature.controls.keyboard}</p>
          <p className="help-tip"><b>Pro tips & club tricks.</b> {open.feature.proTips}</p>
          <p className="help-tip"><b>Rookie mistake to avoid.</b> {open.feature.rookieMistake}</p>
          <div className="help-actions">
            <button
              type="button"
              data-testid="help-read-manual"
              onClick={() => {
                setOpen(null)
                onReadManual(open.feature.manualSectionId)
              }}
            >
              Read in Manual
            </button>
            <button type="button" data-testid="help-show-me" onClick={() => setVideoId(open.feature.videoTopicId)}>
              ▶ Show Me
            </button>
          </div>
        </div>
      ) : null}
      {videoId ? <ShowMeModal videoId={videoId} onClose={() => setVideoId('')} onChange={setVideoId} /> : null}
    </>
  )
}
