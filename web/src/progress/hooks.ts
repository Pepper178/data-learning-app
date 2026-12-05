import { contentCatalog } from '../content/catalog'
import type { ComponentInfo } from '../content/syllabus'
import { useNow } from '../lib/use-now'
import { useProgress, useProgressState } from './context'
import { componentMastery, lessonMastery, type Mastery } from './mastery'
import { dueQuestionIds } from './review'
import { currentStreak } from './stats'

/** Due review question ids that still exist in the content, oldest first. */
export function useDueQuestions(): string[] {
  const state = useProgressState()
  const now = useNow()
  return dueQuestionIds(state.review, now).filter((q) => contentCatalog.has(q))
}

export function useLessonMastery(lessonId: string): Mastery | undefined {
  return lessonMastery(useProgressState(), lessonId, contentCatalog)
}

export function useComponentMastery(component: ComponentInfo): number {
  return componentMastery(useProgressState(), component.id, component.lessonCount, contentCatalog)
}

export function useStats(): { xp: number; streak: number } {
  const state = useProgressState()
  const now = useNow()
  return { xp: state.xp, streak: currentStreak(state, now) }
}

/** Status of local storage, re-read whenever progress changes. */
export function useStorageStatus() {
  const progress = useProgress()
  useProgressState()
  return progress.getStatus()
}
