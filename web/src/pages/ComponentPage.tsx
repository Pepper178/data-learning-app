import { useEffect } from 'react'
import { Link, useParams } from 'react-router'

import { componentBundle } from '../content/bundle'

import { LessonRing } from '../components/LessonStatus'
import { MasteryRing } from '../components/MasteryRing'
import {
  findComponent,
  getSyllabus,
  hasPracticeOnly,
  lessonHref,
  lessonsOf,
  type ComponentInfo,
  type LessonInfo,
} from '../content/syllabus'
import { useComponentMastery, useLessonMastery } from '../progress/hooks'
import { MASTERY_LABEL } from '../progress/mastery'
import { NotFoundPage } from './NotFoundPage'

export function ComponentPage() {
  const { componentId } = useParams()
  const component = findComponent(componentId)
  if (!component) return <NotFoundPage />
  return <ComponentView component={component} />
}

function ComponentView({ component }: { component: ComponentInfo }) {
  const syllabus = getSyllabus(component.syllabus)
  const lessons = lessonsOf(component)
  const mastered = useComponentMastery(component)
  const base = `/c/${component.id}`

  // Fetch the lesson content now, so opening a lesson does not wait for it.
  useEffect(() => {
    void componentBundle(component.id)
  }, [component.id])

  return (
    <>
      <Link className="crumb" to={syllabus.path}>
        {syllabus.title}
      </Link>
      <h1 className="page__title">{component.title}</h1>
      <div className="component-head">
        <MasteryRing percent={mastered} size={52} />
        <p className="page__lead">
          {component.lessonCount} lessons · Source: {component.source.title}
        </p>
      </div>

      <h2 className="section-title">Lessons</h2>
      <ol className="lessons">
        {lessons.map((l) => (
          <LessonRow key={l.id} lesson={l} component={component} />
        ))}
      </ol>

      <h2 className="section-title">Practice</h2>
      <div className="extras">
        <Link className="card" to={`${base}/exam`}>
          <span className="card__title">Exam</span>
          <span className="card__meta">15 questions, five levels</span>
        </Link>
        {hasPracticeOnly(component.id) ? (
          <Link className="card" to={`${base}/lab`}>
            <span className="card__title">Practice</span>
            <span className="card__meta">Try it in a free Databricks workspace</span>
          </Link>
        ) : (
          <Link className="card" to={`${base}/lab`}>
            <span className="card__title">Self-lab</span>
            <span className="card__meta">Step-by-step commands to run yourself</span>
          </Link>
        )}
        <Link className="card" to={`${base}/cheatsheet`}>
          <span className="card__title">Cheat sheet</span>
          <span className="card__meta">The essentials on one page</span>
        </Link>
      </div>
    </>
  )
}

function LessonRow({ lesson, component }: { lesson: LessonInfo; component: ComponentInfo }) {
  const mastery = useLessonMastery(lesson.id)
  return (
    <li>
      <Link className="lesson-row" to={lessonHref(lesson, component)}>
        <LessonRing mastery={mastery} />
        <span className="lesson-row__title">
          {lesson.title}
          <span className="visually-hidden">
            , {mastery ? MASTERY_LABEL[mastery].toLowerCase() : 'not started'}
          </span>
        </span>
        <span className="lesson-row__tags">
          {mastery && (
            <span className="tag tag--level" aria-hidden="true">
              {MASTERY_LABEL[mastery]}
            </span>
          )}
          {lesson.shared && (
            <span className="tag tag--shared">
              From {findComponent(lesson.shared.home)?.code ?? lesson.shared.home}
            </span>
          )}
          <span className="tag">{lesson.available ? `${lesson.minutes} min` : 'Planned'}</span>
        </span>
      </Link>
    </li>
  )
}
