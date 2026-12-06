import { useState } from 'react'

import { Legend, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  CAPTIONS,
  count,
  formatBytes,
  freeBytes,
  STEPS,
  type PageState,
  type Slot,
} from './models/pg-page-layout'

const CAT: Record<Slot['state'], string> = { live: 'cat-1', dead: 'cat-3', redirect: 'cat-2' }

function tupleText(s: Slot): string {
  if (s.state === 'redirect') return `(0,${s.lp}) → (0,4)`
  const suffix = s.state === 'dead' ? ', dead' : s.toast ? ' + TOAST pointer' : ''
  return `(0,${s.lp}) ${s.label}${suffix}`
}

export default function PgPageLayout() {
  const [step, setStep] = useState(0)
  const page = STEPS[step] as PageState
  const tuples = page.slots.filter((s) => s.state !== 'redirect')

  return (
    <VisualFrame id="pg-page-layout">
      {({ narrow }) => (
        <>
          <p className="viz__stage">orders · page 0 (8 kB)</p>
          <div className="boxes" data-step={step}>
            <section className="box" aria-label="Line pointers">
              <h4 className="box__title">{narrow ? 'Pointers' : 'Line pointers'}</h4>
              <div className="box__chips">
                {page.slots.length === 0 && <span className="box__empty">none yet</span>}
                {page.slots.map((s) => (
                  <span
                    key={s.lp}
                    className={`chip ${CAT[s.state]}${s.state === 'dead' ? ' chip--faded' : ''}`}
                  >
                    {s.state === 'redirect' ? `${s.lp} → 4` : String(s.lp)}
                  </span>
                ))}
              </div>
            </section>
            <section className="box" aria-label="Tuples">
              <h4 className="box__title">Tuples</h4>
              <div className="box__chips">
                {tuples.length === 0 && <span className="box__empty">none yet</span>}
                {[...page.slots].reverse().map((s) =>
                  s.state === 'redirect' ? null : (
                    <span
                      key={s.lp}
                      className={`chip chip--wrap ${CAT[s.state]}${s.state === 'dead' ? ' chip--faded' : ''}`}
                    >
                      {tupleText(s)}
                    </span>
                  ),
                )}
              </div>
            </section>
            <section className="box" aria-label="TOAST table">
              <h4 className="box__title">TOAST table</h4>
              <div className="box__chips">
                {page.toastChunks.length === 0 && <span className="box__empty">empty</span>}
                {page.toastChunks.map((c) => (
                  <span key={c} className="chip chip--wrap cat-4">
                    {`order 5 note, ${c}`}
                  </span>
                ))}
              </div>
            </section>
          </div>

          <div className="readouts">
            <Readout value={formatBytes(freeBytes(page))} label="free on the page" />
            <Readout value={String(page.slots.length)} label="line pointers" />
            <Readout value={String(count(page, 'live'))} label="live tuples" tone="good" />
            <Readout
              value={String(count(page, 'dead'))}
              label="dead tuples"
              tone={count(page, 'dead') > 0 ? 'bad' : 'neutral'}
            />
          </div>

          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
          <Legend
            items={[
              { label: 'live tuple', swatch: 'sw-cat-1' },
              { label: 'dead tuple', swatch: 'sw-cat-3' },
              { label: 'redirect', swatch: 'sw-cat-2' },
              { label: 'TOAST chunk', swatch: 'sw-cat-4' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
