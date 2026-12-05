import { MASTERY_PERCENT, type Mastery } from '../progress/mastery'
import { MasteryRing } from './MasteryRing'

/** A small ring for a lesson's mastery level; the level is stated in text next to it. */
export function LessonRing({ mastery }: { mastery: Mastery | undefined }) {
  return (
    <MasteryRing
      percent={mastery ? MASTERY_PERCENT[mastery] : 0}
      size={24}
      showLabel={false}
      decorative
    />
  )
}
