import { useId, useRef, useState, type KeyboardEvent } from 'react'

import { Markdown } from '../components/Markdown'
import type { Question as QuestionData } from '../content/schema'
import { optionOrder } from './shuffle'

export interface QuestionResult {
  answer: number[]
  correct: boolean
}

interface QuestionProps {
  question: QuestionData
  /** Small label above the prompt, e.g. "Quick check" or "Level 3 · Practice". */
  label: string
  onChecked?: (result: QuestionResult) => void
  /** Offer "Try again" after checking (off in review, where one answer counts). */
  allowRetry?: boolean
  /** The learner's saved answer: the question opens already checked with it. */
  previous?: readonly number[] | undefined
  /** Show options in a random order (content guide § 3.2). Off only in tests. */
  shuffle?: boolean
}

function isCorrect(question: QuestionData, selected: ReadonlySet<number>): boolean {
  return question.options.every((o, i) => o.correct === selected.has(i))
}

export function Question({
  question,
  label,
  onChecked,
  allowRetry = true,
  previous,
  shuffle = true,
}: QuestionProps) {
  const uid = useId()
  const n = question.options.length
  const [order, setOrder] = useState(() => optionOrder(n, shuffle))
  const saved = previous && previous.length > 0 ? previous : undefined
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set(saved))
  const [checked, setChecked] = useState(saved !== undefined)
  // A saved answer can arrive after the first render (signed in: the account's copy
  // loads from the server). Show it, unless the learner already started answering.
  const [seenSaved, setSeenSaved] = useState(saved !== undefined)
  if (saved && !seenSaved) {
    setSeenSaved(true)
    if (!checked && selected.size === 0) {
      setSelected(new Set(saved))
      setChecked(true)
    }
  }
  const [error, setError] = useState('')
  const [showHint, setShowHint] = useState(false)
  const resultRef = useRef<HTMLParagraphElement>(null)
  const inputsRef = useRef<(HTMLInputElement | null)[]>([])

  const multi = question.type === 'multi'
  const correct = checked && isCorrect(question, selected)

  function toggle(index: number) {
    if (checked) return
    setError('')
    setSelected((prev) => {
      if (!multi) return new Set([index])
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  function check() {
    if (checked) return
    if (selected.size === 0) {
      setError(multi ? 'Select at least one option first.' : 'Select an option first.')
      return
    }
    const answer = [...selected].sort((a, b) => a - b)
    setChecked(true)
    onChecked?.({ answer, correct: isCorrect(question, selected) })
    // Move focus to the result so it is announced and the next Tab reaches the explanations.
    queueMicrotask(() => resultRef.current?.focus())
  }

  function retry() {
    setChecked(false)
    setSelected(new Set())
    setOrder(optionOrder(n, shuffle))
    setError('')
    queueMicrotask(() => inputsRef.current[0]?.focus())
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key === 'Enter') {
      event.preventDefault()
      check()
      return
    }
    // Radios move with arrows natively; give checkboxes the same behaviour.
    if (multi && ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
      inputsRef.current[(index + step + n) % n]?.focus()
    }
  }

  const errorId = `${uid}-error`
  const hintId = `${uid}-hint`

  return (
    <section className="q" aria-labelledby={`${uid}-legend`}>
      <fieldset
        className="q__fieldset"
        aria-describedby={
          [error && errorId, showHint && hintId].filter(Boolean).join(' ') || undefined
        }
      >
        <legend id={`${uid}-legend`} className="q__legend">
          <span className="q__label">{label}</span>
          <span className="q__prompt">
            <Markdown inline>{question.prompt}</Markdown>
          </span>
          {multi && <span className="q__multi">Select all that apply</span>}
        </legend>

        {order.map((i, position) => {
          const option = question.options[i]
          if (!option) return null
          const picked = selected.has(i)
          const state = !checked ? '' : option.correct ? 'right' : picked ? 'wrong' : 'other'
          return (
            <label key={i} className={`opt${state ? ` opt--${state}` : ''}`}>
              <input
                ref={(el) => {
                  inputsRef.current[position] = el
                }}
                type={multi ? 'checkbox' : 'radio'}
                name={uid}
                value={i}
                checked={picked}
                aria-disabled={checked || undefined}
                onChange={() => toggle(i)}
                onKeyDown={(e) => onKeyDown(e, position)}
              />
              <span className="opt__body">
                <span className="opt__text">
                  <Markdown inline>{option.text}</Markdown>
                </span>
                {checked && (
                  <span className="opt__why">
                    <strong className={option.correct ? 'ok' : 'no'}>
                      {option.correct ? 'Right' : 'Wrong'}
                      {picked ? ' · your answer' : ''}.
                    </strong>{' '}
                    <Markdown inline>{option.why}</Markdown>
                  </span>
                )}
              </span>
            </label>
          )
        })}
      </fieldset>

      <div className="q__actions">
        {!checked ? (
          <button type="button" className="btn btn--solid" onClick={check}>
            Check
          </button>
        ) : (
          allowRetry && (
            <button type="button" className="btn" onClick={retry}>
              Try again
            </button>
          )
        )}
        {!checked && (
          <button
            type="button"
            className="btn"
            aria-expanded={showHint}
            aria-controls={hintId}
            onClick={() => setShowHint((v) => !v)}
          >
            Hint
          </button>
        )}
        <p id={errorId} className="q__error" role="alert">
          {error}
        </p>
      </div>
      <p id={hintId} className="q__hint" hidden={!showHint || checked}>
        <strong>Hint:</strong> <Markdown inline>{question.hint}</Markdown>
      </p>
      <p
        ref={resultRef}
        className={`q__result${checked ? (correct ? ' ok' : ' no') : ''}`}
        tabIndex={-1}
        aria-live="polite"
      >
        {checked &&
          (correct
            ? 'Correct. Read why each option is right or wrong below.'
            : 'Not quite. The right answer is marked; each option explains why.')}
      </p>
    </section>
  )
}
