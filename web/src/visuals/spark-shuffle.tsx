import { useState } from 'react'

import { Legend, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  CAPTIONS,
  COUNTRIES,
  ownerOf,
  PARTIAL_COUNT,
  partials,
  PARTITIONS,
  REDUCERS,
  ROWS,
  type Country,
} from './models/spark-shuffle'

const CAT: Record<Country, string> = { VN: 'cat-1', US: 'cat-2', DE: 'cat-3', JP: 'cat-4' }

function Chip({
  country,
  children,
  faded,
}: {
  country: Country
  children: string
  faded?: boolean
}) {
  return <span className={`chip ${CAT[country]}${faded ? ' chip--faded' : ''}`}>{children}</span>
}

export default function SparkShuffle() {
  const [step, setStep] = useState(0)

  return (
    <VisualFrame id="spark-shuffle">
      {({ narrow }) => (
        <>
          <p className="viz__stage">Stage 1 · map tasks</p>
          <div className="boxes" data-step={step}>
            {PARTITIONS.map((rows, i) => (
              <section key={i} className="box" aria-label={`Map task ${i}`}>
                <h4 className="box__title">{narrow ? `Map ${i}` : `Map task ${i}`}</h4>
                <div className="box__chips">
                  {step === 0
                    ? rows.map((c, j) => (
                        <Chip key={j} country={c}>
                          {c}
                        </Chip>
                      ))
                    : [...(partials[i] ?? [])].map(([c, n]) => (
                        <Chip key={c} country={c} faded={step >= 2}>
                          {`${c} ${n}`}
                        </Chip>
                      ))}
                </div>
              </section>
            ))}
          </div>

          <p className="viz__arrow" aria-hidden="true">
            {narrow
              ? 'shuffle by hash(country) ↓'
              : 'shuffle: hash(country) picks the reduce task ↓'}
          </p>

          <p className="viz__stage">Stage 2 · reduce tasks</p>
          <div className="boxes boxes--3">
            {REDUCERS.map((r) => {
              const keys = COUNTRIES.filter((c) => ownerOf(c) === r)
              return (
                <section key={r} className="box" aria-label={`Reduce task ${r}`}>
                  <h4 className="box__title">{narrow ? `Reduce ${r}` : `Reduce task ${r}`}</h4>
                  <div className="box__chips">
                    {step < 2 && <span className="box__empty">waiting</span>}
                    {step === 2 &&
                      keys.flatMap((c) =>
                        partials.flatMap((m, i) => {
                          const n = m.get(c)
                          return n ? [<Chip key={`${c}${i}`} country={c}>{`${c} ${n}`}</Chip>] : []
                        }),
                      )}
                    {step === 3 &&
                      keys.map((c) => {
                        const total = partials.reduce((sum, m) => sum + (m.get(c) ?? 0), 0)
                        return (
                          <Chip key={c} country={c}>
                            {`${c} = ${total}`}
                          </Chip>
                        )
                      })}
                  </div>
                </section>
              )
            })}
          </div>

          <div className="readouts">
            <Readout
              value={String(step === 0 ? ROWS : step === 3 ? COUNTRIES.length : PARTIAL_COUNT)}
              label={
                step === 0
                  ? 'rows in stage 1'
                  : step === 3
                    ? 'final totals'
                    : `records to shuffle, not ${ROWS}`
              }
              tone={step === 0 ? 'neutral' : 'good'}
            />
          </div>

          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
          <Legend items={COUNTRIES.map((c) => ({ label: c, swatch: `sw-${CAT[c]}` }))} />
        </>
      )}
    </VisualFrame>
  )
}
