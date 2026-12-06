import { useState } from 'react'

import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { connections, note, postgresOpenTo, type Egress } from './models/k8s-network-policy'

const EGRESS = [
  { value: 'open', label: 'Open' },
  { value: 'deny-all', label: 'Deny all' },
  { value: 'cluster-dns', label: 'Cluster + DNS' },
] as const

export default function K8sNetworkPolicy() {
  const [enforced, setEnforced] = useState(true)
  const [denyIngress, setDenyIngress] = useState(false)
  const [allowAirflowPg, setAllowAirflowPg] = useState(false)
  const [egress, setEgress] = useState<Egress>('open')
  const p = { enforced, denyIngress, allowAirflowPg, egress }
  const conns = connections(p)
  return (
    <VisualFrame id="k8s-network-policy">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Deny all ingress" pressed={denyIngress} onChange={setDenyIngress} />
            <Toggle
              label="Allow airflow-worker → postgres"
              pressed={allowAirflowPg}
              onChange={setAllowAirflowPg}
            />
            <Choice label="Egress" options={EGRESS} value={egress} onChange={setEgress} />
            <Toggle label="CNI enforces policies" pressed={enforced} onChange={setEnforced} />
          </div>
          <ul className="box__chips" aria-label="Connections">
            {conns.map((c) => (
              <li key={c.name} className={`chip chip--wrap ${c.allowed ? 'cat-4' : 'cat-3'}`}>
                {c.name}: {c.allowed ? 'allowed' : `blocked, ${c.reason}`}
              </li>
            ))}
          </ul>
          <div className="readouts">
            <Readout
              value={`${conns.filter((c) => c.allowed).length} of ${conns.length}`}
              label="connections allowed"
            />
            <Readout
              value={postgresOpenTo(p)}
              label="postgres accepts"
              tone={postgresOpenTo(p) === 'airflow only' ? 'good' : 'neutral'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(p)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
