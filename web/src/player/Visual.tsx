import { lazy, Suspense, type ComponentType } from 'react'

import { loaders } from '../visuals/loaders'

// Lazy components are created once, at module load, so each visual is its own chunk.
const visuals: Record<string, ComponentType> = Object.fromEntries(
  Object.entries<() => Promise<{ default: ComponentType }>>(loaders).map(([id, load]) => [
    id,
    lazy(load),
  ]),
)

export function Visual({ id }: { id: string }) {
  const Component = visuals[id]
  if (!Component) return <p className="muted">Visual “{id}” is missing.</p>
  return (
    <Suspense fallback={<div className="visual-loading">Loading visual…</div>}>
      <Component />
    </Suspense>
  )
}
