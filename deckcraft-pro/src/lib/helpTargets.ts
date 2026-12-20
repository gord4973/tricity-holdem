import { FEATURE_CATALOG, type FeatureHelp } from '../data/featureCatalog'

const BY_TARGET = new Map<string, FeatureHelp>()
for (const feature of FEATURE_CATALOG) {
  if (!BY_TARGET.has(feature.helpTarget)) BY_TARGET.set(feature.helpTarget, feature)
  if (!BY_TARGET.has(feature.id)) BY_TARGET.set(feature.id, feature)
}
BY_TARGET.set('master-fader', BY_TARGET.get('master')!)

export function featureForHelpTarget(target: string | null | undefined) {
  if (!target) return undefined
  return BY_TARGET.get(target) || BY_TARGET.get(target.replace(/-b$/, '-a'))
}

export function helpTargetFromEvent(target: EventTarget | null) {
  const node = target instanceof Element ? target : null
  return resolveHelpHost(node)?.target || ''
}

export function resolveHelpHost(node: Element | null) {
  let host = node?.closest('[data-help]') ?? null
  while (host) {
    const target = host.getAttribute('data-help') || ''
    const feature = featureForHelpTarget(target)
    if (feature) return { target, feature, host }
    host = host.parentElement?.closest('[data-help]') ?? null
  }
  return null
}
