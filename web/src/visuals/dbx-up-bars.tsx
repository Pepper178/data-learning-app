import { clock, type Period } from './models/dbx-compute-views'

/** One bar for each period in which compute is on. */
export function UpBars({ label, periods }: { label: string; periods: readonly Period[] }) {
  const longest = Math.max(...periods.map((p) => p.to - p.from))
  return (
    <ul className="bars" aria-label={label}>
      {periods.map((p) => (
        <li key={p.from} className="bar-row" style={{ gridTemplateColumns: '14ch 1fr 7ch' }}>
          <span className="bar-row__name">
            {clock(p.from)} to {clock(p.to)}
          </span>
          <span className="bar-row__track" aria-hidden="true">
            <span
              className="bar-row__fill"
              style={{ width: `${((p.to - p.from) / longest) * 100}%` }}
            />
          </span>
          <span className="bar-row__value">{p.to - p.from} min</span>
        </li>
      ))}
    </ul>
  )
}
