import { Suspense } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'

import { findLesson } from '../content/syllabus'
import { LessonPlayer } from '../player/LessonPlayer'
import { NotFoundPage } from './NotFoundPage'

export function LessonPage() {
  const { '*': lessonId } = useParams()
  const [params] = useSearchParams()
  const found = findLesson(lessonId, params.get('in'))
  if (!found) return <NotFoundPage />
  const { component, lesson } = found
  if (!lesson.available) {
    return (
      <>
        <Link className="crumb" to={`/c/${component.id}`}>
          {component.title}
        </Link>
        <h1 className="page__title">{lesson.title}</h1>
        <p className="page__lead">This lesson is being written.</p>
      </>
    )
  }

  return (
    <Suspense fallback={<p className="muted">Loading lesson…</p>}>
      <LessonPlayer
        key={`${component.id}:${lesson.id}`}
        component={component}
        lesson={lesson}
        lessonCount={component.lessonCount}
      />
    </Suspense>
  )
}
