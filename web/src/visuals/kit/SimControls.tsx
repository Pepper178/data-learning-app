import type { ReactNode } from 'react'

import type { Sim } from './useSim'

interface SimButtonProps {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  solid?: boolean
  pressed?: boolean
}

/**
 * A button that stays focusable while it is unavailable. Simulation buttons often disable
 * themselves (Crash, Forward at the end); a `disabled` one would drop keyboard focus.
 */
export function SimButton({ children, onClick, disabled = false, solid, pressed }: SimButtonProps) {
  return (
    <button
      type="button"
      className={`btn${solid ? ' btn--solid' : ''}`}
      aria-disabled={disabled}
      aria-pressed={pressed}
      onClick={() => {
        if (!disabled) onClick()
      }}
    >
      {children}
    </button>
  )
}

export interface SimActionsProps<S, E> {
  sim: Sim<S, E>
  /** Who acts, e.g. "Session A". */
  label: string
  /** Keep the order fixed: a button may change its label (Kill, Start) and keeps focus. */
  actions: readonly {
    label: string
    event: E
    /** False when the machine allows the event but the label would not fit it. */
    when?: boolean
  }[]
}

/** What the learner can do now. The machine decides which actions are possible. */
export function SimActions<S, E>({ sim, label, actions }: SimActionsProps<S, E>) {
  return (
    <div className="sim-actions" role="group" aria-label={label}>
      <span className="ctl__label" aria-hidden="true">
        {label}
      </span>
      {actions.map((a, i) => (
        <SimButton
          key={i}
          disabled={a.when === false || !sim.can(a.event)}
          onClick={() => sim.send(a.event)}
        >
          {a.label}
        </SimButton>
      ))}
    </div>
  )
}

/** What the last event did and why, announced on every step. */
export function SimCaption<S, E>({ sim }: { sim: Sim<S, E> }) {
  return (
    <p className="stepper__caption" aria-live="polite">
      <span className="stepper__count">Step {sim.history.length}</span> {sim.note}
    </p>
  )
}

/** Reset, Back, Play and Forward, the last event's note (announced), and the event log. */
export function SimPlayer<S, E>({ sim }: { sim: Sim<S, E> }) {
  const count = sim.history.length
  return (
    <div className="stepper">
      <div className="stepper__buttons" role="group" aria-label="Step controls">
        <SimButton onClick={sim.reset} disabled={count === 0}>
          Reset
        </SimButton>
        <SimButton onClick={sim.back} disabled={count === 0}>
          Back
        </SimButton>
        <SimButton onClick={sim.togglePlay} disabled={!sim.canForward} pressed={sim.playing} solid>
          {sim.playing ? 'Pause' : 'Play'}
        </SimButton>
        <SimButton onClick={sim.forward} disabled={!sim.canForward}>
          Forward
        </SimButton>
      </div>
      <SimCaption sim={sim} />
      {/* Shown by CSS while a Predict form is open. */}
      <p className="stepper__hint">Answer or skip the question below to go on.</p>
      {count > 1 && (
        <details className="sim-log">
          <summary>Event log ({count})</summary>
          <ol>
            {sim.history.map((entry, i) => (
              <li key={i}>{entry.note}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}
