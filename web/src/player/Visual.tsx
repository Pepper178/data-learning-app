import { lazy, Suspense, type ComponentType } from 'react'

// One file per visual id in src/visuals/ (content-check enforces that every id has one).
// Lazy components are created once, at module load, so each visual is its own chunk.
const visuals: Record<string, ComponentType> = Object.fromEntries(
  Object.entries(import.meta.glob<{ default: ComponentType }>('../visuals/*.tsx')).map(
    ([path, loader]) => [path.replace(/^.*\/(.+)\.tsx$/, '$1'), lazy(loader)],
  ),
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
