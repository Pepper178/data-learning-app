// Leitner boxes. A wrong answer puts the question in box 0, due tomorrow. A correct
// review moves it up a box (due in 3, then 7 days); a correct answer in the last box
// retires it. A wrong review sends it back to box 0.
import type { ReviewItem } from './state'
import { startOfDayPlus } from './time'

/** Days until the next review, per box. */
export const INTERVALS = [1, 3, 7] as const
export const LAST_BOX = INTERVALS.length - 1

export function dueAt(at: Date, box: number): string {
  return startOfDayPlus(at, INTERVALS[Math.min(box, LAST_BOX)] ?? 7).toISOString()
}

/** A new item after a wrong answer outside review. */
export function wrongAnswer(at: Date): ReviewItem {
  return { box: 0, due: dueAt(at, 0) }
}

/** The item after a review answer, or undefined when it leaves the queue. */
export function reviewed(item: ReviewItem, correct: boolean, at: Date): ReviewItem | undefined {
  if (!correct) return wrongAnswer(at)
  const box = item.box + 1
  if (box > LAST_BOX) return undefined
  return { ...item, box, due: dueAt(at, box) }
}

export function isDue(item: ReviewItem, now: Date): boolean {
  return Date.parse(item.due) <= now.getTime()
}

/** Due question ids, oldest due first. */
export function dueQuestionIds(review: Readonly<Record<string, ReviewItem>>, now: Date): string[] {
  return Object.entries(review)
    .filter(([, item]) => isDue(item, now))
    .sort(([a, x], [b, y]) => x.due.localeCompare(y.due) || a.localeCompare(b))
    .map(([id]) => id)
}
