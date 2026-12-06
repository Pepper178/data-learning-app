import { useState } from 'react'

import { Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  captions,
  INDEX_LEVELS,
  lastLevel,
  pagesRead,
  planNode,
  type Level,
} from './models/pg-btree-lookup'

const CAT: Record<Level['kind'], string> = { index: 'cat-1', heap: 'cat-3', vm: 'cat-2' }

export default function PgBtreeLookup() {
  const [step, setStep] = useState(0)
  const [covering, setCovering] = useState(false)
  const levels = [...INDEX_LEVELS, lastLevel(covering)]
  const read = pagesRead(step, covering)

  return (
    <VisualFrame id="pg-btree-lookup">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Index includes total" pressed={covering} onChange={setCovering} />
          </div>
          <ol className="boxes" aria-label="Pages on the lookup path">
            {levels.map((l, i) => {
              const reached = step > i
              return (
                <li key={`${i}-${l.name}`} className="box">
                  <h4 className="box__title">
                    {i + 1}. {l.name}
                  </h4>
                  <div className="box__chips">
                    {reached ? (
                      <span className={`chip chip--wrap ${CAT[l.kind]}`}>{l.content}</span>
                    ) : (
                      <span className="box__empty">not read yet</span>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>

          <div className="readouts">
            <Readout value={String(read.index)} label="index pages read" />
            <Readout
              value={String(read.heap)}
              label="heap pages read"
              tone={step >= 5 ? (read.heap === 0 ? 'good' : 'neutral') : 'neutral'}
            />
            <Readout value={planNode(covering)} label="plan node" />
          </div>

          <StepPlayer captions={captions(covering)} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
