import { useEffect, useMemo, useState } from 'react'
import { FEATURE_BY_ID, FEATURE_CATALOG, featuresForSection } from '../data/featureCatalog'
import { MANUAL_DIAGRAMS } from '../data/manualPins'
import { MANUAL_SECTIONS, PLAYBOOK_RECIPES, QUICK_START_STEPS, SECTION_INTROS, TRAINING_DRILLS } from '../data/manualPages'
import { assetUrl } from '../lib/assetUrl'
import { downloadOperatorGuide } from '../lib/operatorGuide'
import { ShowMeModal, tutorialFeatures } from './ShowMeModal'

export function OwnerManual({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [tocOpen, setTocOpen] = useState(true)
  const [flashId, setFlashId] = useState('')
  const [videoId, setVideoId] = useState('')
  const tutorials = useMemo(() => tutorialFeatures(), [])

  const needle = query.trim().toLowerCase()
  const visibleSections = useMemo(() => {
    if (!needle) return MANUAL_SECTIONS
    return MANUAL_SECTIONS.filter((section) => {
      const features = featuresForSection(section.id)
      const playbook = section.id === 'playbook' ? PLAYBOOK_RECIPES.map((recipe) => `${recipe.title} ${recipe.goal} ${recipe.steps.join(' ')} ${recipe.tip}`).join(' ') : ''
      const hay = `${section.title} ${SECTION_INTROS[section.id] || ''} ${playbook} ${features.map((item) => `${item.name} ${item.whatItDoes} ${item.howToUse.join(' ')} ${item.proTips} ${item.rookieMistake}`).join(' ')}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [needle])

  useEffect(() => {
    if (!open) return
    const jump = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ''))
      if (!id || id === 'manual') return
      const node = document.getElementById(id)
      if (!node) return
      node.scrollIntoView({ block: 'start' })
      setFlashId(id)
      window.setTimeout(() => setFlashId((current) => (current === id ? '' : current)), 1600)
    }
    jump()
    window.addEventListener('hashchange', jump)
    return () => window.removeEventListener('hashchange', jump)
  }, [open])

  if (!open) return null

  function go(id: string) {
    window.location.hash = id
  }

  return (
    <div className="manual-shell" data-testid="owner-manual" role="dialog" aria-label="Owner's manual">
      <header className="manual-bar">
        <div>
          <strong>Owner’s Manual</strong>
          <p>DeckCraft Pro · Illustrated guide for a first mix and every control after that</p>
        </div>
        <div className="manual-bar-actions">
          <button type="button" className="toc-toggle" onClick={() => setTocOpen((value) => !value)}>
            {tocOpen ? 'Hide contents' : 'Contents'}
          </button>
          <button type="button" data-testid="manual-videos" onClick={() => go('video-tutorials')}>Video Tutorials</button>
          <button type="button" data-testid="manual-print" onClick={() => window.print()}>Print / Save PDF</button>
          <button type="button" data-testid="manual-download" onClick={() => downloadOperatorGuide()}>Download Guide</button>
          <button type="button" data-testid="manual-close" onClick={onClose}>Close</button>
        </div>
      </header>
      <div className="manual-body">
        <nav className={tocOpen ? 'manual-toc' : 'manual-toc is-collapsed'} aria-label="Manual contents">
          <label>
            Search Manual
            <input
              data-testid="manual-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search a control or lesson"
              aria-label="Search Manual"
            />
          </label>
          {visibleSections.map((section) => (
            <a key={section.id} href={`#${section.id}`} onClick={() => go(section.id)}>
              <small>{section.group}</small>
              {section.title}
            </a>
          ))}
          {!visibleSections.length ? <p>No manual pages match that search.</p> : null}
        </nav>
        <article className="manual-pages">
          {visibleSections.map((section) => (
            <section key={section.id} id={section.id} className={flashId === section.id ? 'manual-section is-flash' : 'manual-section'}>
              <button type="button" className="back-diagrams" onClick={() => go('diagrams')}>← Back to Console Diagrams</button>
              <h2>{section.title}</h2>
              <p>{SECTION_INTROS[section.id]}</p>
              {section.id === 'quick-start' ? (
                <ol className="manual-steps">
                  {QUICK_START_STEPS.map((step) => <li key={step}>{step}</li>)}
                </ol>
              ) : null}
              {section.id === 'playbook' ? PLAYBOOK_RECIPES.map((recipe) => (
                <section key={recipe.title} className="playbook-recipe" data-testid="playbook-recipe">
                  <h3>{recipe.title}</h3>
                  <p>{recipe.goal}</p>
                  <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                  <p className="tip"><strong>Club tip.</strong> {recipe.tip}</p>
                </section>
              )) : null}
              {section.id === 'diagrams' ? MANUAL_DIAGRAMS.map((diagram) => (
                <figure key={diagram.id} className="manual-figure" data-testid={`diagram-${diagram.id}`}>
                  <figcaption>{diagram.title}</figcaption>
                  <div className="diagram-stage">
                    <img src={assetUrl(diagram.image)} alt={diagram.title} data-testid={`manual-image-${diagram.id}`} />
                    {diagram.pins.map((pin) => {
                      const feature = FEATURE_BY_ID[pin.featureId]
                      if (!feature) return null
                      return (
                        <a
                          key={`${diagram.id}-${pin.featureId}-${pin.helpTarget}`}
                          className="callout-pin"
                          data-testid={`pin-${diagram.id}-${feature.calloutNumber}`}
                          href={`#${feature.manualSectionId}`}
                          style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                          title={`${feature.calloutNumber}. ${feature.name}`}
                          onClick={() => go(feature.manualSectionId)}
                        >
                          {feature.calloutNumber}
                        </a>
                      )
                    })}
                  </div>
                  <ol className="callout-legend">
                    {diagram.pins.map((pin) => {
                      const feature = FEATURE_BY_ID[pin.featureId]
                      if (!feature) return null
                      return (
                        <li key={`${diagram.id}-legend-${pin.featureId}-${pin.helpTarget}`}>
                          <a href={`#${feature.manualSectionId}`} onClick={() => go(feature.manualSectionId)}>
                            <b>{feature.calloutNumber}</b> {feature.name}
                          </a>
                        </li>
                      )
                    })}
                  </ol>
                </figure>
              )) : null}
              {section.id === 'video-tutorials' ? (
                <div className="video-gallery" data-testid="video-gallery">
                  {tutorials.map((feature) => (
                    <button
                      key={feature.videoTopicId}
                      type="button"
                      className="video-gallery-card"
                      data-testid={`gallery-${feature.videoTopicId}`}
                      onClick={() => setVideoId(feature.videoTopicId)}
                    >
                      <b>▶ {feature.name}</b>
                      <span>{feature.shortSummary}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {section.id === 'drills' ? TRAINING_DRILLS.map((drill) => (
                <section key={drill.title} className="drill">
                  <h3>{drill.title}</h3>
                  <ol>{drill.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                </section>
              )) : null}
              {section.id !== 'diagrams' && section.id !== 'drills' && section.id !== 'video-tutorials' && section.id !== 'playbook' ? featuresForSection(section.id).map((feature) => (
                <section key={feature.id} id={`feature-${feature.id}`} className="feature-help">
                  <h3><span>{feature.calloutNumber}</span> {feature.name}</h3>
                  <p><strong>What it does.</strong> {feature.whatItDoes}</p>
                  <p><strong>How to use it</strong></p>
                  <ol>{feature.howToUse.map((step) => <li key={step}>{step}</li>)}</ol>
                  <button
                    type="button"
                    className="manual-show-me"
                    data-testid={`manual-show-me-${feature.id}`}
                    onClick={() => setVideoId(feature.videoTopicId)}
                  >
                    ▶ Show Me
                  </button>
                  <p className="tip"><strong>Pro tips & club tricks.</strong> {feature.proTips}</p>
                  <p className="rookie-mistake"><strong>Rookie mistake to avoid.</strong> {feature.rookieMistake}</p>
                  <dl>
                    <div><dt>Touch</dt><dd>{feature.controls.touch}</dd></div>
                    <div><dt>Mouse</dt><dd>{feature.controls.pointer}</dd></div>
                    <div><dt>Keyboard</dt><dd>{feature.controls.keyboard}</dd></div>
                  </dl>
                </section>
              )) : null}
            </section>
          ))}
          {!needle ? (
            <section className="manual-section">
              <h2>Control index</h2>
              <p>Every control, with the same plain-English how-to that ? Help Mode shows.</p>
              <ul className="feature-index">
                {FEATURE_CATALOG.map((feature) => (
                  <li key={feature.id}>
                    <a href={`#${feature.manualSectionId}`} onClick={() => go(feature.manualSectionId)}>
                      {feature.calloutNumber}. {feature.name}
                    </a>
                    <span>{feature.shortSummary}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
      </div>
      {videoId ? <ShowMeModal videoId={videoId} onClose={() => setVideoId('')} onChange={setVideoId} /> : null}
    </div>
  )
}
