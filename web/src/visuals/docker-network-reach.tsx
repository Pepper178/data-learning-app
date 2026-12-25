import { useMemo, useState } from 'react'

import { ChoiceView, MachineView, MiniScene } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  addresses,
  CALLERS,
  code,
  connects,
  dnsNames,
  GOAL,
  INTERNAL_LINE,
  lastHop,
  NET_LINE,
  networkMachine,
  PORT_LINE,
  published,
  VM,
  type Net,
  type Publish,
  type Settings,
  type Spot,
  type State,
} from './models/docker-network-reach'
import {
  address,
  DNS,
  membership,
  NETWORKS,
  PORT_FORMS,
  PROBES,
  probeMachine,
  SAVED_IP,
  type DnsEvent,
  type DnsState,
  type PortForm,
  type ProbeEvent,
  type ProbeState,
  type Service,
  type Trouble,
} from './models/docker-network-views'
import { PredictOnce } from './predict-once'

const NETS = [
  { value: 'default', label: 'Default bridge' },
  { value: 'user', label: 'User-defined network' },
  { value: 'internal', label: 'Internal network' },
] as const
const PUBLISH = [
  { value: 'none', label: 'Not published' },
  { value: 'all', label: '5432:5432' },
  { value: 'loopback', label: '127.0.0.1:5432:5432' },
] as const

