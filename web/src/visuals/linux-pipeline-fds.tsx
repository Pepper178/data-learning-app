import { useState } from 'react'

import { ChoiceView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  CASES,
  errTarget,
  ORDERS,
  pipeline,
  pipeStatus,
  result,
  script,
  STEPS,
  VALUES,
  words,
  type Case,
  type Fails,
  type Order,
  type Quoting,
  type Redirect,
  type Settings,
  type Value,
} from './models/linux-pipeline-fds'

const REDIRECTS = [
  { value: 'out', label: '> file' },
  { value: 'split', label: '> file 2> err' },
  { value: 'both', label: '> file 2>&1' },
  { value: 'late', label: '2>&1 > file' },
] as const
const FAILS = [
  { value: 'none', label: 'Nothing' },
  { value: 'extract', label: 'extract' },
  { value: 'transform', label: 'transform' },
] as const

/** The code line each step is about. */
const LINE = [2, 3, 2, 1, 4]

export default function LinuxPipelineFds() {
  const [s, setS] = useState<Settings>({
    redirect: 'out',
    fails: 'extract',
    pipefail: false,
    errexit: true,
  })
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch })
  const r = result(s)
  const err = errTarget(s.redirect)
  return (
    <VisualFrame id="linux-pipeline-fds">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Redirection"
              options={REDIRECTS}
              value={s.redirect}
              onChange={(redirect: Redirect) => set({ redirect })}
            />
            <Choice
              label="Fails part way"
              options={FAILS}
              value={s.fails}
              onChange={(fails: Fails) => set({ fails })}
            />
            <Toggle label="set -e" pressed={s.errexit} onChange={(errexit) => set({ errexit })} />
            <Toggle
              label="pipefail"
              pressed={s.pipefail}
              onChange={(pipefail) => set({ pipefail })}
            />
          </div>
          <LinuxSim
            key={JSON.stringify(s)}
            machine={pipeline(s)}
            still={reducedMotion}
            label="Do"
            actions={() => [{ label: 'Run next', event: { type: 'step' } }]}
            facts={({ done }) => [
              { name: 'exit of extract', value: done > 3 ? String(r.codes[0]) : 'running' },
              { name: 'exit of transform', value: done > 3 ? String(r.codes[1]) : 'running' },
              { name: 'pipeline status', value: done > 3 ? String(r.status) : 'not yet' },
            ]}
            code={({ done }) => (
              <CodePanel label="load.sh" lines={script(s)} current={done ? LINE[done - 1] : []} />
            )}
          >
            {({ done }) => (
              <div className="boxes boxes--3">
                <Place name="extract" kind="process" stack>
                  <Token id="x1">fd 1 → {done >= 1 ? 'pipe' : '…'}</Token>
                  <Token id="x2">fd 2 → terminal</Token>
                </Place>
                <Place name="transform" kind="process" stack>
                  <Token id="t0">fd 0 ← {done >= 1 ? 'pipe' : '…'}</Token>
                  <Token id="t1">fd 1 → {done >= 2 ? 'orders.csv' : '…'}</Token>
                  <Token id="t2" rev={done >= 2 ? err : ''}>
                    fd 2 → {done >= 2 ? err : '…'}
                  </Token>
                </Place>
                <Place name="Disk" kind="store" stack empty="no file yet">
                  {done >= 2 && (
                    <Token
                      id="csv"
                      rev={done > STEPS ? r.published : done >= 3 ? 'rows' : 'empty'}
                      {...(done < 3
                        ? { word: 'empty' }
                        : r.partial || r.dirty
                          ? { state: 'failed', word: r.partial ? 'half a file' : 'has a warning' }
                          : {})}
                    >
                      {done > STEPS && !r.stops ? 'ready/orders.csv' : 'orders.csv'}
                    </Token>
                  )}
                  {done >= 2 && s.redirect === 'split' && <Token id="errlog">err.log</Token>}
                </Place>
              </div>
            )}
          </LinuxSim>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const ORDER_OPTIONS = (Object.keys(ORDERS) as Order[]).map((value) => ({
  value,
  label: ORDERS[value].code.replace('load.sh ', ''),
}))

/** Learn step 1: the same two redirections in two orders. */
export function LinuxRedirectOrder() {
  const [order, setOrder] = useState<Order>('file-first')
  const o = ORDERS[order]
  return (
    <ChoiceView
      id="linux-redirect-order"
      controls={
        <Choice label="Written as" options={ORDER_OPTIONS} value={order} onChange={setOrder} />
      }
      note={
        o.err === 'terminal'
          ? '2>&1 copied where fd 1 pointed then: the terminal. Moving fd 1 later does not move fd 2.'
          : 'fd 1 moved first, so the copy for fd 2 points at the file too.'
      }
    >
      <CodePanel label="bash" lines={[o.code]} current={0} />
      <Place name="The shell, left to right" stack>
        {o.steps.map((step, i) => (
          <Token key={i} id={String(i)} rev={order}>
            {step}
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}

const CASE_OPTIONS = (Object.keys(CASES) as Case[]).map((value) => ({
  value,
  label: CASES[value].ask,
}))
const STAGES = ['zcat', 'grep', 'wc']

/** Learn step 3: which stage's code the pipeline reports. */
export function LinuxExitPipe() {
  const [c, setC] = useState<Case>('nofile')
  const [pipefail, setPipefail] = useState(false)
  const { codes } = CASES[c]
  const status = pipeStatus(codes, pipefail)
  return (
    <ChoiceView
      id="linux-exit-pipe"
      controls={
        <>
          <Choice label="The input" options={CASE_OPTIONS} value={c} onChange={setC} />
          <Toggle label="pipefail" pressed={pipefail} onChange={setPipefail} />
        </>
      }
      note={
        c === 'nomatch'
          ? `grep exits 1 when nothing matches.${pipefail ? ' With pipefail that counts as a failure.' : ''}`
          : c === 'nofile'
            ? `zcat failed.${pipefail ? ' The status shows that something failed.' : ' The status says success.'}`
            : 'Every stage succeeded.'
      }
    >
      <CodePanel label="bash" lines={['zcat o.gz | grep FAILED | wc -l']} />
      <Place name="Exit codes" stack>
        {STAGES.map((stage, i) => (
          <Token
            key={stage}
            id={stage}
            rev={codes[i] ?? 0}
            {...(codes[i] ? { state: 'failed', word: 'failed' } : {})}
          >
            {stage}: {codes[i]}
          </Token>
        ))}
        <Token id="status" rev={status} state="active" word="reported">
          $? = <strong>{status}</strong>
        </Token>
      </Place>
    </ChoiceView>
  )
}

const VALUE_OPTIONS = (Object.keys(VALUES) as Value[]).map((value) => ({
  value,
  label: VALUES[value],
}))
const QUOTES = [
  { value: 'bare', label: '$f' },
  { value: 'double', label: '"$f"' },
  { value: 'single', label: "'$f'" },
] as const

/** Learn step 4: what the command receives. */
export function LinuxQuoting() {
  const [value, setValue] = useState<Value>('star')
  const [q, setQ] = useState<Quoting>('bare')
  const args = words(value, q)
  return (
    <ChoiceView
      id="linux-quoting"
      controls={
        <>
          <Choice label="f holds" options={VALUE_OPTIONS} value={value} onChange={setValue} />
          <Choice label="You write" options={QUOTES} value={q} onChange={setQ} />
        </>
      }
      note={
        q === 'double'
          ? 'One argument, exactly the value of f.'
          : q === 'single'
            ? 'Single quotes: no expansion, the two characters $f are passed on.'
            : value === 'space'
              ? 'The value is split at the space into two arguments.'
              : 'The value is used as a pattern and becomes the matching file names (folder: a.csv, b.csv).'
      }
    >
      <Place name="Arguments that ls receives" stack>
        {args.map((a, i) => (
          <Token key={`${a}-${i}`} id={`${i}`} rev={a}>
            {i + 1}: {a}
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}
