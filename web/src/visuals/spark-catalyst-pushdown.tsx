import { useState } from 'react'

import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  DAYS,
  FILTER_CODE,
  formatGb,
  note,
  scan,
  type Filter,
} from './models/spark-catalyst-pushdown'

const OPTIONS = [
  { value: 'partition', label: 'order_date =' },
  { value: 'column', label: 'country =' },
  { value: 'udf', label: 'Python UDF' },
] as const

export default function SparkCatalystPushdown() {
  const [filter, setFilter] = useState<Filter>('partition')
  const [narrow, setNarrow] = useState(false)
  const s = scan(filter, narrow)
  const select = narrow ? '.select("order_id", "total")' : ''

  return (
    <VisualFrame id="spark-catalyst-pushdown">
      {() => (
        <>
          <div className="controls">
            <Choice label="Filter" options={OPTIONS} value={filter} onChange={setFilter} />
            <Toggle label="Select 2 columns" pressed={narrow} onChange={setNarrow} />
          </div>
          <pre className="viz__code">
            <code>{`orders.filter(${FILTER_CODE[filter]})${select}.explain()`}</code>
          </pre>
          <p className="viz__stage">Physical plan, scan node</p>
          <pre className="viz__code" aria-label="Scan node">
            <code>
              {[
                ...(s.pythonNode
                  ? ['Filter is_day_udf(order_date)', '+- ArrowEvalPython [is_day_udf]']
                  : []),
                `${s.pythonNode ? '   +- ' : ''}FileScan parquet orders`,
                `  PartitionFilters: ${s.partitionFilters}`,
                `  PushedFilters: ${s.pushedFilters}`,
                `  ReadSchema: ${s.readSchema}`,
              ].join('\n')}
            </code>
          </pre>
          <div className="readouts">
            <Readout
              value={`${s.partitionsRead} of ${DAYS}`}
              label="date folders read"
              tone={s.partitionsRead === 1 ? 'good' : 'neutral'}
            />
            <Readout
              value={formatGb(s.gbRead)}
              label="bytes read, at most"
              tone={s.gbRead < 100 ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(filter)} Sizes are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
