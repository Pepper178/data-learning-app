import { Suspense } from 'react'
import { Link, useParams } from 'react-router'

import { PageTitle } from '../components/PageTitle'
import { findLesson } from '../content/syllabus'
import { LessonPlayer } from '../player/LessonPlayer'
import { NotFoundPage } from './NotFoundPage'

export function LessonPage() {
  const { '*': lessonId } = useParams()
  const found = findLesson(lessonId)
  if (!found) return <NotFoundPage />
  const { component, lesson } = found
  const title = `${lesson.title} · ${component.code} ${component.title}`

  if (!lesson.available) {
    return (
      <>
        <PageTitle>{title}</PageTitle>
        <Link className="crumb" to={`/c/${component.id}`}>
          {component.code} {component.title}
        </Link>
        <h1 className="page__title">{lesson.title}</h1>
        <p className="page__lead">This lesson is being written.</p>
      </>
    )
  }

  return (
    <>
      <PageTitle>{title}</PageTitle>
      <Suspense fallback={<p className="muted">Loading lesson…</p>}>
        <LessonPlayer
          key={lesson.id}
          component={component}
          lesson={lesson}
          lessonCount={component.lessonCount}
        />
      </Suspense>
    </>
  )
}
