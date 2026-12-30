// The small views of the Python topic.
import { Worked } from './model-parts'
import {
  blockingCall,
  classAttribute,
  csvQuotes,
  encodingPairs,
  mainGuard,
  methodLookup,
  missingKeys,
  runAgain,
  sharedList,
  sqlValues,
  statusAction,
  tryOrder,
  usedGenerator,
} from './models/python-views'

const same = <T extends string>(value: T) => ({ value, label: value })
const CODE = 'Python, shortened'

export const PySharedList = () => (
  <Worked
    id="py-shared-list"
    label="How b is made"
    options={[
      { value: 'name', label: 'b = orders' },
      { value: 'copy', label: 'orders.copy()' },
    ]}
    view={sharedList}
    codeLabel="Python"
  />
)

export const PyMainGuard = () => (
  <Worked
    id="py-main-guard"
    label="How it starts"
    options={[
      { value: 'import', label: 'Import, with guard' },
      { value: 'unguarded', label: 'Import, no guard' },
      { value: 'run', label: 'Run the file' },
    ]}
    view={mainGuard}
    codeLabel={CODE}
  />
)

export const PyClassAttribute = () => (
  <Worked
    id="py-class-attribute"
    label="errors is made in"
    options={[
      { value: 'class', label: 'the class body' },
      { value: 'init', label: '__init__' },
    ]}
    view={classAttribute}
    codeLabel="Python"
  />
)

export const PyMethodLookup = () => (
  <Worked
    id="py-method-lookup"
    label="Call"
    options={[
      { value: 'read', label: 'read()' },
      { value: 'describe', label: 'describe()' },
      { value: 'close', label: 'close()' },
    ]}
    view={methodLookup}
    codeLabel={CODE}
  />
)

export const PyEncodingPairs = () => (
  <Worked
    id="py-encoding-pairs"
    label="Written as, read as"
    options={[
      { value: 'right', label: 'UTF-8, UTF-8' },
      { value: 'mojibake', label: 'UTF-8, Latin-1' },
      { value: 'error', label: 'Latin-1, UTF-8' },
      { value: 'bom', label: 'Excel, UTF-8' },
    ]}
    view={encodingPairs}
    codeLabel="Python"
  />
)

export const PyCsvQuotes = () => (
  <Worked
    id="py-csv-quotes"
    label="Read the line with"
    options={[
      { value: 'split', label: 'split(",")' },
      { value: 'csv', label: 'csv.reader' },
    ]}
    view={csvQuotes}
    codeLabel="Python"
  />
)

export const PyUsedGenerator = () => (
  <Worked
    id="py-used-generator"
    label="rows is a"
    options={[same('generator'), same('list')]}
    view={usedGenerator}
    codeLabel="Python"
  />
)

export const PyTryOrder = () => (
  <Worked
    id="py-try-order"
    label="The text is"
    options={[
      { value: 'good', label: '20.5' },
      { value: 'bad', label: 'n/a' },
    ]}
    view={tryOrder}
    codeLabel={CODE}
  />
)

export const PyStatusAction = () => (
  <Worked
    id="py-status-action"
    label="The server answers"
    options={[same('200'), same('404'), same('429'), same('503')]}
    view={statusAction}
    codeLabel={CODE}
  />
)

export const PySqlValues = () => (
  <Worked
    id="py-sql-values"
    label="The value is"
    options={[
      { value: 'ana', label: 'ana' },
      { value: 'obrien', label: "O'Brien" },
      { value: 'attack', label: 'an attack' },
    ]}
    view={sqlValues}
    codeLabel="SQL, shortened"
  />
)

export const PyMissingKeys = () => (
  <Worked
    id="py-missing-keys"
    label="Join with"
    options={[same('pandas'), { value: 'polars', label: 'Polars' }, { value: 'sql', label: 'SQL' }]}
    view={missingKeys}
    codeLabel="Join"
  />
)

export const PyBlockingCall = () => (
  <Worked
    id="py-blocking-call"
    label="Wait with"
    options={[
      { value: 'async', label: 'asyncio.sleep' },
      { value: 'blocking', label: 'time.sleep' },
    ]}
    view={blockingCall}
    codeLabel={CODE}
  />
)

export const PyRunAgain = () => (
  <Worked
    id="py-run-again"
    label="Start the job"
    options={[
      { value: '1', label: 'once' },
      { value: '2', label: 'twice' },
      { value: '3', label: '3 times' },
    ]}
    view={runAgain}
    codeLabel={CODE}
  />
)
