import { Suspense, use, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { componentsOf, getSyllabus, lessonsOf, type SyllabusId } from '../content/syllabus'
import { finalBundle, finalSummary } from '../final/bundle'
import { formatDate } from '../final/format'
import { fitBlueprint } from '../final/draw'
import { bankItems, newAttempt, openAttempt } from '../final/scoring'
import { useProgress, useProgressState } from '../progress/context'
import type { FinalAttempt } from '../progress/state'

/** /de/final and /ops/final: start or resume a final test, and earlier attempts. */
export function FinalPage({ syllabus }: { syllabus: SyllabusId }) {
  const info = getSyllabus(syllabus)
  const summary = finalSummary(syllabus)
  return (
    <>
      <p className="crumbs">
        <Link to={info.path}>{info.title}</Link>
      </p>
      <h1 className="page__title">
        {info.title} {info.final.name.toLowerCase()}
      </h1>
      {summary.live ? (
        <Suspense fallback={<p className="muted">Loading the test…</p>}>
          <LiveFinal syllabus={syllabus} />
        </Suspense>
      ) : (
        <ComingSoon syllabus={syllabus} bankSize={summary.bankSize} />
      )}
    </>
  )
}

function ComingSoon({ syllabus, bankSize }: { syllabus: SyllabusId; bankSize: number }) {
  const info = getSyllabus(syllabus)
  const { final } = info
  return (
    <>
      <p className="page__lead">
        Coming soon. {final.about} They come from a bank of at least {final.bankTarget}, so every
        attempt is a different test. The bank grows as each component is written.
      </p>
      <p className="final__progress">
        <strong>{Math.min(bankSize, final.bankTarget)}</strong> of {final.bankTarget} questions
        written
      </p>
      <p>
        Until then, work through the <Link to={info.path}>{info.title}</Link> lessons and each
        component&apos;s exam.
      </p>
    </>
  )
}

function LiveFinal({ syllabus }: { syllabus: SyllabusId }) {
  const bundle = use(finalBundle(syllabus))
  const progress = useProgress()
  const state = useProgressState()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const blueprint = bundle.blueprint
  const open = openAttempt(state.finals, syllabus)
  const history = Object.entries(state.finals ?? {})
    .filter(([, a]) => a.syllabus === syllabus && a.submittedAt)
    .sort(([, a], [, b]) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''))

  const lessons = componentsOf(syllabus).flatMap((c) => lessonsOf(c))
  const done = lessons.filter((l) => state.lessons[l.id]?.completedAt).length

  const start = () => {
    try {
      const attempt = newAttempt(bundle, state.finals ?? {}, crypto.randomUUID())
      progress.startFinal(attempt)
      void navigate(`/${syllabus}/final/${attempt.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!blueprint) return null
  const size = fitBlueprint(blueprint, bankItems(bundle)).questions
  const growing =
    size < blueprint.questions || bundle.questions.length < getSyllabus(syllabus).final.bankTarget
  return (
    <>
      <p className="page__lead">
        {size} real-case questions drawn fresh for every attempt, from warm-up to design decisions.{' '}
        {blueprint.timeLimitMinutes
          ? `An optional ${blueprint.timeLimitMinutes}-minute timer, like the real exam's; it never submits for you.`
          : 'No time limit.'}{' '}
        You see which answers were right, and why, only after you submit.{' '}
        {getSyllabus(syllabus).final.name === 'Mock exam'
          ? 'Practice pass mark, set by this app (not the exam’s):'
          : 'Pass mark:'}{' '}
        {blueprint.passPercent}%.
      </p>
      {growing && (
        <p className="final__growing">
          The question bank is still growing: <strong>{bundle.questions.length}</strong> of{' '}
          {getSyllabus(syllabus).final.bankTarget} questions are written, from the components that
          are ready. Each new component adds questions, until a test has {blueprint.questions} and
          every retake is a different test.
        </p>
      )}
      {done < lessons.length && (
        <p className="final__advice">
          Recommended: finish the lessons first ({done} of {lessons.length} done). The test is open
          to you anyway.
        </p>
      )}
      <p className="final__actions">
        {open ? (
          <>
            <Link className="btn btn--solid" to={`/${syllabus}/final/${open[0]}`}>
              Resume your test
            </Link>
            <span className="muted">
              {Object.keys(open[1].answers).length} of {open[1].questions.length} answered, started{' '}
              {formatDate(open[1].startedAt)}
            </span>
          </>
        ) : (
          <button type="button" className="btn btn--solid" onClick={start}>
            {history.length > 0 ? 'Take a new test' : 'Start the test'}
          </button>
        )}
      </p>
      <p className="q__error" role="alert">
        {error}
      </p>
      {history.length > 0 && <History syllabus={syllabus} attempts={history} />}
    </>
  )
}

function History({
  syllabus,
  attempts,
}: {
  syllabus: SyllabusId
  attempts: [string, FinalAttempt][]
}) {
  return (
    <section aria-labelledby="final-history">
      <h2 id="final-history" className="section-title">
        Your attempts
      </h2>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Score</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {attempts.map(([id, a]) => (
            <tr key={id}>
              <td>
                <Link to={`/${syllabus}/final/${id}`}>
                  {formatDate(a.submittedAt ?? a.startedAt)}
                </Link>
              </td>
              <td>
                {a.correct ?? 0} of {a.total ?? a.questions.length}
              </td>
              <td>{a.passed ? 'Passed' : 'Not passed'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
