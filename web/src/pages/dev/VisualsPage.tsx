import { PageTitle } from '../../components/PageTitle'
import { Visual } from '../../player/Visual'
import { registry } from '../../visuals/registry'

/** Development only: every registered visual on one page, for review at any width. */
export default function VisualsPage() {
  return (
    <div className="wrap">
      <PageTitle>Visuals (dev)</PageTitle>
      <h1>Visuals</h1>
      {Object.entries(registry).map(([id, entry]) => (
        <section key={id} id={id} aria-labelledby={`${id}-h`}>
          <h2 id={`${id}-h`}>
            {id}
            {'placeholder' in entry && entry.placeholder ? ' (placeholder)' : ''}
          </h2>
          <Visual id={id} />
        </section>
      ))}
    </div>
  )
}
