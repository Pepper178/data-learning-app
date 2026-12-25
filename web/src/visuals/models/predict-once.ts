// Adds one prediction to a machine. The question is computed from the state, so it appears
// wherever the learner reaches the moment it is about; Forward waits until it is answered or
// skipped, and the event it is about reveals the result.
import type { Machine, Outcome } from '../kit/sim'

export interface Ask {
  text: string
  options: readonly string[]
  answer: string
  why: string
}

export interface Question extends Ask {
  /** undefined: open; null: skipped. */
  prediction?: string | null
  revealed: boolean
}

export interface Asked<S> {
  s: S
  question: Question | null
}

export interface PredictEvent {
  type: 'predict'
  value: string | null
}

export interface About<S, E> {
  /** The question this state raises, or null. `after` runs an event without applying it. */
  ask: (s: S, after: (event: E) => S | null) => Ask | null
  /** True for the event whose result answers the question. */
  decides: (event: E, s: S) => boolean
  /** What the prediction leaves unchanged, for its note: "table" unless said otherwise. */
  place?: string
}

const isPredict = (event: object): event is PredictEvent =>
  'type' in event && event.type === 'predict'

export function predictOnce<S, E extends object>(
  machine: Machine<S, E>,
  { ask, decides, place = 'table' }: About<S, E>,
): Machine<Asked<S>, E | PredictEvent> {
  const questionFor = (s: S): Question | null => {
    const asked = ask(s, (event) => machine.step(s, event)?.state ?? null)
    return asked && { ...asked, revealed: false }
  }
  return {
    initial: { s: machine.initial, question: questionFor(machine.initial) },
    intro: machine.intro,
    step: ({ s, question }, event): Outcome<Asked<S>> | null => {
      if (isPredict(event)) {
        if (!question || question.revealed || question.prediction !== undefined) return null
        return {
          state: { s, question: { ...question, prediction: event.value } },
          note:
            event.value === null
              ? `Prediction skipped. Nothing in the ${place} has changed yet.`
              : `Prediction locked in. Nothing in the ${place} has changed yet.`,
        }
      }
      const outcome = machine.step(s, event as E)
      if (!outcome) return null
      if (question?.revealed) return { ...outcome, state: { s: outcome.state, question } }
      // Going on without an answer counts as skipping.
      if (question && decides(event as E, s))
        return {
          ...outcome,
          state: {
            s: outcome.state,
            question: { ...question, prediction: question.prediction ?? null, revealed: true },
          },
        }
      const next = questionFor(outcome.state)
      const same = next?.text === question?.text && next?.answer === question?.answer
      return {
        ...outcome,
        state: {
          s: outcome.state,
          question:
            next && same && question?.prediction !== undefined
              ? { ...next, prediction: question.prediction }
              : next,
        },
      }
    },
    next: ({ s, question }) =>
      question && !question.revealed && question.prediction === undefined ? null : machine.next(s),
  }
}
