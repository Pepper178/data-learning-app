import type { ReactNode } from 'react'

/**
 * Two columns once the figure is wide enough (720 px, a container query): the scene with its
 * controls, and beside it the code and the internals. Narrower, the side goes below.
 */
export function SimColumns({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="sim-columns">
      <div className="sim-columns__grid">
        <div>{children}</div>
        <div>{side}</div>
      </div>
    </div>
  )
}
