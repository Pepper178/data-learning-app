import { useId, useRef, type ReactNode } from 'react'

import { visualEntry } from '../registry'
import { NARROW, useContainerWidth, usePrefersReducedMotion } from './hooks'

export interface FrameContext {
  width: number
  narrow: boolean
  reducedMotion: boolean
}

interface VisualFrameProps {
  id: string
  children: (ctx: FrameContext) => ReactNode
}

/**
 * Wraps every visual: names it, carries its text alternative, measures the
 * available width and reports reduced-motion preference.
 */
export function VisualFrame({ id, children }: VisualFrameProps) {
  const ref = useRef<HTMLElement>(null)
  const width = useContainerWidth(ref)
  const reducedMotion = usePrefersReducedMotion()
  const uid = useId()
  const entry = visualEntry(id)

  return (
    <figure
      ref={ref}
      className={`viz${reducedMotion ? ' viz--still' : ''}`}
      data-visual={id}
      aria-labelledby={`${uid}-title`}
      aria-describedby={`${uid}-desc`}
    >
      <figcaption className="viz__title" id={`${uid}-title`}>
        {entry?.title ?? id}
      </figcaption>
      <p className="visually-hidden" id={`${uid}-desc`}>
        {entry?.description}
      </p>
      {children({ width, narrow: width < NARROW, reducedMotion })}
    </figure>
  )
}
