import { useState } from 'react'

import { ChoiceView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  checks,
  command,
  DIR_BITS,
  dirAllows,
  dropFiles,
  GROUPS,
  items,
  masked,
  permissionWalk,
  symbolic,
  UMASKS,
  type DirBits,
  type DirMode,
  type FileMode,
  type Op,
  type Settings,
  type User,
} from './models/linux-permission-check'

const options = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ value, label: value }))

const USERS = options<User>(['loader', 'ana', 'guest', 'root'])
const OPS = [
  { value: 'read', label: 'Read' },
  { value: 'create', label: 'Create' },
  { value: 'delete', label: 'Delete' },
] as const
const DIRS = options<DirMode>(['2770', '750', '740', '700'])
const FILES = options<FileMode>(['640', '600', '044'])

export default function LinuxPermissionCheck() {
  const [s, setS] = useState<Settings>({ user: 'loader', op: 'delete', dir: '750', file: '640' })
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch })
  const list = checks(s)
  const rows = items(s)
  return (
    <VisualFrame id="linux-permission-check">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="User"
              options={USERS}
              value={s.user}
              onChange={(user) => set({ user })}
            />
            <Choice label="Action" options={OPS} value={s.op} onChange={(op: Op) => set({ op })} />
            <Choice
              label="Mode of in/"
              options={DIRS}
              value={s.dir}
              onChange={(dir) => set({ dir })}
            />
            <Choice
              label="Mode of orders.csv"
              options={FILES}
              value={s.file}
              onChange={(file) => set({ file })}
            />
          </div>
          <LinuxSim
            key={JSON.stringify(s)}
            machine={permissionWalk(s)}
            still={reducedMotion}
            label="Do"
            actions={() => [{ label: 'Check next', event: { type: 'check' } }]}
            facts={({ done }) => [
              {
                name: `groups of ${s.user}`,
                value: GROUPS[s.user].join(', ') || 'none shared',
              },
              {
                name: 'checks passed',
                value: String(list.slice(0, done).filter((c) => c.ok).length),
              },
            ]}
            code={() => <CodePanel label={`run as ${s.user}`} lines={[command(s)]} current={0} />}
          >
            {({ done }) => (
              <Place name="The path, left to right" stack>
                {rows.map((row, i) => {
                  const c = i < done ? list[i] : undefined
                  return (
                    <Token
                      key={row.path}
                      id={row.path}
                      rev={c ? String(c.ok) : ''}
                      {...(c
                        ? c.ok
                          ? { state: 'active', word: `${c.cls}: passed` }
                          : { state: 'failed', word: `${c.cls}: denied` }
                        : {})}
                    >
                      {row.path.split('/').at(-1) || '/'} · {row.mode} {row.owner}:{row.group}
                    </Token>
                  )
                })}
              </Place>
            )}
          </LinuxSim>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 2: the same folder under five sets of bits. */
export function LinuxDirBits() {
  const [b, setB] = useState<DirBits>('r--')
  return (
    <ChoiceView
      id="linux-dir-bits"
      controls={
        <Choice label="Your bits on in/" options={options(DIR_BITS)} value={b} onChange={setB} />
      }
      note={
        b === 'r--'
          ? 'r shows the names, but without x you cannot reach any file behind them.'
          : b === '--x'
            ? 'x alone lets you use a file whose name you already know.'
            : b === 'r-x'
              ? 'The usual read-only folder: list and open, no changes.'
              : b === 'rw-'
                ? 'w without x changes nothing: you cannot pass into the folder.'
                : 'You can create and delete files, but not list what is there.'
      }
    >
      <Place name="Commands" stack>
        {dirAllows(b).map((r) => (
          <Token
            key={r.cmd}
            id={r.cmd}
            rev={r.what}
            {...(r.ok ? { state: 'active', word: r.what } : { state: 'failed', word: r.what })}
          >
            {r.cmd}
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}

/** Learn step 3: the mask takes bits away from what the program asks for. */
export function LinuxUmask() {
  const [mask, setMask] = useState<string>('022')
  const file = masked(0o666, mask)
  const dir = masked(0o777, mask)
  return (
    <ChoiceView
      id="linux-umask"
      controls={<Choice label="umask" options={options(UMASKS)} value={mask} onChange={setMask} />}
      note={`Bits in ${mask} are removed: from 666 for a file, from 777 for a directory.`}
    >
      <Place name="What gets created" stack>
        <Token id="file" rev={file}>
          file: 666 → <strong>{file}</strong> {symbolic(file)}
        </Token>
        <Token id="dir" rev={dir}>
          directory: 777 → <strong>{dir}</strong> {symbolic(dir)}
        </Token>
      </Place>
    </ChoiceView>
  )
}

/** Learn step 4: without setgid each file takes its creator's own group. */
export function LinuxSetgidFolder() {
  const [on, setOn] = useState(false)
  return (
    <ChoiceView
      id="linux-setgid-folder"
      controls={<Toggle label="setgid on drop/" pressed={on} onChange={setOn} />}
      note={
        on
          ? 'Each new file gets the group of drop/, so the other loader can use its group bits.'
          : 'Each file gets the primary group of its creator. The other user is just "others".'
      }
    >
      <CodePanel
        label="bash"
        lines={[`chmod ${on ? '2775' : '0775'} drop`, 'ls -l drop']}
        current={0}
      />
      <Place name={`drop/ · root:etl · ${on ? 'rwxrwsr-x' : 'rwxrwxr-x'}`} kind="store" stack>
        {dropFiles(on).map((f) => (
          <Token
            key={f.user}
            id={f.user}
            rev={f.group}
            {...(on
              ? { state: 'active', word: 'shared group' }
              : { state: 'stale', word: 'own group' })}
          >
            {f.user}.csv · {f.user}:{f.group}
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}
