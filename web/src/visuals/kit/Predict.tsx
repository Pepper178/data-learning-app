import { useEffect, useId, useRef, useState } from 'react'

interface PredictProps {
  question: string
  options: readonly string[]
  /** The right option, computed by the model rather than written by hand. */
  answer: string
  /** undefined: not answered yet; null: skipped. */
  prediction: string | null | undefined
  onPredict: (prediction: string | null) => void
  /** True once the simulation has shown the outcome. */
  revealed: boolean
  /** Why the answer is what it is, shown with the outcome. */
  why: string
}

/**
 * Asks for a prediction before the simulation goes on. Keep the prediction in the machine's
 * state and return null from `next` until it is there: Play then waits, and Back undoes it.
 */
export function Predict({
  question,
  options,
  answer,
  prediction,
  onPredict,
  revealed,
  why,
}: PredictProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const name = useId()
  const result = useRef<HTMLDivElement>(null)
  const answering = useRef(false)

  // The form disappears with the button that had focus: move focus to what replaces it.
  useEffect(() => {
    if (!answering.current || prediction === undefined) return
    answering.current = false
    result.current?.focus({ preventScroll: true })
  }, [prediction])

  const answerWith = (value: string | null) => {
    answering.current = true
    onPredict(value)
  }

  if (prediction === undefined)
    return (
      <form
        className="predict"
        onSubmit={(e) => {
          e.preventDefault()
          if (picked !== null) answerWith(picked)
        }}
      >
        <fieldset className="ctl choice">
          <legend className="ctl__label">Predict first: {question}</legend>
          <div className="choice__options">
            {options.map((o) => (
              <label key={o} className={`choice__option${o === picked ? ' is-on' : ''}`}>
                <input
                  type="radio"
                  name={name}
                  checked={o === picked}
                  onChange={() => setPicked(o)}
                />
                {o}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="sim-actions">
          <button type="submit" className="btn btn--solid" aria-disabled={picked === null}>
            Lock in
          </button>
          <button type="button" className="btn" onClick={() => answerWith(null)}>
            Skip
          </button>
        </div>
      </form>
    )

  const right = prediction === answer
  return (
    <div className="predict" role="status" ref={result} tabIndex={-1}>
      {revealed ? (
        <p>
          {prediction !== null && (
            <strong>{right ? 'You predicted it. ' : `You said: ${prediction}. `}</strong>
          )}
          Result: {answer}. {why}
        </p>
      ) : (
        <p>
          {prediction === null ? 'Prediction skipped.' : `Your prediction: ${prediction}.`} Step
          forward to see what happens.
        </p>
      )}
    </div>
  )
}
