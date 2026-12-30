import { CodePanel } from './kit/CodePanel'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  logFiles,
  LOGS,
  NEW_REQUEST,
  NODE_CPU,
  requested,
  USAGE,
  used,
  type LogEvent,
  type LogState,
} from './models/k8s-operations'

const percent = (m: number) => `${Math.round((m / NODE_CPU) * 100)}%`

export default function K8sUsageRequests() {
  const sim = useSim(USAGE)
  const s = sim.state
  return (
    <VisualFrame id="k8s-usage-requests">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {[0, 1, 2].map((n) => (
                <Place
                  key={n}
                  name={`node-${n + 1}`}
                  stack
                  word={`${percent(requested(s, n))} requested, ${percent(used(s, n))} used`}
                >
                  {s.apps
                    .filter((a) => a.node === n)
                    .map((a) => (
                      <Token key={a.id} id={a.id} rev={a.request}>
                        <strong>{a.id}</strong> requests {a.request}m, uses {a.use}m, peak {a.peak}m
                      </Token>
                    ))}
                  {s.fresh === n && (
                    <Token id="fresh" state="new" word="started">
                      <strong>new pod</strong> requests {NEW_REQUEST}m
                    </Token>
                  )}
                </Place>
              ))}
            </div>
            {s.fresh === null && (
              <Place name="Waiting for a node">
                <Token id="fresh" state="waiting" word="Pending">
                  <strong>new pod</strong> requests {NEW_REQUEST}m
                </Token>
              </Place>
            )}
          </Scene>
          <SimActions
            sim={sim}
            label="Do"
            actions={[{ label: 'Create the new pod', event: { type: 'create' } }]}
          />
          <SimActions
            sim={sim}
            label="Lower the request to peak + 25%"
            actions={s.apps.map((a) => ({
              label: a.id,
              event: { type: 'right', app: a.id } as const,
            }))}
          />
          <CodePanel
            label="kubectl top nodes"
            lines={[
              'NAME     CPU(cores)  CPU(%)',
              ...[0, 1, 2].map(
                (n) => `node-${n + 1}   ${`${used(s, n)}m`.padEnd(12)}${percent(used(s, n))}`,
              ),
            ]}
          />
          <SimPlayer sim={sim} />
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: rotation hides old lines, then deletes them. */
export function K8sLogFiles() {
  const sim = useSim(LOGS)
  const files = logFiles(sim.state.written)
  return (
    <VisualFrame id="k8s-log-files">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Log files of one container on the node" kind="store" stack>
              {files.map((f, i) => (
                <Token
                  key={f.from}
                  id={`file-${f.from}`}
                  rev={`${f.to} ${i}`}
                  {...(i === 0
                    ? { state: 'active' as const, word: 'kubectl logs reads this' }
                    : { state: 'stale' as const, word: 'only on the node' })}
                >
                  MiB {f.from} to {f.to}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<LogState, LogEvent>
            sim={sim}
            label="Do"
            actions={[{ label: 'Write 12 MiB more', event: { type: 'write' } }]}
          />
        </>
      )}
    </VisualFrame>
  )
}
