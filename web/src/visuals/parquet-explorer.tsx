import { useState } from 'react'

import { CheckList, Choice, Legend, Readout, Slider } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'
import {
  bytesRead,
  captions,
  type Column,
  COLUMNS,
  dateRange,
  dayName,
  formatBytes,
  keeps,
  LAST_DAY,
  neededColumns,
  type Order,
  ROW_GROUPS,
  SIZES,
  totalBytes,
} from './models/parquet-explorer'

// ---------- drawing ----------

const FONT = 13
/** Approximate advance width of a 13 px bold character, for fitting labels. */
const CHAR_W = 8.2

function fit(width: number, candidates: readonly string[]): string {
  return candidates.find((c) => c.length * CHAR_W <= width - 6) ?? ''
}

const COLUMN_LABELS: Record<Column, readonly string[]> = {
  order_id: ['order_id', 'id', 'i'],
  event_date: ['event_date', 'date', 'd'],
  country: ['country', 'ctry', 'c'],
  amount: ['amount', 'amt', 'a'],
}

interface FileSvgProps {
  width: number
  narrow: boolean
  order: Order
  day: number
  needed: ReadonlySet<Column>
  step: number
  selected: number
}

function FileSvg({ width, narrow, order, day, needed, step, selected }: FileSvgProps) {
  const W = Math.max(280, width)
  const padL = narrow ? 14 : 44
  const foot = narrow ? 40 : 92
  const tail = narrow ? 14 : 56
  const gap = narrow ? 3 : 6
  const rgW = (W - padL - foot - tail - 11 * gap) / ROW_GROUPS
  const top = 50
  const ch = narrow ? 30 : 34
  const x0 = padL + gap
  const chunksBottom = top + ch * 4
  const rangeY = chunksBottom + 16
  const decisionY = rangeY + 22
  const axisTitleY = (narrow ? rangeY : decisionY) + 26
  const filterY = axisTitleY + 22
  const H = filterY + 10
  const judged = step >= 3
  const kept = Array.from({ length: ROW_GROUPS }, (_, rg) => keeps(order, rg, day))
  const keptCount = kept.filter(Boolean).length

  const footX = x0 + ROW_GROUPS * (rgW + gap)
  const tailX = footX + foot + gap
  const axisX = x0
  const axisW = ROW_GROUPS * (rgW + gap) - gap
  const dayX = axisX + (day / LAST_DAY) * axisW
  const filterText = `filter: ${dayName(day)}`
  const filterHalf = (filterText.length * CHAR_W) / 2
  const filterLabelX = Math.min(Math.max(dayX, axisX + filterHalf), axisX + axisW - filterHalf)

  const summary =
    `Parquet file with ${ROW_GROUPS} row groups. ` +
    (judged
      ? `${keptCount} of ${ROW_GROUPS} row groups can contain ${dayName(day)} and are read; ${ROW_GROUPS - keptCount} are skipped.`
      : `Filter date ${dayName(day)}.`)

  return (
    <svg
      className="pq"
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={summary}
      fontSize={FONT}
    >
      <text x={0} y={18} className="pq__muted">
        Byte order in the file →
      </text>

      <rect x={0} y={top} width={padL} height={ch * 4} rx={6} className="pq__magic" />
      {!narrow && (
        <text x={padL / 2} y={top + ch * 2 + 4} textAnchor="middle" className="pq__muted pq__bold">
          {fit(padL, ['PAR1'])}
        </text>
      )}

      {Array.from({ length: ROW_GROUPS }, (_, rg) => {
        const x = x0 + rg * (rgW + gap)
        const keep = kept[rg]
        const [min, max] = dateRange(order, rg)
        const sx = (d: number) => x + 3 + (d / LAST_DAY) * (rgW - 6)
        return (
          <g key={rg} data-rg={rg}>
            <text
              x={x + rgW / 2}
              y={top - 8}
              textAnchor="middle"
              className={`pq__bold ${selected === rg ? 'pq__ink' : 'pq__muted'}`}
            >
              {fit(rgW + gap, [`RG${rg}`, String(rg)])}
            </text>
            {COLUMNS.map((c, j) => {
              let state = 'idle'
              if (judged && !keep) state = 'skip'
              if (step >= 4 && keep) state = needed.has(c) ? 'read' : 'unneeded'
              const label = fit(rgW, COLUMN_LABELS[c])
              return (
                <g key={c}>
                  <rect
                    x={x}
                    y={top + j * ch}
                    width={rgW}
                    height={ch - 3}
                    rx={5}
                    className={`pq__chunk pq__chunk--${state}${selected === rg ? ' is-selected' : ''}`}
                  />
                  {label && (
                    <text
                      x={x + rgW / 2}
                      y={top + j * ch + (ch - 3) / 2 + 4.5}
                      textAnchor="middle"
                      className={`pq__bold pq__chunk-label pq__chunk-label--${state}`}
                    >
                      {label}
                    </text>
                  )}
                </g>
              )
            })}
            <line x1={x + 3} x2={x + rgW - 3} y1={rangeY} y2={rangeY} className="pq__range-track" />
            <line
              x1={sx(min)}
              x2={Math.max(sx(max), sx(min) + 2)}
              y1={rangeY}
              y2={rangeY}
              className={`pq__range ${judged ? (keep ? 'pq__range--read' : 'pq__range--skip') : ''}`}
            />
            {judged && !narrow && (
              <text
                x={x + rgW / 2}
                y={decisionY}
                textAnchor="middle"
                className={`pq__bold ${keep ? 'pq__good' : 'pq__bad'}`}
              >
                {fit(rgW + gap, [keep ? 'read' : 'skip'])}
              </text>
            )}
          </g>
        )
      })}

      <rect
        x={footX}
        y={top}
        width={foot}
        height={ch * 4}
        rx={6}
        className={`pq__footer${step >= 2 ? ' is-read' : ''}`}
      />
      <text
        x={footX + foot / 2}
        y={top + ch * 2 + 4}
        textAnchor="middle"
        className={`pq__bold ${step >= 2 ? 'pq__on-em' : 'pq__ink'}`}
      >
        {fit(foot, ['Footer', 'F'])}
      </text>

      <rect
        x={tailX}
        y={top}
        width={Math.max(0, W - tailX)}
        height={ch * 4}
        rx={6}
        className={`pq__magic${step >= 1 ? ' is-read' : ''}`}
      />
      {!narrow && (
        <text
          x={tailX + (W - tailX) / 2}
          y={top + ch * 2 + 4}
          textAnchor="middle"
          className={`pq__bold ${step >= 1 ? 'pq__on-em' : 'pq__muted'}`}
        >
          {fit(W - tailX, ['PAR1'])}
        </text>
      )}

      <line
        x1={dayX}
        x2={dayX}
        y1={chunksBottom + 4}
        y2={rangeY + 10}
        className="pq__filter-line"
      />
      <text x={axisX} y={axisTitleY} className="pq__muted">
        {narrow ? 'Date range per row group' : 'Date range per row group, Jan → Dec'}
      </text>
      <text x={filterLabelX} y={filterY} textAnchor="middle" className="pq__bold pq__ink">
        {filterText}
      </text>
    </svg>
  )
}

