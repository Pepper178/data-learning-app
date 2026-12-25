import type { ReactNode } from 'react'

import { MiniSim } from './kit/MiniSim'
import { Scene } from './kit/Scene'
import type { Machine } from './kit/sim'
import type { SimActionsProps } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

interface MiniSceneProps<S, E> {
  machine: Machine<S, E>
  still: boolean
  label?: string
  actions: (s: S) => SimActionsProps<S, E>['actions']
  children: (s: S) => ReactNode
}

/** A scene and the one to three actions that change it. */
export function MiniScene<S, E>({
  machine,
  still,
  label = 'Do',
  actions,
  children,
}: MiniSceneProps<S, E>) {
  const sim = useSim(machine)
  return (
    <>
      <Scene still={still}>{children(sim.state)}</Scene>
      <MiniSim sim={sim} label={label} actions={actions(sim.state)} />
    </>
  )
}

/** A small view that is one machine and nothing else. */
export function MachineView<S, E>({
  id,
  ...rest
}: { id: string } & Omit<MiniSceneProps<S, E>, 'still'>) {
  return (
    <VisualFrame id={id}>
      {({ reducedMotion }) => <MiniScene still={reducedMotion} {...rest} />}
    </VisualFrame>
  )
}

interface ChoiceViewProps {
  id: string
  controls: ReactNode
  /** What the current choice means, announced when it changes. */
  note: string
  children: ReactNode
}

/** A small view with one control, and a scene that shows its effect. */
export function ChoiceView({ id, controls, note, children }: ChoiceViewProps) {
  return (
    <VisualFrame id={id}>
      {({ reducedMotion }) => (
        <>
          <div className="controls">{controls}</div>
          <Scene still={reducedMotion}>{children}</Scene>
          <p className="viz__note" aria-live="polite">
            {note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
