import { Link, useParams } from 'react-router'

import { MasteryRing } from '../components/MasteryRing'
import { PageTitle } from '../components/PageTitle'
import { findComponent, getSyllabus, lessonsOf } from '../content/syllabus'
import { NotFoundPage } from './NotFoundPage'

export function ComponentPage() {
  const { componentId } = useParams()
  const component = findComponent(componentId)
  if (!component) return <NotFoundPage />

  const syllabus = getSyllabus(component.syllabus)
  const lessons = lessonsOf(component)
  const base = `/c/${component.id}`

  return (
    <>
      <PageTitle>{`${component.code} ${component.title}`}</PageTitle>
      <Link className="crumb" to={syllabus.path}>
        {syllabus.title}
      </Link>
      <h1 className="page__title">
        {component.code} {component.title}
      </h1>
      <p className="page__lead">
        {component.lessonCount} lessons · Source: {component.source.title}
      </p>

      <h2 className="section-title">Lessons</h2>
      <ol className="lessons">
        {lessons.map((l) => (
          <li key={l.id}>
            <Link className="lesson-row" to={`/l/${l.id}`}>
              <MasteryRing percent={0} size={24} showLabel={false} decorative />
              <span className="lesson-row__title">
                {l.title}
                <span className="visually-hidden">, not started</span>
              </span>
              <span className="tag">{l.available ? `${l.minutes} min` : 'Planned'}</span>
            </Link>
          </li>
        ))}
      </ol>

      <h2 className="section-title">Practice</h2>
      <div className="extras">
        <Link className="card" to={`${base}/exam`}>
          <span className="card__title">Exam</span>
          <span className="card__meta">15 questions, five levels</span>
        </Link>
        <Link className="card" to={`${base}/lab`}>
          <span className="card__title">Self-lab</span>
          <span className="card__meta">Step-by-step commands to run yourself</span>
        </Link>
        <Link className="card" to={`${base}/cheatsheet`}>
          <span className="card__title">Cheat sheet</span>
          <span className="card__meta">The essentials on one page</span>
        </Link>
      </div>
    </>
  )
}
