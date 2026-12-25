import type { ReactNode } from 'react'

import { MiniSim } from './kit/MiniSim'
import { Scene } from './kit/Scene'
import type { SimActionsProps } from './kit/SimControls'
import type { Machine } from './kit/sim'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

interface MiniSceneProps<S, E> {
  id: string
  machine: Machine<S, E>
  /** Who acts, above the buttons. */
  label: string
  actions: (s: S) => SimActionsProps<S, E>['actions']
  children: (s: S, sim: Sim<S, E>) => ReactNode
}

/** A small Learn view of the GitOps lessons: a scene, its actions and one note. */
export function MiniScene<S, E>({ id, machine, label, actions, children }: MiniSceneProps<S, E>) {
  const sim = useSim(machine)
  return (
    <VisualFrame id={id}>
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>{children(sim.state, sim)}</Scene>
          <MiniSim sim={sim} label={label} actions={actions(sim.state)} />
        </>
      )}
    </VisualFrame>
  )
}
