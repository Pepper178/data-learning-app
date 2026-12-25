// The simulation core: a visual's mechanism as a pure function, plus a history of the
// events so far. No React, no clock and no randomness, so models are tested without a DOM.

export interface Outcome<S> {
  state: S
  /** What just happened and why, in one or two sentences. Announced and logged. */
  note: string
}

export interface Machine<S, E> {
  initial: S
  /** Shown before anything has happened. */
  intro: string
  /** Applies one event, or returns null when that event cannot happen in this state. */
  step: (state: S, event: E) => Outcome<S> | null
  /**
   * The event Forward and Play take from this state; null at the end, or while the learner
   * has to act first. It reads the state, not a script, so it still works after the learner
   * has gone their own way.
   */
  next: (state: S) => E | null
}

export interface Entry<S, E> extends Outcome<S> {
  event: E
}

/** Everything that happened, oldest first. Dropping the last entry is an exact undo. */
export type History<S, E> = readonly Entry<S, E>[]

export function stateOf<S, E>(machine: Machine<S, E>, history: History<S, E>): S {
  return history.at(-1)?.state ?? machine.initial
}

/** The history with the event added; the same history when the event is not possible. */
export function send<S, E>(
  machine: Machine<S, E>,
  history: History<S, E>,
  event: E,
): History<S, E> {
  const outcome = machine.step(stateOf(machine, history), event)
  return outcome ? [...history, { ...outcome, event }] : history
}

/** Runs events from the start and throws on an impossible one. For tests and presets. */
export function run<S, E>(machine: Machine<S, E>, events: readonly E[]): History<S, E> {
  return events.reduce<History<S, E>>((history, event, i) => {
    const after = send(machine, history, event)
    if (after === history) throw new Error(`Event ${i} is not possible: ${JSON.stringify(event)}`)
    return after
  }, [])
}

/**
 * The same mechanism from a later moment, for a small scene in a Learn step: `events` have
 * already happened, and Reset returns there.
 */
export function startAt<S, E>(
  machine: Machine<S, E>,
  events: readonly E[],
  intro: string,
): Machine<S, E> {
  return { ...machine, initial: stateOf(machine, run(machine, events)), intro }
}
