import { useSearchParams } from 'react-router'

import { Visual } from '../../player/Visual'
import { registry } from '../../visuals/registry'

/** Development only: every registered visual on one page, or those in `?only=id,id`. */
export default function VisualsPage() {
  const only = useSearchParams()[0].get('only')?.split(',')
  return (
    <div className="wrap">
      <h1>Visuals</h1>
      {Object.entries(registry)
        .filter(([id]) => !only || only.includes(id))
        .map(([id, entry]) => (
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
