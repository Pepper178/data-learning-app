interface CodePanelProps {
  /** What the code is, e.g. "compose.yml" or "Traefik route". */
  label: string
  lines: readonly string[]
  /** Index (or indexes) of the line(s) the visual's current step is about. */
  current?: number | readonly number[]
}

/**
 * The code a visual simulates. The current line gets a marker and bold text (never
 * colour alone), and a screen-reader note.
 */
export function CodePanel({ label, lines, current }: CodePanelProps) {
  const on = new Set(typeof current === 'number' ? [current] : (current ?? []))
  return (
    <figure className="code-panel">
      <figcaption className="viz__note">{label}</figcaption>
      <pre className="viz__code code-panel__pre">
        <code>
          {lines.map((line, i) =>
            on.has(i) ? (
              <span key={i} className="code-panel__line is-current">
                <span className="code-panel__mark" aria-hidden="true">
                  ▶
                </span>
                <strong>{line}</strong>
                <span className="visually-hidden"> (current line)</span>
                {'\n'}
              </span>
            ) : (
              <span key={i} className="code-panel__line">
                <span className="code-panel__mark" aria-hidden="true" />
                {line}
                {'\n'}
              </span>
            ),
          )}
        </code>
      </pre>
    </figure>
  )
}
