import { createContext, useContext, useSyncExternalStore } from 'react'

import { contentCatalog } from '../content/catalog'
import type { Progress } from './progress'
import type { ProgressState } from './state'
import { ProgressStore } from './store'

// Without a provider (tests, isolated renders) progress lives in memory.
export const ProgressContext = createContext<Progress>(new ProgressStore(contentCatalog, undefined))

export function useProgress(): Progress {
  return useContext(ProgressContext)
}

/** The current progress state; re-renders when it changes. */
export function useProgressState(): ProgressState {
  const progress = useProgress()
  return useSyncExternalStore(progress.subscribe, progress.getState, progress.getState)
}