export default function ParquetExplorer() {
  const [order, setOrder] = useState<Order>('sorted')
  const [day, setDay] = useState(73)
  const [columns, setColumns] = useState<ReadonlySet<Column>>(new Set<Column>(['amount']))
  const [step, setStep] = useState(0)
  const [selected, setSelected] = useState(2)

  const needed = neededColumns(columns)
  const total = totalBytes(order)
  const read = bytesRead(order, day, columns, step)
  const kept = Array.from({ length: ROW_GROUPS }, (_, rg) => keeps(order, rg, day))
  const keptCount = kept.filter(Boolean).length
  const z = SIZES[order]

  return (
    <VisualFrame id="parquet-explorer">
      {({ width, narrow }) => (
        <>
          <div className="controls">
            <Choice
              label="Row order when written"
              options={[
                { value: 'sorted', label: narrow ? 'Sorted' : 'Sorted by event_date' },
                { value: 'random', label: 'Random' },
              ]}
              value={order}
              onChange={setOrder}
            />
            <Slider
              label="WHERE event_date ="
              min={0}
              max={LAST_DAY}
              value={day}
              onChange={setDay}
              format={dayName}
            />
            <CheckList
              label="SELECT columns"
              options={COLUMNS}
              value={columns}
              onChange={setColumns}
            />
          </div>

          <div className="pq__wrap">
            <FileSvg
              width={width - 2}
              narrow={narrow}
              order={order}
              day={day}
              needed={needed}
              step={step}
              selected={selected}
            />
          </div>
          {narrow && (
            <p className="viz__note">
              Chunks top to bottom: order_id, event_date, country, amount. F is the footer.
            </p>
          )}

          <StepPlayer captions={captions(order)} step={step} onStep={setStep} />

          <div className="readouts">
            <Readout
              value={formatBytes(read)}
              label={`read of ${formatBytes(total)} (${((read / total) * 100).toFixed(1)}%)`}
              tone={step >= 4 ? (read / total < 0.2 ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={step >= 3 ? `${keptCount} of ${ROW_GROUPS}` : '–'}
              label="row groups read"
              tone={step >= 3 ? (keptCount < ROW_GROUPS ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={
                step >= 4 ? `${keptCount * needed.size} of ${ROW_GROUPS * COLUMNS.length}` : '–'
              }
              label="column chunks read"
            />
          </div>

          <Legend
            items={[
              { label: 'Read', swatch: 'sw-em' },
              { label: 'Skipped by min/max', swatch: 'sw-pk' },
              { label: 'Not needed', swatch: 'sw-off' },
            ]}
          />

          <div className="pq__tables">
            <div className="table-wrap">
              <table className="table">
                <caption className="pq__caption">Footer statistics per row group</caption>
                <thead>
                  <tr>
                    <th scope="col">Row group</th>
                    <th scope="col">event_date min</th>
                    <th scope="col">max</th>
                    <th scope="col">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {kept.map((keep, rg) => {
                    const [min, max] = dateRange(order, rg)
                    return (
                      <tr key={rg} className={selected === rg ? 'is-selected' : undefined}>
                        <th scope="row">
                          <button
                            type="button"
                            className="link-button"
                            aria-pressed={selected === rg}
                            onClick={() => setSelected(rg)}
                          >
                            RG{rg}
                          </button>
                        </th>
                        <td>{dayName(min)}</td>
                        <td>{dayName(max)}</td>
                        <td>
                          {step >= 3 ? (
                            <span className={keep ? 'ok' : 'no'}>{keep ? 'read' : 'skip'}</span>
                          ) : (
                            '–'
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table className="table">
                <caption className="pq__caption">RG{selected} column chunks (compressed)</caption>
                <tbody>
                  {COLUMNS.map((c) => (
                    <tr key={c}>
                      <th scope="row">
                        {c} {needed.has(c) && <span className="ok">needed</span>}
                      </th>
                      <td>{formatBytes(z[c])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="viz__note">
                Encodings: PLAIN, RLE, RLE_DICTIONARY · Codec: SNAPPY · 100,000 rows
              </p>
            </div>
          </div>
        </>
      )}
    </VisualFrame>
  )
}
