import { useState } from 'react'

import { Markdown } from '../components/Markdown'
import type { Lab } from '../content/schema'

function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('')

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard API unavailable')
      await navigator.clipboard.writeText(text)
      setStatus('Copied.')
    } catch {
      setStatus('Could not copy. Select the command and copy it by hand.')
    }
  }

  return (
    <span className="copy">
      <button
        type="button"
        className="btn"
        aria-label={`Copy ${label}`}
        onClick={() => void copy()}
      >
        Copy
      </button>
      <span className="copy__status" role="status">
        {status}
      </span>
    </span>
  )
}

export function LabSteps({ lab }: { lab: Lab }) {
  const [done, setDone] = useState<ReadonlySet<number>>(new Set())
  const toggle = (i: number) =>
    setDone((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  return (
    <>
      <p className="page__lead">
        Run each step on your own machine. Compare your output with the expected output, then tick
        the step. {done.size} of {lab.steps.length} done.
      </p>
      <ol className="lab">
        {lab.steps.map((step, i) => (
          <li key={i} className="lab__step">
            <h2 className="lab__title">
              <span className="lab__n">Step {i + 1}</span> {step.title}
            </h2>
            <div className="prose">
              <Markdown>{step.purpose}</Markdown>
            </div>
            <div className="lab__block">
              <div className="lab__label">
                <span>Command</span>
                <CopyButton text={step.command} label={`step ${i + 1} command`} />
              </div>
              {/* Focusable, so a long line can be scrolled with the arrow keys (axe
                  scrollable-region-focusable, WCAG 2.1.1). */}
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
              <pre tabIndex={0}>
                <code>{step.command}</code>
              </pre>
            </div>
            <div className="lab__block">
              <div className="lab__label">
                <span>Expected output</span>
              </div>
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
              <pre tabIndex={0}>
                <code>{step.expected}</code>
              </pre>
            </div>
            <label className="lab__done">
              <input type="checkbox" checked={done.has(i)} onChange={() => toggle(i)} />
              Done with step {i + 1}
            </label>
          </li>
        ))}
      </ol>
    </>
  )
}
