import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { formatMb, plural } from './models/spark-cluster'
import {
  code,
  COLUMNS,
  DAY_SIZE,
  daysIn,
  FILE_SIZES_MB,
  HOMES,
  filesOf,
  FOLDERS,
  NEW_DAYS,
  OLD_DAYS,
  overwriteMachine,
  prediction,
  readDay,
  shapeWrite,
  total,
  writeMachine,
  writeTasks,
  type Column,
  type DataFile,
  type LastStage,
  type Mode,
  type OverwriteState,
  type Shape,
  type WriteConfig,
} from './models/spark-small-files'
import { Segment } from './spark-parts'

const SHAPES = [
  { value: 'as-is', label: 'As it comes' },
  { value: 'by-date', label: 'Repartition by date' },
  { value: 'capped', label: 'And cap the rows' },
] as const
const MODES = [
  { value: 'static', label: 'static' },
  { value: 'dynamic', label: 'dynamic' },
] as const

/** One folder per value of the partition column, with the files readers can see. */
function Folders({
  column = 'event_date',
  days,
  table,
  lost,
}: {
  column?: string
  days: readonly string[]
  table: readonly DataFile[]
  /** Days that were in the table before and are not now. */
  lost: (day: string) => boolean
}) {
  return (
    <div className="boxes">
      {days.map((day) => {
        const files = table.filter((f) => f.day === day)
        return (
          <Place
            key={day}
            name={`${column}=${day}`}
            kind="store"
            empty="no folder"
            {...(files.length === 0 && lost(day)
              ? { state: 'failed' as const, word: 'deleted' }
              : {})}
          >
            {files.map((f) => (
              <Token
                key={f.id}
                id={f.id}
                {...(f.fresh ? { state: 'new' as const, word: 'new' } : {})}
              >
                {f.fresh ? f.id.split(' ')[0] : 'old files'}
              </Token>
            ))}
          </Place>
        )
      })}
    </div>
  )
}

