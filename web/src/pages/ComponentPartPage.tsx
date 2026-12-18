import { Suspense, use } from 'react'
import { Link, useParams } from 'react-router'

import { componentBundle } from '../content/bundle'
import type { ComponentBundle } from '../content/content-types'
import { findComponent, hasPracticeOnly, type ComponentInfo } from '../content/syllabus'
import { Cards } from '../player/Cards'
import { Exam } from '../player/Exam'
import { LabSteps } from '../player/LabSteps'
import { Practice } from '../player/Practice'
import { NotFoundPage } from './NotFoundPage'

const PARTS = {
  exam: { title: 'Exam', missing: 'The component exam is being written.' },
  lab: { title: 'Self-lab', missing: 'The self-lab is being written.' },
  cheatsheet: { title: 'Cheat sheet', missing: 'The cheat sheet is being written.' },
} as const

export type ComponentPart = keyof typeof PARTS

export function ComponentPartPage({ part }: { part: ComponentPart }) {
  const { componentId } = useParams()
  const component = findComponent(componentId)
  if (!component) return <NotFoundPage />
  const practiceOnly = part === 'lab' && hasPracticeOnly(component.id)
  const { missing } = PARTS[part]
  const title = practiceOnly ? 'Practice' : PARTS[part].title
  const promise = componentBundle(component.id)

  return (
    <div className={`part part--${part}`}>
      <Link className="crumb" to={`/c/${component.id}`}>
        {component.title}
      </Link>
      <h1 className="page__title">{title}</h1>
      {promise ? (
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <PartBody part={part} component={component} promise={promise} missing={missing} />
        </Suspense>
      ) : (
        <p className="page__lead">{missing}</p>
      )}
    </div>
  )
}

interface PartBodyProps {
  part: ComponentPart
  component: ComponentInfo
  promise: Promise<ComponentBundle>
  missing: string
}

function PartBody({ part, component, promise, missing }: PartBodyProps) {
  const bundle = use(promise)
  return <PartView part={part} component={component} bundle={bundle} missing={missing} />
}

interface PartViewProps {
  part: ComponentPart
  component: ComponentInfo
  bundle: ComponentBundle
  missing: string
}

/** Renders one part from loaded content; exported for tests with fixture bundles. */
export function PartView({ part, component, bundle, missing }: PartViewProps) {
  switch (part) {
    case 'exam':
      return bundle.exam ? (
        <Exam componentId={component.id} exam={bundle.exam} />
      ) : (
        <p className="page__lead">{missing}</p>
      )
    case 'lab':
      if (bundle.lab) return <LabSteps lab={bundle.lab} />
      if (bundle.practice) return <Practice practice={bundle.practice} />
      return <p className="page__lead">{missing}</p>
    case 'cheatsheet':
      return bundle.cheatsheet ? (
        <>
          <p className="no-print">
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
          </p>
          <Cards cards={bundle.cheatsheet.cards} />
        </>
      ) : (
        <p className="page__lead">{missing}</p>
      )
  }
}
