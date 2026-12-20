import { useSyncExternalStore } from 'react'
import { catalog, engine } from './studio'

export function useEngineRevision() {
  return useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.revision,
    () => engine.revision,
  )
}

export function useCatalogRevision() {
  return useSyncExternalStore(
    (listener) => catalog.subscribe(listener),
    () => catalog.revision,
    () => catalog.revision,
  )
}
