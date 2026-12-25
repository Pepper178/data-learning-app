import { Children, useLayoutEffect, useRef, type ReactNode } from 'react'

interface Spot {
  x: number
  y: number
  rev: string
  place: string
}

const MOVE_MS = 600

/**
 * Holds places and the tokens in them. When a token appears in another place, or its `rev`
 * changes and it names a source, it slides from there to its new spot. The same tokens get
 * a `data-moved` outline, so reduced motion still shows what moved.
 */
export function Scene({ still, children }: { still: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<{ width: number; spots: ReadonlyMap<string, Spot> } | null>(null)

  // Runs after every render on purpose: any render can move a token.
  useLayoutEffect(() => {
    const scene = ref.current
    if (!scene) return
    const origin = scene.getBoundingClientRect()
    const tokens = [...scene.querySelectorAll<HTMLElement>('[data-token]')]
    // End running slides first, so the boxes measured are resting places.
    // jsdom has neither getAnimations nor animate.
    for (const el of tokens) for (const slide of el.getAnimations?.() ?? []) slide.cancel()
    const spots = new Map<string, Spot>()
    for (const el of tokens) {
      const box = el.getBoundingClientRect()
      spots.set(el.dataset.token ?? '', {
        x: box.left - origin.left,
        y: box.top - origin.top,
        rev: el.dataset.rev ?? '',
        place: el.closest<HTMLElement>('[data-place]')?.dataset.place ?? '',
      })
    }

    const previous = last.current
    last.current = { width: origin.width, spots }
    if (!previous) return
    const changed = tokens.filter((el) => {
      const id = el.dataset.token ?? ''
      const was = previous.spots.get(id)
      const now = spots.get(id)
      return !was || was.place !== now?.place || was.rev !== now.rev
    })
    // A render that changes no token, such as a resize, keeps the current outlines.
    if (changed.length === 0 && previous.spots.size === spots.size) return
    for (const el of tokens) el.toggleAttribute('data-moved', changed.includes(el))
    if (still || previous.width !== origin.width) return

    for (const el of changed) {
      const to = spots.get(el.dataset.token ?? '')
      const was = previous.spots.get(el.dataset.token ?? '')
      const source = el.dataset.from ?? ''
      const from =
        was && was.place !== to?.place ? was : (previous.spots.get(source) ?? spots.get(source))
      if (!from || !to) continue
      el.animate?.(
        [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }],
        { duration: MOVE_MS, easing: 'ease-in-out' },
      )
    }
  })

  return (
    <div ref={ref} className="scene">
      {children}
    </div>
  )
}

interface PlaceProps {
  name: string
  /** Shown when the place holds nothing. */
  empty?: string
  children?: ReactNode
}

/** A named box that holds tokens: a buffer pool, a disk, a worker, a topic partition. */
export function Place({ name, empty = 'empty', children }: PlaceProps) {
  return (
    <section className="box" aria-label={name} data-place={name}>
      <h4 className="box__title">{name}</h4>
      <div className="box__chips">
        {Children.toArray(children).length === 0 ? (
          <span className="box__empty">{empty}</span>
        ) : (
          children
        )}
      </div>
    </section>
  )
}

interface TokenProps {
  /** Unique in the scene. The same id in another place means the item moved there. */
  id: string
  /** Changes when the content does. */
  rev?: string | number
  /** Id of the token this one is copied from when it appears or its `rev` changes. */
  from?: string
  /** Colour class such as "cat-1". Say the same in the text: never colour alone. */
  tone?: string
  children: ReactNode
}

export function Token({ id, rev = '', from, tone = '', children }: TokenProps) {
  return (
    <div className={`token ${tone}`} data-token={id} data-rev={rev} data-from={from}>
      {children}
    </div>
  )
}
