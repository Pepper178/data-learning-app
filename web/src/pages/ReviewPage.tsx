import { Suspense, use, useState } from 'react'
import { Link } from 'react-router'

import { componentBundle } from '../content/bundle'
import type { ComponentBundle } from '../content/content-types'
import { findQuestion } from '../content/find-question'
import { parseQuestionId } from '../content/ids'
import { findComponent, getSyllabus, type SyllabusId } from '../content/syllabus'
import { finalBundle } from '../final/bundle'
import type { FinalBundle } from '../final/types'
import { useProgress, useProgressState } from '../progress/context'
import { useDueQuestions, useStats } from '../progress/hooks'
import { Markdown } from '../components/Markdown'
import { Question } from '../player/Question'

export function ReviewPage() {
  const due = useDueQuestions()
  // The session works through the questions due when it started; answering one
  // reschedules it, which must not pull it off the screen before the explanation.
  const [session, setSession] = useState<readonly string[] | undefined>(undefined)
  const [position, setPosition] = useState(0)
  const [answered, setAnswered] = useState(false)

  const current = session?.[position]
  const finished = session !== undefined && position >= session.length

  const start = () => {
    setSession(due)
    setPosition(0)
    setAnswered(false)
  }
  const next = () => {
    setPosition((p) => p + 1)
    setAnswered(false)
  }

  return (
    <>
      <h1 className="page__title">Review</h1>
      <Stats />

      {session === undefined || finished ? (
        <>
          {finished && (
            <p className="page__lead" role="status">
              Review done: {session.length} question{session.length === 1 ? '' : 's'} answered.
            </p>
          )}
          {due.length > 0 ? (
            <>
              <p className="page__lead">
                {due.length} question{due.length === 1 ? ' is' : 's are'} due. Questions you got
                wrong come back after 1, 3 and 7 days until you get them right each time.
              </p>
              <button type="button" className="btn btn--solid" onClick={start}>
                Start review
              </button>
            </>
          ) : (
            <NothingDue />
          )}
        </>
      ) : (
        current && (
          <section aria-labelledby="review-count">
            <p id="review-count" className="muted">
              Question {position + 1} of {session.length}
            </p>
            <Suspense fallback={<p className="muted">Loading question…</p>}>
              <ReviewQuestion
                key={current}
                questionId={current}
                onAnswered={() => setAnswered(true)}
              />
            </Suspense>
            <p className="review__actions">
              <button type="button" className="btn btn--solid" onClick={next} disabled={!answered}>
                {position + 1 < session.length ? 'Next question' : 'Finish review'}
              </button>
            </p>
          </section>
        )
      )}
    </>
  )
}

function Stats() {
  const { xp, streak } = useStats()
  return (
    <p className="stats">
      <span>
        <strong>{streak}</strong> day{streak === 1 ? '' : 's'} streak
      </span>
      <span>
        <strong>{xp}</strong> XP
      </span>
    </p>
  )
}

function NothingDue() {
  const state = useProgressState()
  const nextDue = Object.values(state.review)
    .map((i) => i.due)
    .sort()[0]
  return (
    <p className="page__lead">
      Nothing is due.{' '}
      {nextDue
        ? `The next question comes back on ${new Date(nextDue).toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}.`
        : 'Questions you answer wrongly in lessons and exams come back here.'}
    </p>
  )
}

function ReviewQuestion({
  questionId,
  onAnswered,
}: {
  questionId: string
  onAnswered: () => void
}) {
  const parsed = parseQuestionId(questionId)
  if (parsed?.kind === 'bank' || parsed?.kind === 'cross') {
    const syllabus =
      parsed.kind === 'cross' ? parsed.syllabus : findComponent(parsed.componentId)?.syllabus
    if (!syllabus) return <p>This question is no longer available.</p>
    return (
      <FinalReviewQuestion
        questionId={questionId}
        syllabus={syllabus}
        promise={finalBundle(syllabus)}
        onAnswered={onAnswered}
      />
    )
  }
  const component = findComponent(parsed?.componentId)
  const promise = parsed ? componentBundle(parsed.componentId) : undefined
  if (!parsed || !component || !promise) return <p>This question is no longer available.</p>
  return (
    <LoadedQuestion
      questionId={questionId}
      componentId={component.id}
      label={`${component.title}`}
      promise={promise}
      onAnswered={onAnswered}
    />
  )
}

function LoadedQuestion({
  questionId,
  componentId,
  label,
  promise,
  onAnswered,
}: {
  questionId: string
  componentId: string
  label: string
  promise: Promise<ComponentBundle>
  onAnswered: () => void
}) {
  const progress = useProgress()
  const found = findQuestion(use(promise), questionId)
  if (!found) return <p>This question is no longer available.</p>
  return (
    <>
      <Question
        question={found.question}
        allowRetry={false}
        label={found.lessonTitle ? `Review · ${found.lessonTitle}` : `Review · ${label} exam`}
        onChecked={(result) => {
          progress.recordAnswer({
            questionId,
            componentId,
            ...(found.lessonId ? { lessonId: found.lessonId } : {}),
            source: 'review',
            answer: result.answer,
            correct: result.correct,
            at: new Date().toISOString(),
          })
          onAnswered()
        }}
      />
      {found.lessonId && (
        <p className="muted">
          From{' '}
          <Link
            to={`/l/${found.lessonId}${found.step && found.step > 1 ? `?step=${found.step}` : ''}`}
          >
            {found.lessonTitle}
          </Link>
        </p>
      )}
    </>
  )
}

function FinalReviewQuestion({
  questionId,
  syllabus,
  promise,
  onAnswered,
}: {
  questionId: string
  syllabus: SyllabusId
  promise: Promise<FinalBundle>
  onAnswered: () => void
}) {
  const progress = useProgress()
  const bundle = use(promise)
  const found = bundle.questions.find((q) => q.id === questionId)
  if (!found) return <p>This question is no longer available.</p>
  const kase = found.caseKey ? bundle.cases[found.caseKey] : undefined
  return (
    <>
      {kase && (
        <aside className="final__case" aria-label={`Case study: ${kase.title}`}>
          <p className="final__case-title">Case study: {kase.title}</p>
          <Markdown>{kase.body}</Markdown>
        </aside>
      )}
      <Question
        question={found.question}
        allowRetry={false}
        label={`Review · ${getSyllabus(syllabus).title} final test`}
        onChecked={(result) => {
          progress.recordAnswer({
            questionId,
            componentId: found.componentId ?? syllabus,
            source: 'review',
            answer: result.answer,
            correct: result.correct,
            at: new Date().toISOString(),
          })
          onAnswered()
        }}
      />
    </>
  )
}
