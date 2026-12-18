import { use, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Markdown } from '../components/Markdown'
import { componentBundle } from '../content/bundle'
import { checkQuestionId, quickCheckId } from '../content/ids'
import type { Lesson, Step } from '../content/schema'
import { findComponent, findSource, type ComponentInfo, type LessonInfo } from '../content/syllabus'
import { useProgress, useProgressState } from '../progress/context'
import { Cards } from './Cards'
import { levelLabel } from './levels'
import { Question, type QuestionResult } from './Question'
import { Visual } from './Visual'

const PARTS = [
  { part: 'learn', label: 'Learn' },
  { part: 'see', label: 'See' },
  { part: 'check', label: 'Check' },
  { part: 'recap', label: 'Recap' },
] as const

function stepTitle(step: Step): string {
  if (step.part === 'check') return 'Lesson check'
  if (step.part === 'recap') return 'Recap'
  return step.title
}

interface LessonPlayerProps {
  component: ComponentInfo
  lesson: LessonInfo
  lessonCount: number
}

export function LessonPlayer({ component, lesson: info, lessonCount }: LessonPlayerProps) {
  const promise = componentBundle(component.id)
  if (!promise) throw new Error(`No content for ${component.id}`)
  const bundle = use(promise)
  const lesson = bundle.lessons.find((l) => l.id === info.id)
  if (!lesson) throw new Error(`Lesson ${info.id} is missing from its bundle`)
  return (
    <Player
      component={component}
      lesson={lesson}
      number={info.number}
      lessonCount={lessonCount}
      {...(info.shared && { shared: info.shared })}
    />
  )
}

interface PlayerProps {
  shared?: LessonInfo['shared']
  component: ComponentInfo
  lesson: Lesson
  number: number
  lessonCount: number
}

