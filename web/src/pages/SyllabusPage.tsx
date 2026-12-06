import { useEffect } from 'react'
import { Link } from 'react-router'

import { componentBundle } from '../content/bundle'
import { finalSummary } from '../final/bundle'

import { MasteryRing } from '../components/MasteryRing'
import {
  componentsOf,
  findLesson,
  getSyllabus,
  lessonsOf,
  type ComponentInfo,
  type SyllabusId,
} from '../content/syllabus'
import { useProgressState } from '../progress/context'
import { useComponentMastery } from '../progress/hooks'
import type { ProgressState } from '../progress/state'

/** The lesson of this syllabus the learner touched last and has not finished. */
function lastOpenLesson(state: ProgressState, syllabus: SyllabusId) {
  const open = Object.entries(state.lessons)
    // steps > 0: the learner opened it (passing the exam alone also creates a record).
    .filter(([, l]) => !l.completedAt && l.steps > 0)
    .sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt))
  for (const [id, record] of open) {
    const found = findLesson(id)
    if (found?.lesson.available && found.component.syllabus === syllabus) {
      return { ...found, step: record.step }
    }
  }
  return undefined
}

export function SyllabusPage({ syllabus }: { syllabus: SyllabusId }) {
  const info = getSyllabus(syllabus)
  const list = componentsOf(syllabus)
  const state = useProgressState()
  const resume = lastOpenLesson(state, syllabus)
  const first = list[0]
  const firstLesson = first ? lessonsOf(first)[0] : undefined
  const resumeComponent = resume?.component.id

  // "Continue" opens a lesson directly: fetch its content ahead of the click.
  useEffect(() => {
    if (resumeComponent) void componentBundle(resumeComponent)
  }, [resumeComponent])

  return (
    <>
      <h1 className="page__title">{info.title}</h1>
      <p className="page__lead">{info.summary}</p>

      {resume ? (
        <section className="continue" aria-labelledby="continue-title">
          <div>
            <p className="continue__label">Continue where you left off</p>
            <h2 id="continue-title" className="continue__title">
              {resume.lesson.title}
            </h2>
            <p className="muted">
              {resume.component.title} · lesson {resume.lesson.number} of{' '}
              {resume.component.lessonCount}
            </p>
          </div>
          <Link
            className="btn btn--solid"
            to={`/l/${resume.lesson.id}${resume.step > 0 ? `?step=${resume.step + 1}` : ''}`}
          >
            Continue<span className="visually-hidden"> {resume.lesson.title}</span>
          </Link>
        </section>
      ) : (
        first &&
        firstLesson && (
          <section className="continue" aria-labelledby="continue-title">
            <div>
              <p className="continue__label">Start here</p>
              <h2 id="continue-title" className="continue__title">
                {first.title}
              </h2>
              <p className="muted">
                {firstLesson.title} of {first.lessonCount}
              </p>
            </div>
            <Link className="btn btn--solid" to={`/c/${first.id}`}>
              {`Start with ${first.title}`}
            </Link>
          </section>
        )
      )}

      <h2 className="visually-hidden">Components in order</h2>
      <ol className="path">
        {list.map((c) => (
          <ComponentNode key={c.id} component={c} />
        ))}
      </ol>
      <FinalCard syllabus={syllabus} />
    </>
  )
}

function FinalCard({ syllabus }: { syllabus: SyllabusId }) {
  const { live, bankSize } = finalSummary(syllabus)
  // While the bank grows, a test holds every question written so far (up to 50).
  const size = Math.min(50, bankSize)
  return (
    <section className="continue final-card" aria-labelledby="final-card-title">
      <div>
        <p className="continue__label">After the last component</p>
        <h2 id="final-card-title" className="continue__title">
          Final test
        </h2>
        <p className="muted">
          {live && size < 50
            ? `${size} real-case questions for now, from the components written so far.`
            : `50 real-case questions, drawn fresh for every attempt.${live ? '' : ' Coming soon.'}`}
        </p>
      </div>
      <Link className="btn" to={`/${syllabus}/final`}>
        {live ? 'Open the final test' : 'See what it covers'}
      </Link>
    </section>
  )
}

function ComponentNode({ component: c }: { component: ComponentInfo }) {
  const mastered = useComponentMastery(c)
  const ready = lessonsOf(c).filter((l) => l.available).length
  return (
    <li className="path__item">
      <Link className="path__node" to={`/c/${c.id}`}>
        <span className="path__ring">
          <MasteryRing percent={mastered} size={52} decorative />
        </span>
        <span className="path__text">
          <span className="path__title">{c.title}</span>
          <span className="path__meta">
            {c.lessonCount} lessons
            <span className="visually-hidden">, {mastered}% mastered</span>
          </span>
        </span>
        <span className="tag">{ready === 0 ? 'Planned' : `${ready} ready`}</span>
      </Link>
    </li>
  )
}
