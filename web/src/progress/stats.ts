import type { ProgressState } from './state'
import { localDay, previousDay } from './time'

/**
 * Consecutive local days with at least one checked answer, ending today, or
 * yesterday when nothing is answered yet today (the streak is still alive).
 */
export function currentStreak(state: Pick<ProgressState, 'days'>, now: Date): number {
  const days = new Set(state.days)
  let day = localDay(now)
  if (!days.has(day)) day = previousDay(day)
  let streak = 0
  while (days.has(day)) {
    streak++
    day = previousDay(day)
  }
  return streak
}
