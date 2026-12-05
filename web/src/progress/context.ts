import { createContext, useContext } from 'react'

import { noopProgress, type Progress } from './progress'

export const ProgressContext = createContext<Progress>(noopProgress)

export function useProgress(): Progress {
  return useContext(ProgressContext)
}
