import { Markdown } from '../components/Markdown'
import type { Practice as PracticeContent } from '../content/schema'

/** Where to practise for real, shown instead of a self-lab (dbx components). */
export function Practice({ practice }: { practice: PracticeContent }) {
  return (
    <div className="practice">
      <Markdown>{practice.body}</Markdown>
      <ul className="practice__links">
        {practice.links.map((l, i) => (
          <li key={l.url}>
            <a
              className={i === 0 ? 'btn btn--solid' : 'btn'}
              href={l.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {l.title}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