export default function SparkSmallFiles() {
  const [shape, setShape] = useState<Shape>('as-is')
  const [mode, setMode] = useState<Mode>('static')
  const config = useMemo(() => ({ shape, mode }), [shape, mode])
  return (
    <VisualFrame id="spark-small-files">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Rows before the write"
              options={SHAPES}
              value={shape}
              onChange={setShape}
            />
            <Choice label="Overwrite mode" options={MODES} value={mode} onChange={setMode} />
          </div>
          <Write key={`${shape} ${mode}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Write({ config, still }: { config: WriteConfig; still: boolean }) {
  const machine = useMemo(() => writeMachine(config), [config])
  const sim = useSim(machine)
  const s = sim.state
  const { lines, mode } = code(config)
  const whole = total(config.shape)
  const tasks = writeTasks(s.phase === 'ready' ? 'as-is' : config.shape)
  const written = (id: string) =>
    [...s.staged, ...s.table].some((f) => f.fresh && f.id.startsWith(id.replace('task ', 'part-')))
  const over = s.phase === 'committed' || s.phase === 'failed'
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The write"
            lines={lines}
            current={s.phase === 'deleted' || s.phase === 'committed' ? mode : []}
          />
          <div className="readouts">
            <Readout
              value={whole.files.toLocaleString('en-US')}
              label="files, 30 days"
              tone={config.shape === 'as-is' ? 'bad' : 'good'}
            />
            <Readout
              value={formatMb(whole.mbPerFile)}
              label="per file"
              tone={config.shape === 'as-is' ? 'bad' : 'good'}
            />
            <Readout value={String(whole.tasks)} label="tasks that write" />
            <Readout
              value={String(daysIn(s).length)}
              label="days in the table now"
              tone={daysIn(s).length < OLD_DAYS.length ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">
            Example: the scene shows 4 of 400 tasks and 3 of 30 new days of 3 GB each. The first
            three numbers are for the whole job.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Place name="Write tasks" kind="process" stack>
          {tasks.map((t) => (
            <Token
              key={t.id}
              id={t.id}
              rev={t.days.join()}
              {...(written(t.id)
                ? { word: plural(filesOf(config.shape, t).length, 'file') }
                : s.phase === 'writing'
                  ? { state: 'active' as const, word: 'writes' }
                  : {})}
            >
              <strong>{t.id}</strong> holds{' '}
              {t.days.map((d) => (
                <Segment key={d}>{d}</Segment>
              ))}
            </Token>
          ))}
        </Place>
        <Place name="Temporary folder" kind="store" word="not visible to readers">
          {s.staged.map((f) => (
            <Token key={f.id} id={f.id} from={`task ${f.id.slice(5, 6)}`}>
              {f.id}
            </Token>
          ))}
        </Place>
        <p className="viz__stage">The table, as readers see it</p>
        <Folders days={FOLDERS} table={s.table} lost={(day) => OLD_DAYS.some((d) => d === day)} />
      </Scene>
      <SimPlayer sim={sim} />
      {(s.phase === 'shaped' || s.prediction !== undefined) && (
        <Predict
          {...prediction(config, s)}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={over}
        />
      )}
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          { label: 'The job fails now', event: { type: 'fail' } },
          { label: 'Run it again', event: { type: 'retry' } },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps.

const PARTITION_BY = [
  { value: 'none', label: 'No partitionBy' },
  { value: 'date', label: 'partitionBy("event_date")' },
] as const

/** Learn step 1: files are counted per task, and per task and day. */
export function SparkFileGrid() {
  const [by, setBy] = useState<'none' | 'date'>('date')
  const tasks = writeTasks('as-is')
  const files = by === 'none' ? tasks.length : tasks.length * NEW_DAYS.length
  return (
    <VisualFrame id="spark-file-grid">
      {() => (
        <>
          <Choice label="The write" options={PARTITION_BY} value={by} onChange={setBy} />
          <div className="scene">
            <Place name="Each task writes its own files" stack word={plural(files, 'file')}>
              {tasks.map((t) => (
                <Token key={t.id} id={t.id}>
                  <strong>{t.id}</strong>{' '}
                  {by === 'none' ? (
                    <Segment>1 file with 3 days in it</Segment>
                  ) : (
                    NEW_DAYS.map((d) => <Segment key={d}>{d}</Segment>)
                  )}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {by === 'none'
              ? '4 tasks, 4 files. The number of days does not matter.'
              : '4 tasks × 3 days = 12 files. Every task holds rows of every day, and never shares a file with another task.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the same bytes, and the work that comes with every file. */
export function SparkSmallFileCost() {
  const [index, setIndex] = useState(0)
  const mb = FILE_SIZES_MB[index] ?? 1
  const { files, requests } = readDay(mb)
  const count = files.toLocaleString('en-US')
  return (
    <VisualFrame id="spark-small-file-cost">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Size of each file"
              min={0}
              max={FILE_SIZES_MB.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => formatMb(FILE_SIZES_MB[i] ?? 0)}
            />
          </div>
          <div className="boxes">
            <Place name="Driver" kind="process" stack word="before any row">
              <Token id="list">lists {plural(files, 'file').replace(String(files), count)}</Token>
              <Token id="plan">keeps {count} sizes and paths in memory</Token>
            </Place>
            <Place name="Executors" kind="process" stack>
              <Token id="open">
                {requests.toLocaleString('en-US')} requests for footers: 2 per file
              </Token>
              <Token id="data">read {DAY_SIZE} of rows</Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            One day of {DAY_SIZE} in files of {formatMb(mb)}: {count} times open, read a footer,
            close. The rows are the same every time.
          </p>
          <p className="viz__note">
            Example: a reader that asks for the footer length first and then for the footer.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LAST_STAGES = [
  { value: 'none', label: 'Nothing' },
  { value: 'date', label: 'repartition(date)' },
  { value: 'cap', label: '+ maxRecordsPerFile' },
  { value: 'salt', label: 'repartition(date, salt)' },
] as const
const SHAPE_NOTE: Record<LastStage, string> = {
  none: 'Every task holds a bit of every day: 12 files, several of them small.',
  date: 'One task and one file per day. The big day is one 4 GB file, and its task runs four times as long as the others.',
  cap: 'The files have a good size now, but the big day is still written by one task.',
  salt: 'A salt of 0 or 1 splits every day over 2 tasks. The slowest task has half the work.',
}

/** Learn step 3: the last shuffle decides both the files and the slowest task. */
export function SparkShapeWrite() {
  const [how, setHow] = useState<LastStage>('none')
  const tasks = shapeWrite(how)
  const slowest = Math.max(...tasks.map((t) => t.mb))
  return (
    <VisualFrame id="spark-shape-write">
      {() => (
        <>
          <Choice label="Before the write" options={LAST_STAGES} value={how} onChange={setHow} />
          <div className="scene">
            <Place
              name="Write tasks and their files"
              stack
              word={plural(tasks.flatMap((t) => t.files).length, 'file')}
            >
              {tasks.map((t) => (
                <Token
                  key={t.name}
                  id={t.name}
                  {...(how !== 'none' &&
                    t.mb === slowest &&
                    how !== 'salt' && { state: 'waiting' as const, word: 'slowest' })}
                >
                  <strong>{t.name}</strong> · {formatMb(t.mb)}:{' '}
                  {t.files.map((f, i) => (
                    <Segment key={i}>
                      {f.day} {formatMb(f.mb)}
                    </Segment>
                  ))}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {SHAPE_NOTE[how]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: what an overwrite of one country does to the others. */
export function SparkOverwriteMode() {
  const sim = useSim(overwriteMachine)
  return (
    <VisualFrame id="spark-overwrite-mode">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Folders column="country" days={HOMES} table={sim.state.table} lost={() => true} />
          </Scene>
          <MiniSim<OverwriteState, Mode>
            sim={sim}
            label="Write TH again"
            actions={[
              { label: 'static, the default', event: 'static' },
              { label: 'dynamic', event: 'dynamic' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const COLUMN_CHOICE = (['event_date', 'user_id', 'event_type'] as const).map((value) => ({
  value,
  label: value,
}))

/** Learn step 5: the folders each candidate column would make. */
export function SparkPartitionColumns() {
  const [column, setColumn] = useState<Column>('user_id')
  const c = COLUMNS[column]
  return (
    <VisualFrame id="spark-partition-columns">
      {() => (
        <>
          <Choice
            label="Partition 3 TB of clickstream by"
            options={COLUMN_CHOICE}
            value={column}
            onChange={setColumn}
          />
          <div className="scene">
            <Place name="Folders" kind="store" stack word={c.folders}>
              {c.sample.map(([folder, size]) => (
                <Token key={folder} id={folder} word={size}>
                  {folder}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {c.note}
          </p>
          <p className="viz__note">Example sizes.</p>
        </>
      )}
    </VisualFrame>
  )
}