function Player({ component, lesson, number, lessonCount, shared }: PlayerProps) {
  const progress = useProgress()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const total = lesson.steps.length
  const requested = Number(params.get('step') ?? '1')
  const index = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), total) - 1 : 0
  const step = lesson.steps[index] as Step

  // Steps the learner has completed: Learn = quick check answered, Check = every
  // question answered, See and Recap = visited.
  const [complete, setComplete] = useState<ReadonlySet<number>>(new Set())
  const [checkAnswered, setCheckAnswered] = useState<ReadonlySet<string>>(new Set())
  const titleRef = useRef<HTMLHeadingElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  const markComplete = (i: number) =>
    setComplete((prev) => (prev.has(i) ? prev : new Set(prev).add(i)))

  // Keep the current step visible in the outline (a horizontal strip on phones).
  useEffect(() => {
    const current = document.querySelector('.outline [aria-current="step"]')
    current?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [index])

  useEffect(() => {
    progress.recordPosition(lesson.id, index, total)
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    // Show the new step from its heading, without jumping back to the top of the page:
    // move only when the learner has scrolled past the start of the step.
    const main = mainRef.current
    if (main && main.getBoundingClientRect().top < 0) {
      main.scrollIntoView({ block: 'start' })
    }
    titleRef.current?.focus({ preventScroll: true })
  }, [lesson.id, index, total, progress])

  // See and Recap steps count as done once viewed: the current one shows as done,
  // and leaving it records that.
  const viewOnly = step.part === 'see' || step.part === 'recap'
  const savedQuestions = useProgressState().questions
  // Answered on an earlier visit: every question of the step has a saved answer.
  const answeredBefore = (i: number) => {
    const s = lesson.steps[i]
    if (s?.part === 'learn') return !!savedQuestions[quickCheckId(lesson.id, i)]
    if (s?.part === 'check') {
      return s.questions.every((_, k) => !!savedQuestions[checkQuestionId(lesson.id, i, k)])
    }
    return false
  }
  const isDone = (i: number) => complete.has(i) || answeredBefore(i) || (viewOnly && i === index)
  const leave = () => {
    if (viewOnly) markComplete(index)
  }
  const go = (i: number) => {
    leave()
    const inComponent = params.get('in')
    setParams(
      {
        ...(inComponent && { in: inComponent }),
        ...(i > 0 && { step: String(i + 1) }),
      },
      { preventScrollReset: true },
    )
  }

  const answered = (questionId: string, result: QuestionResult) => {
    progress.recordAnswer({
      questionId,
      componentId: component.id,
      lessonId: lesson.id,
      source: 'lesson',
      answer: result.answer,
      correct: result.correct,
      at: new Date().toISOString(),
    })
  }

  const finish = () => {
    leave()
    progress.recordLessonComplete(lesson.id)
    void navigate(`/c/${component.id}`)
  }

  const source = findSource(lesson.source.id)
  const partOf = (i: number) => lesson.steps[i]?.part
  const isLast = index === total - 1

  return (
    <div className="player">
      <header className="player__head">
        <Link className="crumb" to={`/c/${component.id}`}>
          {component.title}
        </Link>
        <h1 className="player__title">{lesson.title}</h1>
        <p className="player__meta">
          Lesson {number} of {lessonCount} · about {lesson.minutes} min
        </p>
        {shared && (
          <aside className="shared-note" aria-label="About this lesson here">
            <p>
              <strong>
                From {findComponent(shared.home)?.code ?? shared.home} ·{' '}
                {findComponent(shared.home)?.title}.
              </strong>{' '}
              {shared.note}
            </p>
          </aside>
        )}
      </header>

      <div className="prog" aria-hidden="true">
        {lesson.steps.map((_, i) => (
          <i key={i} className={i === index ? 'is-current' : isDone(i) ? 'is-done' : ''} />
        ))}
      </div>

      <div className="player__grid">
        <aside className="player__side">
          <nav aria-label="Lesson steps" className="outline">
            {PARTS.map(({ part, label }) => {
              const items = lesson.steps.flatMap((s, i) => (s.part === part ? [i] : []))
              if (items.length === 0) return null
              return (
                <div key={part} className="outline__group">
                  <p className="outline__label" id={`outline-${part}`}>
                    {label}
                  </p>
                  <ol aria-labelledby={`outline-${part}`}>
                    {items.map((i) => (
                      <li key={i}>
                        <Link
                          to={i === 0 ? '?' : `?step=${i + 1}`}
                          className={`outline__link${isDone(i) ? ' is-done' : ''}`}
                          aria-current={i === index ? 'step' : undefined}
                          preventScrollReset
                          onClick={leave}
                        >
                          <span className="outline__dot" aria-hidden="true" />
                          <span>
                            {stepTitle(lesson.steps[i] as Step)}
                            {isDone(i) && <span className="visually-hidden"> (done)</span>}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                </div>
              )
            })}
          </nav>
          <p className="player__source">
            Checked against: {source?.title ?? lesson.source.id},{' '}
            {lesson.source.sections.join(', ')}
          </p>
        </aside>

        <section className="player__main" aria-labelledby="step-title" ref={mainRef}>
          <p className="player__kind">
            {PARTS.find((p) => p.part === step.part)?.label} · step {index + 1} of {total}
          </p>
          <h2 id="step-title" ref={titleRef} tabIndex={-1} className="player__step-title">
            {stepTitle(step)}
          </h2>

          <StepBody
            key={index}
            step={step}
            index={index}
            lessonId={lesson.id}
            onQuickCheck={(result) => {
              answered(quickCheckId(lesson.id, index), result)
              markComplete(index)
            }}
            onCheckQuestion={(j, result) => {
              const id = checkQuestionId(lesson.id, index, j)
              answered(id, result)
              const next = new Set(checkAnswered).add(id)
              setCheckAnswered(next)
              if (
                step.part === 'check' &&
                step.questions.every((_, k) => next.has(checkQuestionId(lesson.id, index, k)))
              ) {
                markComplete(index)
              }
            }}
          />

          <nav className="player__nav" aria-label="Step navigation">
            {index > 0 ? (
              <button type="button" className="btn" onClick={() => go(index - 1)}>
                Back
              </button>
            ) : (
              <span />
            )}
            {isLast ? (
              <button type="button" className="btn btn--solid" onClick={finish}>
                Finish lesson
              </button>
            ) : (
              <button type="button" className="btn btn--solid" onClick={() => go(index + 1)}>
                Continue
                <span className="visually-hidden">
                  {' '}
                  to {stepTitle(lesson.steps[index + 1] as Step)}
                  {partOf(index + 1) !== step.part ? ` (${partOf(index + 1)})` : ''}
                </span>
              </button>
            )}
          </nav>
        </section>
      </div>
    </div>
  )
}

interface StepBodyProps {
  step: Step
  index: number
  lessonId: string
  onQuickCheck: (result: QuestionResult) => void
  onCheckQuestion: (index: number, result: QuestionResult) => void
}

function StepBody({ step, index, lessonId, onQuickCheck, onCheckQuestion }: StepBodyProps) {
  const saved = useProgressState().questions
  switch (step.part) {
    case 'learn':
      return (
        <>
          <div className="prose">
            <Markdown>{step.body}</Markdown>
          </div>
          {step.diagram && <Visual id={step.diagram} />}
          <Question
            question={step.check}
            label="Quick check"
            onChecked={onQuickCheck}
            previous={saved[quickCheckId(lessonId, index)]?.answer}
          />
        </>
      )
    case 'see':
      return (
        <>
          <div className="prose">
            <Markdown>{step.body}</Markdown>
          </div>
          <Visual id={step.visual} />
        </>
      )
    case 'check':
      return (
        <>
          <p className="prose">
            Scenario questions, from applying the ideas to choosing between fixes. Check each one on
            its own; every option explains itself once you check.
          </p>
          {step.questions.map((q, j) => (
            <Question
              key={j}
              question={q}
              label={levelLabel(q.level)}
              onChecked={(r) => onCheckQuestion(j, r)}
              previous={saved[checkQuestionId(lessonId, index, j)]?.answer}
            />
          ))}
        </>
      )
    case 'recap':
      return <Cards cards={step.cards} />
  }
}
