import type { ReactNode } from 'react'

import { MiniSim } from './kit/MiniSim'
import { Scene } from './kit/Scene'
import type { Machine } from './kit/sim'
import type { SimActionsProps } from './kit/SimControls'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

// The frame every small view of de11-distributed shares: a scene and its few actions.

interface MiniViewProps<S, E> {
  id: string
  machine: Machine<S, E>
  /** Who acts, or what happens next. */
  label: string
  actions: (state: S) => SimActionsProps<S, E>['actions']
  children: (sim: Sim<S, E>) => ReactNode
}

export function MiniView<S, E>({ id, machine, label, actions, children }: MiniViewProps<S, E>) {
  const sim = useSim(machine)
  return (
    <VisualFrame id={id}>
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>{children(sim)}</Scene>
          <MiniSim sim={sim} label={label} actions={actions(sim.state)} />
        </>
      )}
    </VisualFrame>
  )
}