export default function DockerNetworkReach() {
  const [net, setNet] = useState<Net>('user')
  const [publish, setPublish] = useState<Publish>('all')
  const [ufw, setUfw] = useState(true)
  const settings = useMemo(() => ({ net, publish, ufw }), [net, publish, ufw])
  return (
    <VisualFrame id="docker-network-reach">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Postgres network" options={NETS} value={net} onChange={setNet} />
            <Choice
              label="Published port"
              options={PUBLISH}
              value={publish}
              onChange={setPublish}
            />
            <Toggle label="ufw allows only SSH" pressed={ufw} onChange={setUfw} />
          </div>
          <Path key={`${net} ${publish} ${ufw}`} settings={settings} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const SHORT = {
  api: 'api',
  laptop: 'Laptop',
  vm: 'VM itself',
  report: 'report',
  postgres: 'postgres',
}

/** The compose line that decides the last hop. */
function decidingLine(settings: Settings, s: State): number[] {
  const hop = lastHop(settings, s)
  if (!hop) return []
  if (hop.spot === 'dns')
    return [s.caller === 'postgres' && settings.net === 'internal' ? INTERNAL_LINE : NET_LINE]
  if (hop.spot === 'ufw' || hop.spot === 'proxy' || (hop.spot === 'nat' && s.caller === 'laptop'))
    return [settings.net === 'internal' && settings.publish !== 'none' ? INTERNAL_LINE : PORT_LINE]
  return [NET_LINE]
}

function Path({ settings, still }: { settings: Settings; still: boolean }) {
  const machine = useMemo(() => networkMachine(settings), [settings])
  const sim = useSim(machine)
  const { s } = sim.state
  const a = addresses(settings)
  const hop = lastHop(settings, s)
  const goal = s.caller && GOAL[s.caller]
  const out = s.caller === 'postgres'
  // The packet starts at postgres when postgres is the one that calls.
  const spot: Spot | null = hop?.spot ?? (goal ? (out ? 'postgres' : 'caller') : null)
  const result = hop?.result

  const packet = (here: Spot) =>
    goal &&
    spot === here && (
      <Token
        id="packet"
        rev={`${s.caller} ${s.at}`}
        {...(!result
          ? { state: 'active', word: 'packet' }
          : result.ok
            ? { state: 'new', word: 'answered' }
            : { state: 'failed', word: 'ends here' })}
      >
        from <strong>{hop?.from ?? goal.from}</strong>
        <br />
        to <strong>{hop?.to ?? goal.to}</strong>
      </Token>
    )
  const names = dnsNames(settings, s.caller)
  const hostDns = settings.net === 'default' && s.caller !== 'report'
  const done = s.tried.filter((c) => c !== s.caller || result !== undefined)
  const seenLaptop = done.includes('laptop')

  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="compose.yaml"
            lines={code(settings)}
            current={decidingLine(settings, s)}
          />
          <div className="readouts">
            <Readout
              value={
                done.length > 0
                  ? `${done.filter((c) => connects(settings, c)).length} of ${done.length}`
                  : '–'
              }
              label="connections that worked"
            />
            <Readout
              value={seenLaptop ? (connects(settings, 'laptop') ? 'yes' : 'no') : '–'}
              label="open to other machines"
              tone={!seenLaptop ? 'neutral' : connects(settings, 'laptop') ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note">Example addresses. The VM has {VM}.</p>
        </>
      }
    >
      <Scene still={still}>
        <Place
          name={goal ? goal.name : 'Who connects'}
          kind="process"
          stack
          empty={goal ? (out ? 'waits for calls' : 'the packet is on its way') : 'nobody yet'}
          {...(result && !out && result.ok
            ? { state: 'active' as const, word: result.sees }
            : result && !result.ok && !out
              ? { state: 'failed' as const, word: result.sees }
              : {})}
        >
          {packet('caller')}
          {packet('pypi')}
        </Place>
        <p className="viz__stage">Inside the VM, {VM}</p>
        <div className="boxes boxes--3">
          <Place name="1. Docker's address rules" stack empty="none for this container">
            {published(settings) && (
              <Token id="dnat">
                to {settings.publish === 'all' ? 'any address' : '127.0.0.1'}, port 5432 → change
                target to {a.postgres}:5432
              </Token>
            )}
            {settings.net !== 'internal' && (
              <Token id="masquerade">
                from {a.subnet} going out → change source to {VM}
              </Token>
            )}
            {packet('nat')}
          </Place>
          <Place name="2. ufw, for the VM itself" stack>
            <Token id="ufw" {...(!settings.ufw && { state: 'stale', word: 'off' })}>
              allow SSH, drop the rest
            </Token>
            {packet('ufw')}
          </Place>
          <Place name="docker-proxy" kind="process" stack empty="not running: no published port">
            {published(settings) && (
              <Token id="proxy">
                {`listens on ${settings.publish === 'all' ? '0.0.0.0' : '127.0.0.1'}:5432`}
              </Token>
            )}
            {packet('proxy')}
          </Place>
        </div>
        <p className="viz__stage">
          Network {settings.net === 'default' ? 'bridge (the default)' : 'backend'}, {a.subnet}
        </p>
        <div className="boxes boxes--3">
          <Place
            name={hostDns ? 'DNS server of the host' : "Docker's DNS, 127.0.0.11"}
            stack
            empty="knows no container names"
          >
            {names.map((n) => (
              <Token key={n} id={n}>
                {n}
              </Token>
            ))}
            {packet('dns')}
          </Place>
          <Place name={`Bridge ${a.bridgeName}, ${a.bridge}`} stack empty="no packet">
            {packet('bridge')}
          </Place>
          <Place
            name={`postgres, ${a.postgres}`}
            kind="process"
            stack
            {...(out && result && !result.ok && { state: 'failed', word: result.sees })}
          >
            <Token id="listens">listens on 5432</Token>
            {packet('postgres')}
          </Place>
        </div>
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Connect to postgres from"
        actions={CALLERS.filter((c) => c !== 'postgres').map((caller) => ({
          label: SHORT[caller],
          event: { type: 'send', caller } as const,
        }))}
      />
      <SimActions
        sim={sim}
        label="Connect from postgres to"
        actions={[{ label: 'pypi.org', event: { type: 'send', caller: 'postgres' } }]}
      />
    </SimColumns>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: an address belongs to one container, a name to the service. */
export function DockerDnsRecreate() {
  return (
    <MachineView<DnsState, DnsEvent>
      id="docker-dns-recreate"
      machine={DNS}
      actions={() => [
        { label: 'Recreate redis', event: { type: 'recreate' } },
        { label: 'Connect by name', event: { type: 'name' } },
        { label: 'Connect by saved address', event: { type: 'saved' } },
      ]}
    >
      {(s) => (
        <div className="boxes boxes--3">
          <Place name="worker" kind="process" stack>
            <Token
              id="by-name"
              {...(s.looked === null
                ? { word: 'not tried' }
                : { state: 'active', word: 'connected' })}
            >
              host <strong>redis</strong>
            </Token>
            <Token
              id="by-ip"
              {...(!s.triedSaved
                ? { word: 'not tried' }
                : s.ip === SAVED_IP
                  ? { state: 'active', word: 'connected' }
                  : { state: 'failed', word: 'no redis there' })}
            >
              host <strong>{address(SAVED_IP)}</strong>
            </Token>
          </Place>
          <Place name="Docker's DNS, 127.0.0.11" stack>
            <Token id="record" rev={s.ip} from="redis-ip">
              redis → {address(s.ip)}
            </Token>
          </Place>
          <Place name="redis" kind="process" stack>
            <Token id="redis-ip" rev={s.ip}>
              address {address(s.ip)}
            </Token>
          </Place>
        </div>
      )}
    </MachineView>
  )
}

const FORMS = [
  { value: 'expose', label: 'expose' },
  { value: 'container', label: 'One number' },
  { value: 'both', label: 'Two numbers' },
  { value: 'loopback', label: 'With an address' },
] as const

/** Learn step 2: what each part of a ports line opens, and where. */
export function DockerPortsLine() {
  const [form, setForm] = useState<PortForm>('both')
  const f = PORT_FORMS[form]
  const door = (id: string, who: string, at: string | null) => (
    <Token
      id={id}
      rev={at ?? 'closed'}
      {...(at ? { state: 'active', word: 'open' } : { state: 'stale', word: 'closed' })}
    >
      {who}: <strong>{at ?? 'no port'}</strong>
    </Token>
  )
  return (
    <ChoiceView
      id="docker-ports-line"
      controls={<Choice label="Grafana has" options={FORMS} value={form} onChange={setForm} />}
      note={f.note}
    >
      <CodePanel label="compose.yaml, service grafana" lines={[f.yaml]} />
      <CodePanel label="docker ps, column PORTS" lines={[f.ps]} />
      <Place name="Ports of the VM that lead to port 3000 of the container" stack>
        {door('loopback', 'From the VM itself', f.loopback)}
        {door('vm', 'From other machines', f.vm)}
      </Place>
    </ChoiceView>
  )
}

const SERVICES = (['postgres', 'caddy', 'cloudflared'] as const).map((value) => ({
  value,
  label: value,
}))
const MEMBER_NOTE: Record<Service, string> = {
  postgres:
    'One internal network: postgres can talk to its three neighbours and to nobody else. There is no route out.',
  caddy:
    'Caddy is the only service here on both networks, so it can pass requests from one side to the other.',
  cloudflared:
    'cloudflared faces the outside, so it gets the smallest view: it reaches Caddy, and does not even know the name postgres.',
}

/** Learn step 3: the networks a service joins are all it can see. */
export function DockerNetworkMembership() {
  const [service, setService] = useState<Service>('postgres')
  const m = membership(service)
  return (
    <ChoiceView
      id="docker-network-membership"
      controls={
        <Choice label="Look from inside" options={SERVICES} value={service} onChange={setService} />
      }
      note={MEMBER_NOTE[service]}
    >
      <div className="boxes boxes--3">
        <Place name={`${service} has`} kind="process" stack>
          {m.nets.map((n) => (
            <Token
              key={n}
              id={n}
              {...(NETWORKS[n].internal ? { word: 'no route out' } : { word: 'route out' })}
            >
              an address on <strong>{n}</strong>
            </Token>
          ))}
        </Place>
        <Place name="It can connect to" stack>
          {m.peers.map((p) => (
            <Token key={p} id={p} state="active" word="by name">
              {p}
            </Token>
          ))}
          <Token
            id="internet"
            rev={String(m.out)}
            {...(m.out
              ? { state: 'active', word: 'reachable' }
              : { state: 'failed', word: 'no route' })}
          >
            the internet
          </Token>
        </Place>
      </div>
    </ChoiceView>
  )
}

const TROUBLES = [
  { value: 'password', label: 'Report A' },
  { value: 'network', label: 'Report B' },
] as const

/** Learn step 4: three questions in order, and the first "no" is the problem. */
export function DockerProbeOrder() {
  const [trouble, setTrouble] = useState<Trouble>('password')
  const machine = useMemo(() => probeMachine(trouble), [trouble])
  return (
    <VisualFrame id="docker-probe-order">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="worker cannot use redis"
              options={TROUBLES}
              value={trouble}
              onChange={setTrouble}
            />
          </div>
          <MiniScene<ProbeState, ProbeEvent>
            key={trouble}
            machine={machine}
            still={reducedMotion}
            label="Test"
            actions={() => [
              { label: 'Look up the name', event: { type: 'probe', n: 0 } },
              { label: 'Try the port', event: { type: 'probe', n: 1 } },
              { label: 'Ask the service', event: { type: 'probe', n: 2 } },
            ]}
          >
            {(s) => (
              <Place name="Throwaway container" kind="process" stack empty="no command yet">
                {PROBES[trouble].slice(0, s.done).map((p) => (
                  <Token
                    key={p.question}
                    id={p.question}
                    {...(p.ok ? { word: 'yes' } : { state: 'failed', word: 'no: look here' })}
                  >
                    <strong>{p.question}</strong>
                    {[...p.command, p.output].map((line) => (
                      <code key={line} className="docker-line">
                        {line}
                      </code>
                    ))}
                  </Token>
                ))}
              </Place>
            )}
          </MiniScene>
        </>
      )}
    </VisualFrame>
  )
}
