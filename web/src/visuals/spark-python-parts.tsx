// The small views of the PySpark lessons.
import { Worked } from './model-parts'
import {
  dayZone,
  explodeRows,
  jobLayers,
  nullLogic,
  pythonBatches,
  rankTies,
  readMode,
  whenOrder,
} from './models/spark-python'

const same = <T extends string>(value: T) => ({ value, label: value })
const CODE = 'PySpark, shortened'

export const SparkReadModes = () => (
  <Worked
    id="spark-read-modes"
    label="mode"
    options={[same('PERMISSIVE'), same('DROPMALFORMED'), same('FAILFAST')]}
    view={readMode}
    codeLabel={CODE}
  />
)

export const SparkNullLogic = () => (
  <Worked
    id="spark-null-logic"
    label="status is"
    options={[
      { value: 'null', label: 'NULL' },
      { value: 'open', label: 'open' },
      { value: 'paid', label: 'paid' },
    ]}
    view={nullLogic}
    codeLabel={CODE}
  />
)

export const SparkWhenOrder = () => (
  <Worked
    id="spark-when-order"
    label="amount is"
    options={[same('150'), same('50'), same('5'), { value: 'null', label: 'NULL' }]}
    view={whenOrder}
    codeLabel={CODE}
  />
)

export const SparkDayZone = () => (
  <Worked
    id="spark-day-zone"
    label="Session time zone"
    options={[
      { value: 'UTC', label: 'UTC' },
      { value: 'Asia/Ho_Chi_Minh', label: 'Hanoi' },
      { value: 'America/New_York', label: 'New York' },
    ]}
    view={dayZone}
    codeLabel={CODE}
  />
)

export const SparkRankTies = () => (
  <Worked
    id="spark-rank-ties"
    label="Function"
    options={[same('row_number'), same('rank'), same('dense_rank')]}
    view={rankTies}
    codeLabel={CODE}
  />
)

export const SparkExplodeRows = () => (
  <Worked
    id="spark-explode-rows"
    label="Function"
    options={[same('explode'), same('explode_outer'), same('posexplode')]}
    view={explodeRows}
    codeLabel={CODE}
  />
)

export const SparkPythonBatches = () => (
  <Worked
    id="spark-python-batches"
    label="Written as"
    options={[
      { value: 'udf', label: 'udf' },
      { value: 'pandas', label: 'pandas_udf' },
      { value: 'builtin', label: 'built-in function' },
    ]}
    view={pythonBatches}
    codeLabel={CODE}
  />
)

export const SparkJobLayers = () => (
  <Worked
    id="spark-job-layers"
    label="Run"
    options={[
      { value: 'prod', label: 'in production' },
      { value: 'test', label: 'in a test' },
    ]}
    view={jobLayers}
    codeLabel="Command"
  />
)
