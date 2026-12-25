export interface Fact {
  name: string
  value: string
}

interface InspectorProps {
  label: string
  facts: readonly Fact[]
  /** The same facts before the last event; changed ones are marked and show the old value. */
  before?: readonly Fact[] | null
}

/** The internal values behind the picture, and which of them the last event changed. */
export function Inspector({ label, facts, before }: InspectorProps) {
  const old = new Map(before?.map((f) => [f.name, f.value]))
  return (
    <div role="group" aria-label={label}>
      <p className="viz__stage">{label}</p>
      <dl className="inspector">
        {facts.map(({ name, value }) => {
          const was = old.get(name)
          const changed = was !== undefined && was !== value
          return (
            <div key={name} className={`inspector__row${changed ? ' is-changed' : ''}`}>
              <dt>{name}</dt>
              <dd>
                {value}
                {changed && <span className="inspector__was"> (was {was})</span>}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
