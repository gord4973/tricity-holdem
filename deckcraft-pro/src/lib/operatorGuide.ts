import { FEATURE_CATALOG, type FeatureHelp } from '../data/featureCatalog'
import { MANUAL_DIAGRAMS } from '../data/manualPins'
import { MANUAL_SECTIONS, PLAYBOOK_RECIPES, QUICK_START_STEPS, SECTION_INTROS, TRAINING_DRILLS } from '../data/manualPages'

export const OPERATOR_GUIDE_FILENAME = 'DeckCraft-Pro-Operators-Guide.html'

const CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  .operator-guide {
    background: #fff; color: #1a1d24;
    font: 15px/1.5 Georgia, "Times New Roman", serif;
    max-width: 860px; margin: 0 auto; padding: 24px 20px 64px;
  }
  .operator-guide h1, .operator-guide h2, .operator-guide h3 { font-family: Outfit, "Segoe UI", sans-serif; line-height: 1.25; color: #10131a; }
  .operator-guide h1 { font-size: 34px; margin: 0 0 8px; }
  .operator-guide h2 { font-size: 24px; margin: 0 0 10px; }
  .operator-guide h3 { font-size: 18px; margin: 0 0 6px; }
  .operator-guide a { color: #0b4f9c; }
  .operator-guide p, .operator-guide li { orphans: 3; widows: 3; }
  .guide-kicker { letter-spacing: 0.14em; text-transform: uppercase; font-size: 12px; color: #3d4654; margin: 0 0 8px; }
  .guide-cover { padding: 48px 0 24px; }
  .guide-cover p { font-size: 18px; }
  .guide-toolbar { display: flex; gap: 8px; margin: 0 0 18px; }
  .guide-toolbar button {
    font: 14px/1 "Segoe UI", sans-serif; border: 1px solid #0b4f9c; background: #0b4f9c; color: #fff;
    border-radius: 999px; padding: 8px 14px; cursor: pointer;
  }
  .guide-toc ol { padding-left: 22px; }
  .guide-toc li { margin: 3px 0; }
  .guide-section { margin-top: 28px; }
  .guide-card, .guide-recipe, .guide-drill {
    border: 1px solid #d5dbe6; border-radius: 12px; padding: 12px 14px; margin: 12px 0;
    background: #fff; break-inside: avoid; page-break-inside: avoid;
  }
  .guide-card h3, .guide-recipe h3, .guide-diagram, .guide-section h2, .guide-section h3 { break-after: avoid; page-break-after: avoid; }
  .badge {
    display: inline-grid; place-items: center; min-width: 22px; height: 22px; margin-right: 6px;
    border-radius: 999px; background: #0b4f9c; color: #fff; font: 700 11px/1 "Segoe UI", sans-serif;
    print-color-adjust: exact; -webkit-print-color-adjust: exact;
  }
  .guide-label { font-family: "Segoe UI", sans-serif; font-size: 13px; }
  .club { color: #1d3b2a; }
  .mistake { color: #6a3410; }
  .guide-map {
    position: relative; height: 320px; border: 1px solid #c5ceda; border-radius: 12px;
    background: #f4f7fb; overflow: hidden; margin: 8px 0 10px;
    break-inside: avoid; page-break-inside: avoid;
    print-color-adjust: exact; -webkit-print-color-adjust: exact;
  }
  .guide-map svg { width: 100%; height: 100%; display: block; }
  .guide-map a.pin {
    position: absolute; transform: translate(-50%, -50%);
    width: 22px; height: 22px; border-radius: 999px; background: #0b4f9c; color: #fff;
    font: 700 10px/22px "Segoe UI", sans-serif; text-align: center; text-decoration: none;
    box-shadow: 0 0 0 2px #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact;
  }
  .guide-legend { list-style: none; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; }
  .guide-legend a { text-decoration: none; }
  .back-toc { margin-top: 16px; font-family: "Segoe UI", sans-serif; }
  .see-also { font-size: 14px; }
  @page { size: letter; margin: 0.65in; }
  @media print {
    .guide-toolbar { display: none !important; }
    .operator-guide { max-width: none; padding: 0; }
    .guide-cover, .guide-toc { break-after: page; page-break-after: always; }
    .guide-section { break-before: page; page-break-before: always; }
    a { color: #0b4f9c; text-decoration: underline; }
  }
`

function esc(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function featureId(id: string) {
  return `guide-feature-${id}`
}

function sectionId(id: string) {
  return `guide-section-${id}`
}

function recipeId(index: number) {
  return `guide-recipe-${index + 1}`
}

function steps(items: string[]) {
  return `<ol>${items.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>`
}

function backToToc() {
  return `<p class="back-toc"><a href="#guide-toc">↑ Back to Table of Contents</a></p>`
}

function related(feature: FeatureHelp) {
  const siblings = FEATURE_CATALOG.filter((item) => item.manualSectionId === feature.manualSectionId && item.id !== feature.id).slice(0, 2)
  const links = [
    `<a href="#${sectionId(feature.manualSectionId)}">${esc(MANUAL_SECTIONS.find((section) => section.id === feature.manualSectionId)?.title || 'Chapter')}</a>`,
    ...siblings.map((item) => `<a href="#${featureId(item.id)}">${esc(item.name)}</a>`),
  ]
  return `<p class="see-also"><span class="guide-label">See also.</span> ${links.join(' · ')}</p>`
}

function featureCard(feature: FeatureHelp, id: string) {
  return `<article class="guide-card" id="${id}">
    <h3><span class="badge">${feature.calloutNumber}</span>${esc(feature.name)}</h3>
    <p><strong>What it does.</strong> ${esc(feature.whatItDoes)}</p>
    <p class="guide-label"><strong>How to use it</strong></p>
    ${steps(feature.howToUse)}
    <p class="club"><strong>Pro tips &amp; club tricks.</strong> ${esc(feature.proTips)}</p>
    <p class="mistake"><strong>Rookie mistake to avoid.</strong> ${esc(feature.rookieMistake)}</p>
    <p class="guide-label">Touch: ${esc(feature.controls.touch)} Mouse: ${esc(feature.controls.pointer)} Keyboard: ${esc(feature.controls.keyboard)}</p>
    ${related(feature)}
  </article>`
}

function schematic() {
  return `<svg viewBox="0 0 1000 620" role="img" aria-hidden="true">
    <rect x="8" y="8" width="984" height="604" rx="18" fill="#eef3f8" stroke="#9aabbf"/>
    <rect x="28" y="36" width="300" height="548" rx="14" fill="#f8fbff" stroke="#7f93a8"/>
    <rect x="672" y="36" width="300" height="548" rx="14" fill="#f8fbff" stroke="#7f93a8"/>
    <rect x="348" y="150" width="304" height="390" rx="14" fill="#f8fbff" stroke="#7f93a8"/>
    <circle cx="178" cy="180" r="72" fill="#d7e4f2" stroke="#0b4f9c"/>
    <circle cx="822" cy="180" r="72" fill="#f3d7e4" stroke="#9c2458"/>
    <rect x="390" y="250" width="220" height="18" rx="9" fill="#c5d4e4"/>
    <text x="500" y="78" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="28" fill="#1a1d24">DeckCraft Pro</text>
    <text x="178" y="430" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" fill="#31506e">Deck A</text>
    <text x="822" y="430" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" fill="#6e3150">Deck B</text>
    <text x="500" y="210" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="20" fill="#31506e">Mixer</text>
  </svg>`
}

function diagrams() {
  return MANUAL_DIAGRAMS.map((diagram) => {
    const pins = diagram.pins.map((pin, index) => {
      const feature = FEATURE_CATALOG.find((item) => item.id === pin.featureId)
      if (!feature) return ''
      const href = `#${featureId(feature.id)}`
      return `<a class="pin" href="${href}" style="left:${pin.x}%;top:${pin.y}%" title="${esc(feature.name)}">${feature.calloutNumber}</a>`
        + `<!-- pin ${index} -->`
    }).join('')
    const legend = diagram.pins.map((pin) => {
      const feature = FEATURE_CATALOG.find((item) => item.id === pin.featureId)
      if (!feature) return ''
      return `<li><a href="#${featureId(feature.id)}"><span class="badge">${feature.calloutNumber}</span>${esc(feature.name)}</a></li>`
    }).join('')
    return `<figure class="guide-diagram" id="guide-diagram-${esc(diagram.id)}">
      <h3>${esc(diagram.title)}</h3>
      <div class="guide-map">${schematic()}${pins}</div>
      <ol class="guide-legend">${legend}</ol>
    </figure>`
  }).join('')
}

function toc() {
  const chapters = MANUAL_SECTIONS.map((section) => {
    const features = FEATURE_CATALOG.filter((feature) => feature.manualSectionId === section.id)
    const featureLinks = features.map((feature) => `<li><a href="#${featureId(feature.id)}">${feature.calloutNumber}. ${esc(feature.name)}</a></li>`).join('')
    const recipes = section.id === 'playbook'
      ? PLAYBOOK_RECIPES.map((recipe, index) => `<li><a href="#${recipeId(index)}">${esc(recipe.title)}</a></li>`).join('')
      : ''
    return `<li><a href="#${sectionId(section.id)}">${esc(section.title)}</a><ol>${featureLinks}${recipes}</ol></li>`
  }).join('')
  return `<nav class="guide-toc" id="guide-toc" aria-label="Table of contents">
    <h2>Table of Contents</h2>
    <ol>
      <li><a href="#guide-cover">Cover</a></li>
      <li><a href="#guide-diagrams">Interactive console diagrams</a></li>
      ${chapters}
      <li><a href="#guide-section-reference">Complete Control-by-Control Reference</a></li>
      <li><a href="#guide-section-troubleshooting">Troubleshooting</a></li>
    </ol>
  </nav>`
}

function chapter(sectionIdValue: string) {
  const section = MANUAL_SECTIONS.find((item) => item.id === sectionIdValue)
  if (!section) return ''
  const intro = SECTION_INTROS[section.id] || ''
  let extra = ''
  if (section.id === 'quick-start') extra += steps(QUICK_START_STEPS)
  if (section.id === 'playbook') {
    extra += PLAYBOOK_RECIPES.map((recipe, index) => `<article class="guide-recipe" id="${recipeId(index)}">
      <h3>${esc(recipe.title)}</h3>
      <p>${esc(recipe.goal)}</p>
      ${steps(recipe.steps)}
      <p class="club"><strong>Club tip.</strong> ${esc(recipe.tip)}</p>
    </article>`).join('')
  }
  if (section.id === 'diagrams') extra += `<p>Open the <a href="#guide-diagrams">console maps</a>. Every numbered pin is a link to that control.</p>`
  if (section.id === 'drills') {
    extra += TRAINING_DRILLS.map((drill) => `<article class="guide-drill"><h3>${esc(drill.title)}</h3>${steps(drill.steps)}</article>`).join('')
  }
  if (section.id === 'video-tutorials') {
    extra += `<ul>${FEATURE_CATALOG.map((feature) => `<li><a href="#${featureId(feature.id)}">${feature.calloutNumber}. ${esc(feature.name)}</a></li>`).join('')}</ul>`
  }
  const cards = section.id === 'diagrams' || section.id === 'drills' || section.id === 'video-tutorials' || section.id === 'playbook'
    ? ''
    : FEATURE_CATALOG.filter((feature) => feature.manualSectionId === section.id).map((feature) => featureCard(feature, featureId(feature.id))).join('')
  return `<section class="guide-section" id="${sectionId(section.id)}">
    <h2>${esc(section.title)}</h2>
    <p>${esc(intro)}</p>
    ${extra}
    ${cards}
    ${backToToc()}
  </section>`
}

export function operatorGuideBody() {
  const reference = [...FEATURE_CATALOG]
    .sort((a, b) => a.calloutNumber - b.calloutNumber)
    .map((feature) => featureCard(feature, `guide-ref-${feature.id}`))
    .join('')
  const trouble = [...FEATURE_CATALOG]
    .sort((a, b) => a.calloutNumber - b.calloutNumber)
    .map((feature) => `<article class="guide-card" id="guide-trouble-${feature.id}">
      <h3><a href="#${featureId(feature.id)}">${feature.calloutNumber}. ${esc(feature.name)}</a></h3>
      <p class="mistake">${esc(feature.rookieMistake)}</p>
    </article>`)
    .join('')
  return `<article class="operator-guide" id="operator-guide" data-testid="operator-guide">
    <div class="guide-toolbar">
      <button type="button" onclick="window.print()">Print / Save as PDF</button>
    </div>
    <header class="guide-cover" id="guide-cover">
      <p class="guide-kicker">DeckCraft Pro</p>
      <h1>DeckCraft Pro — Complete Operator’s Guide</h1>
      <p>A complete, offline operator’s guide for every control, the console maps, and the six rookie-to-pro mixing recipes. Links in this guide jump to the matching how-to.</p>
      <p><a href="#guide-toc">Go to the table of contents</a></p>
    </header>
    ${toc()}
    <section class="guide-section" id="guide-diagrams">
      <h2>Interactive Console Diagrams &amp; Callout Maps</h2>
      <p>These maps are drawn in the page, so they stay sharp in print. Tap or click a numbered pin to open that control’s how-to.</p>
      ${diagrams()}
      ${backToToc()}
    </section>
    ${MANUAL_SECTIONS.map((section) => chapter(section.id)).join('')}
    <section class="guide-section" id="guide-section-reference">
      <h2>Complete Control-by-Control Reference</h2>
      <p>Every control, in callout order, with the plain-English explanation, the exact taps, the club tip, and the rookie mistake.</p>
      ${reference}
      ${backToToc()}
    </section>
    <section class="guide-section" id="guide-section-troubleshooting">
      <h2>Troubleshooting</h2>
      <p>If a move sounds wrong, start with the mistake under that control. Each heading links back to the full how-to.</p>
      ${trouble}
      ${backToToc()}
    </section>
  </article>`
}

export function operatorGuideCss() {
  return CSS
}

export function buildOperatorGuideHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>DeckCraft Pro — Complete Operator’s Guide</title>
  <style>${CSS}</style>
</head>
<body>
${operatorGuideBody()}
</body>
</html>`
}

export function downloadOperatorGuide() {
  const blob = new Blob([buildOperatorGuideHtml()], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = OPERATOR_GUIDE_FILENAME
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function guideLinkAudit(html: string) {
  const ids = new Set<string>()
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1])
  const broken: string[] = []
  for (const match of html.matchAll(/href="#([^"]+)"/g)) {
    if (!ids.has(match[1])) broken.push(match[1])
  }
  return { ids: ids.size, links: [...html.matchAll(/href="#([^"]+)"/g)].length, broken: [...new Set(broken)] }
}
