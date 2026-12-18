import { Suspense, use, useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { Markdown } from '../components/Markdown'
import { findComponent, getSyllabus, type SyllabusId } from '../content/syllabus'
import { finalBundle } from '../final/bundle'
import { CROSS } from '../final/draw'
import {
  attemptQuestions,
  isCorrect,
  newAttempt,
  openAttempt,
  scoreAttempt,
  type Row,
} from '../final/scoring'
import type { FinalBundle } from '../final/types'
import { levelLabel } from '../player/levels'
import { useProgress, useProgressState } from '../progress/context'
import type { FinalAttempt } from '../progress/state'
import { formatDate } from '../final/format'
import { Timer } from '../final/Timer'

type Item = ReturnType<typeof attemptQuestions>[number]

/** Inline Markdown as an expression, so label lint sees the option text it renders. */
const inline = (text: string) => <Markdown inline>{text}</Markdown>

/** /de/final/:attemptId and /ops/final/:attemptId: the test, then its results. */
export function FinalAttemptPage({ syllabus }: { syllabus: SyllabusId }) {
  const info = getSyllabus(syllabus)
  return (
    <>
      <p className="crumbs">
        <Link to={info.path}>{info.title}</Link> /{' '}
        <Link to={`/${syllabus}/final`}>{info.final.name}</Link>
      </p>
      <Suspense fallback={<p className="muted">Loading the test…</p>}>
        <Attempt syllabus={syllabus} />
      </Suspense>
    </>
  )
}

function Attempt({ syllabus }: { syllabus: SyllabusId }) {
  const { attemptId = '' } = useParams()
  const bundle = use(finalBundle(syllabus))
  const state = useProgressState()
  const attempt = state.finals?.[attemptId]
  if (!attempt || attempt.syllabus !== syllabus) {
    return (
      <>
        <h1 className="page__title">Attempt not found</h1>
        <p>
          This attempt is not saved in this browser or your account.{' '}
          <Link to={`/${syllabus}/final`}>Go to the final test</Link>.
        </p>
      </>
    )
  }
  return attempt.submittedAt ? (
    <Results syllabus={syllabus} attemptId={attemptId} attempt={attempt} bundle={bundle} />
  ) : (
    <Taking syllabus={syllabus} attemptId={attemptId} attempt={attempt} bundle={bundle} />
  )
}

// --- taking the test ---------------------------------------------------------------

function Taking({
  syllabus,
  attemptId,
  attempt,
  bundle,
}: {
  syllabus: SyllabusId
  attemptId: string
  attempt: FinalAttempt
  bundle: FinalBundle
}) {
  const progress = useProgress()
  const items = attemptQuestions(attempt, bundle)
  const [params, setParams] = useSearchParams()
  const [reviewing, setReviewing] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const n = items.length
  const index = Math.min(Math.max(Number(params.get('q') ?? 1) - 1, 0), Math.max(n - 1, 0))
  const item = items[index]
  const answered = items.filter((q) => attempt.answers[q.id]).length
  const flagged = new Set(attempt.flags)

  const go = (i: number) => {
    setReviewing(false)
    setParams({ q: String(i + 1) }, { replace: true })
    queueMicrotask(() => headingRef.current?.focus())
  }

  const submit = () => {
    const score = scoreAttempt(attempt, bundle)
    progress.submitFinal(attemptId, score)
    window.scrollTo?.(0, 0)
  }

  if (!item) return <p>This attempt has no questions left in the bank.</p>
  return (
    <>
      <h1 className="page__title">
        {getSyllabus(syllabus).title} {getSyllabus(syllabus).final.name.toLowerCase()}
      </h1>
      <p className="final__status" aria-live="polite">
        {answered} of {n} answered · {flagged.size} flagged
      </p>
      {bundle.blueprint?.timeLimitMinutes && (
        <Timer attemptId={attemptId} minutes={bundle.blueprint.timeLimitMinutes} />
      )}

      {reviewing ? (
        <SubmitCheck
          items={items}
          attempt={attempt}
          onGo={go}
          onSubmit={submit}
          onCancel={() => setReviewing(false)}
        />
      ) : (
        <section aria-labelledby="final-q-heading">
          <h2 id="final-q-heading" ref={headingRef} tabIndex={-1} className="final__qhead">
            Question {index + 1} of {n}
            <span className="tag tag--level">{levelLabel(item.level)}</span>
          </h2>
          {item.caseKey && <CaseBox bundle={bundle} caseKey={item.caseKey} />}
          <Choice
            key={item.id}
            item={item}
            answer={attempt.answers[item.id]?.answer}
            onChange={(answer) => progress.answerFinal(attemptId, item.id, answer)}
          />
          <div className="final__nav">
            <button
              type="button"
              className="btn"
              onClick={() => go(index - 1)}
              disabled={index === 0}
            >
              Previous
            </button>
            <button
              type="button"
              className={`btn toggle${flagged.has(item.id) ? ' toggle--on' : ''}`}
              aria-pressed={flagged.has(item.id)}
              onClick={() => progress.flagFinal(attemptId, item.id, !flagged.has(item.id))}
            >
              <span className="toggle__dot" aria-hidden="true" />
              Flag for later
            </button>
            {index + 1 < n ? (
              <button type="button" className="btn btn--solid" onClick={() => go(index + 1)}>
                Next
              </button>
            ) : (
              <button type="button" className="btn btn--solid" onClick={() => setReviewing(true)}>
                Review and submit
              </button>
            )}
          </div>
        </section>
      )}

      <Navigator items={items} attempt={attempt} current={reviewing ? -1 : index} onGo={go} />
      {!reviewing && (
        <p>
          <button type="button" className="btn" onClick={() => setReviewing(true)}>
            Review and submit
          </button>
        </p>
      )}
      <p className="muted">
        Answers save as you go: you can leave and come back to these same questions.
      </p>
    </>
  )
}

function CaseBox({ bundle, caseKey }: { bundle: FinalBundle; caseKey: string }) {
  const c = bundle.cases[caseKey]
  if (!c) return null
  return (
    <aside className="final__case" aria-label={`Case study: ${c.title}`}>
      <p className="final__case-title">Case study: {c.title}</p>
      <Markdown>{c.body}</Markdown>
    </aside>
  )
}

/** Options to choose from, in the attempt's order; nothing is marked right or wrong. */
function Choice({
  item,
  answer,
  onChange,
}: {
  item: Item
  answer: readonly number[] | undefined
  onChange: (answer: number[]) => void
}) {
  const uid = useId()
  const [showHint, setShowHint] = useState(false)
  const multi = item.question.type === 'multi'
  const picked = new Set(answer)
  const toggle = (i: number) => {
    if (!multi) return onChange([i])
    const next = new Set(picked)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    onChange([...next].sort((a, b) => a - b))
  }
  return (
    <div className="q">
      <fieldset className="q__fieldset" aria-describedby={showHint ? `${uid}-hint` : undefined}>
        <legend className="q__legend">
          <span className="q__prompt">
            <Markdown inline>{item.question.prompt}</Markdown>
          </span>
          {multi && <span className="q__multi">Select all that apply</span>}
        </legend>
        {item.order.map((i) => {
          const option = item.question.options[i]
          if (!option) return null
          return (
            <label key={i} className={`opt${picked.has(i) ? ' opt--picked' : ''}`}>
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={uid}
                value={i}
                checked={picked.has(i)}
                onChange={() => toggle(i)}
              />
              <span className="opt__text">{inline(option.text)}</span>
            </label>
          )
        })}
      </fieldset>
      <div className="q__actions">
        <button
          type="button"
          className="btn"
          aria-expanded={showHint}
          aria-controls={`${uid}-hint`}
          onClick={() => setShowHint((v) => !v)}
        >
          Hint
        </button>
        {multi && picked.size > 0 && (
          <button type="button" className="btn" onClick={() => onChange([])}>
            Clear answer
          </button>
        )}
      </div>
      <p id={`${uid}-hint`} className="q__hint" hidden={!showHint}>
        <strong>Hint:</strong> <Markdown inline>{item.question.hint}</Markdown>
      </p>
    </div>
  )
}

function Navigator({
  items,
  attempt,
  current,
  onGo,
}: {
  items: Item[]
  attempt: FinalAttempt
  current: number
  onGo: (i: number) => void
}) {
  const flagged = new Set(attempt.flags)
  return (
    <details className="final__map">
      <summary>All questions</summary>
      <ol className="final__grid">
        {items.map((q, i) => {
          const done = !!attempt.answers[q.id]
          const flag = flagged.has(q.id)
          const state = [done ? 'answered' : 'not answered', flag && 'flagged']
            .filter(Boolean)
            .join(', ')
          return (
            <li key={q.id}>
              <button
                type="button"
                className={`final__cell${done ? ' is-done' : ''}${flag ? ' is-flagged' : ''}`}
                aria-current={i === current ? 'step' : undefined}
                aria-label={`Question ${i + 1}, ${state}`}
                onClick={() => onGo(i)}
              >
                {i + 1}
              </button>
            </li>
          )
        })}
      </ol>
    </details>
  )
}

function SubmitCheck({
  items,
  attempt,
  onGo,
  onSubmit,
  onCancel,
}: {
  items: Item[]
  attempt: FinalAttempt
  onGo: (i: number) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const unanswered = items.flatMap((q, i) => (attempt.answers[q.id] ? [] : [i]))
  const flagged = items.flatMap((q, i) => (attempt.flags.includes(q.id) ? [i] : []))
  const jump = (list: number[], label: string) =>
    list.length === 0 ? (
      <p>No {label} questions.</p>
    ) : (
      <ul className="final__jumps">
        {list.map((i) => (
          <li key={i}>
            <button type="button" className="btn" onClick={() => onGo(i)}>
              Question {i + 1}
            </button>
          </li>
        ))}
      </ul>
    )
  return (
    <section className="final__submit" aria-labelledby="submit-title">
      <h2 id="submit-title" ref={ref} tabIndex={-1} className="section-title">
        Submit your test?
      </h2>
      <p>
        After you submit, you see your score and every explanation, and answers can no longer
        change. Unanswered questions count as wrong.
      </p>
      <h3 className="final__sub">Unanswered ({unanswered.length})</h3>
      {jump(unanswered, 'unanswered')}
      <h3 className="final__sub">Flagged ({flagged.length})</h3>
      {jump(flagged, 'flagged')}
      <p className="final__nav">
        <button type="button" className="btn" onClick={onCancel}>
          Keep answering
        </button>
        <button type="button" className="btn btn--solid" onClick={onSubmit}>
          Submit test
        </button>
      </p>
    </section>
  )
}

// --- results ----------------------------------------------------------------------

type Filter = 'all' | 'wrong' | 'flagged'

function Results({
  syllabus,
  attemptId,
  attempt,
  bundle,
}: {
  syllabus: SyllabusId
  attemptId: string
  attempt: FinalAttempt
  bundle: FinalBundle
}) {
  const progress = useProgress()
  const state = useProgressState()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>('all')
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [attemptId])
  const items = attemptQuestions(attempt, bundle)
  const breakdown = scoreAttempt(attempt, bundle)
  // The score saved at submit is what the learner was shown; keep it.
  const correct = attempt.correct ?? breakdown.correct
  const total = attempt.total ?? breakdown.total
  const passed = attempt.passed ?? breakdown.passed
  const percent = total > 0 ? Math.round((correct * 100) / total) : 0
  const flagged = new Set(attempt.flags)
  const shown = items
    .map((q, i) => ({ q, i }))
    .filter(({ q }) =>
      filter === 'wrong'
        ? !isCorrect(q.question, attempt.answers[q.id]?.answer)
        : filter === 'flagged'
          ? flagged.has(q.id)
          : true,
    )
  const open = openAttempt(state.finals, syllabus)

  const retake = () => {
    if (open) {
      void navigate(`/${syllabus}/final/${open[0]}`)
      return
    }
    if (!bundle.blueprint) return
    const next = newAttempt(bundle, state.finals ?? {}, crypto.randomUUID())
    progress.startFinal(next)
    void navigate(`/${syllabus}/final/${next.id}`)
  }

  return (
    <>
      <h1 className="page__title" ref={headingRef} tabIndex={-1}>
        Your result
      </h1>
      <section className={`final__score${passed ? ' is-pass' : ' is-fail'}`} aria-label="Score">
        <p className="final__big">
          {correct} of {total} <span className="muted">({percent}%)</span>
        </p>
        <p>
          <strong>{passed ? 'Passed' : 'Not passed yet'}</strong> · pass mark{' '}
          {bundle.blueprint?.passPercent ?? 70}% · submitted {formatDate(attempt.submittedAt ?? '')}
        </p>
        {breakdown.wrong.length > 0 && (
          <p className="muted">
            The {breakdown.wrong.length} questions you missed are in your{' '}
            <Link to="/review">review queue</Link>.
          </p>
        )}
        <p>
          <button type="button" className="btn btn--solid" onClick={retake}>
            {open ? 'Resume your open test' : 'Take a new test'}
          </button>
        </p>
      </section>

      <div className="final__tables">
        <Breakdown title="By component" rows={breakdown.byComponent} kind="component" />
        <Breakdown title="By level" rows={breakdown.byLevel} kind="level" />
      </div>

      <section aria-labelledby="answers-title">
        <h2 id="answers-title" className="section-title">
          Every question, explained
        </h2>
        <fieldset className="final__filter">
          <legend className="visually-hidden">Show questions</legend>
          {(['all', 'wrong', 'flagged'] as const).map((f) => (
            <label key={f} className="final__filter-opt">
              <input
                type="radio"
                name="final-filter"
                checked={filter === f}
                onChange={() => setFilter(f)}
              />
              {f === 'all' ? 'All' : f === 'wrong' ? 'Wrong' : 'Flagged'}
            </label>
          ))}
        </fieldset>
        <p className="muted" aria-live="polite">
          Showing {shown.length} of {items.length}.
        </p>
        <ol className="final__answers">
          {shown.map(({ q, i }) => (
            <li key={q.id} value={i + 1}>
              <Explained
                item={q}
                number={i + 1}
                answer={attempt.answers[q.id]?.answer}
                flagged={flagged.has(q.id)}
                bundle={bundle}
              />
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}

function Breakdown({
  title,
  rows,
  kind,
}: {
  title: string
  rows: Row[]
  kind: 'component' | 'level'
}) {
  const label = (key: string) => {
    if (kind === 'level') return levelLabel(Number(key))
    if (key === CROSS) return 'Cross-topic'
    const c = findComponent(key)
    return c ? <Link to={`/c/${c.id}`}>{c.title}</Link> : key
  }
  return (
    <table className="table">
      <caption>{title}</caption>
      <thead>
        <tr>
          <th scope="col">{kind === 'level' ? 'Level' : 'Component'}</th>
          <th scope="col">Right</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row">{label(r.key)}</th>
            <td>
              {r.correct} of {r.total}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Explained({
  item,
  number,
  answer,
  flagged,
  bundle,
}: {
  item: Item
  number: number
  answer: readonly number[] | undefined
  flagged: boolean
  bundle: FinalBundle
}) {
  const right = isCorrect(item.question, answer)
  const picked = new Set(answer)
  const component = item.componentId ? findComponent(item.componentId) : undefined
  return (
    <article className="final__explained" aria-labelledby={`final-x-${number}`}>
      <h3 id={`final-x-${number}`} className="final__xhead">
        Question {number}:{' '}
        <span className={right ? 'ok' : 'no'}>
          {right ? 'right' : answer ? 'wrong' : 'not answered'}
        </span>
        {flagged && <span className="tag">Flagged</span>}
        <span className="tag tag--level">{levelLabel(item.level)}</span>
      </h3>
      {item.caseKey && <CaseBox bundle={bundle} caseKey={item.caseKey} />}
      <div className="q__prompt">
        <Markdown inline>{item.question.prompt}</Markdown>
      </div>
      <ul className="final__opts">
        {item.order.map((i) => {
          const o = item.question.options[i]
          if (!o) return null
          const state = o.correct ? 'right' : picked.has(i) ? 'wrong' : 'other'
          return (
            <li key={i} className={`opt opt--${state}`}>
              <span className="opt__body">
                <span className="opt__text">
                  <Markdown inline>{o.text}</Markdown>
                </span>
                <span className="opt__why">
                  <strong className={o.correct ? 'ok' : 'no'}>
                    {o.correct ? 'Right' : 'Wrong'}
                    {picked.has(i) ? ' · your answer' : ''}.
                  </strong>{' '}
                  <Markdown inline>{o.why}</Markdown>
                </span>
              </span>
            </li>
          )
        })}
      </ul>
      {component && (
        <p className="muted">
          Study: <Link to={`/c/${component.id}`}>{component.title}</Link>
        </p>
      )}
    </article>
  )
}
