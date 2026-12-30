// Extending, repairing and measuring a cluster. Facts (Kubernetes 1.37 documentation):
// https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/
//   (deleting a CRD deletes its objects)
// https://kubernetes.io/docs/concepts/extend-kubernetes/operator/
// https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/ (hash suffix)
// https://kubernetes.io/docs/tasks/debug/debug-cluster/ and /crictl/
// https://kubernetes.io/docs/concepts/cluster-administration/logging/ (10Mi, 5 files, newest only)
// https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/ (requests decide)
// Names, hashes, sizes and shortened outputs are example values.
import type { Machine } from '../kit/sim'

// ---------- CRD and operator ----------

export interface CrdState {
  crd: boolean
  operator: boolean
  object: boolean
  /** The CronJob the operator makes for the Backup object. */
  job: boolean
  shell: readonly string[]
}
export type CrdEvent = {
  type: 'crd' | 'operator' | 'object' | 'dropJob' | 'dropOperator' | 'dropCrd'
}
const settle = (s: CrdState): CrdState => (s.operator && s.crd ? { ...s, job: s.object } : s)

export const CRD: Machine<CrdState, CrdEvent> = {
  initial: { crd: false, operator: false, object: false, job: false, shell: ['# no command yet'] },
  intro: 'A plain cluster. It does not know the kind Backup. Apply the three files in any order.',
  step(s, e) {
    const to = (change: Partial<CrdState>, shell: string[], note: string) => ({
      state: settle({ ...s, ...change, shell }),
      note,
    })
    switch (e.type) {
      case 'crd':
        return s.crd
          ? null
          : to(
              { crd: true },
              ['$ kubectl apply -f crd.yaml', 'backups.shop.example.com created'],
              'The API server knows the kind Backup now. It can store such objects, and nothing more.',
            )
      case 'operator':
        return s.operator
          ? null
          : to(
              { operator: true },
              ['$ kubectl apply -f operator.yaml', 'deployment.apps/backup-op created'],
              !s.crd
                ? 'The operator runs, but the kind it wants to watch does not exist. Its log shows errors until the CRD is there.'
                : s.object
                  ? 'The operator found the waiting Backup object and created a CronJob for it.'
                  : 'The operator runs and watches for Backup objects. There is none yet.',
            )
      case 'object':
        if (s.object) return null
        if (!s.crd)
          return to(
            {},
            ['$ kubectl apply -f nightly.yaml', 'no matches for kind "Backup"'],
            'The API server refuses the object, because no CRD defines its kind.',
          )
        return to(
          { object: true },
          ['$ kubectl apply -f nightly.yaml', 'backup/nightly created'],
          s.operator
            ? 'The object is stored. The operator saw it and created a CronJob.'
            : 'The object is stored in etcd, and nothing else happens. No controller watches this kind.',
        )
      case 'dropJob':
        if (!s.job) return null
        return s.operator
          ? to(
              {},
              ['$ kubectl delete cronjob nightly', 'cronjob.batch/nightly deleted'],
              'The operator noticed the difference and created the CronJob again. Change the Backup object instead.',
            )
          : to(
              { job: false },
              ['$ kubectl delete cronjob nightly', 'cronjob.batch/nightly deleted'],
              'The CronJob is gone and stays gone: no operator runs that could make it again.',
            )
      case 'dropOperator':
        return s.operator
          ? to(
              { operator: false },
              ['$ kubectl delete deploy backup-op', 'deployment.apps/backup-op deleted'],
              s.job
                ? 'What the operator made keeps working: the CronJob is still there. But nobody corrects or updates it now.'
                : 'The operator is gone. New Backup objects are only stored.',
            )
          : null
      case 'dropCrd':
        return s.crd
          ? to(
              { crd: false, object: false, job: false },
              ['$ kubectl delete crd backups.shop…', 'deleted'],
              s.object
                ? `The kind is gone, and the object nightly with it.${s.job ? ' Its CronJob belonged to the object, so it was removed too.' : ''}`
                : 'The kind is gone. No object of it existed.',
            )
          : null
    }
  },
  next(s) {
    if (!s.crd) return { type: 'crd' }
    if (!s.object) return { type: 'object' }
    return s.operator ? null : { type: 'operator' }
  },
}

export type LoopState = { wanted: number; real: number; looks: number }
export type LoopEvent = { type: 'want' } | { type: 'break' } | { type: 'look' }
/** An operator for a database with a number of instances. */
export const LOOP: Machine<LoopState, LoopEvent> = {
  initial: { wanted: 2, real: 2, looks: 0 },
  intro: 'The object asks for 2 instances, and 2 run. The operator compares both again and again.',
  step(s, e) {
    switch (e.type) {
      case 'want':
        return s.wanted === 2
          ? {
              state: { ...s, wanted: 3 },
              note: 'You changed only the object. Nothing runs differently until the operator looks.',
            }
          : null
      case 'break':
        return s.real > 1
          ? {
              state: { ...s, real: s.real - 1 },
              note: 'One instance is gone. The object still asks for the same number.',
            }
          : null
      case 'look':
        return {
          state: { ...s, real: s.wanted, looks: s.looks + 1 },
          note:
            s.real === s.wanted
              ? 'Wanted and real are equal, so the operator does nothing.'
              : `The operator saw ${s.real} instead of ${s.wanted} and created what was missing. The cause of the difference does not matter to it.`,
        }
    }
  },
  next: (s) => (s.wanted === 2 ? { type: 'want' } : s.real < s.wanted ? { type: 'look' } : null),
}

export const HASH = { debug: 'app-env-7g2k', info: 'app-env-m9f4' } as const
export type LogLevel = keyof typeof HASH

// ---------- Repair ----------

export type Fault = 'kubelet' | 'apiserver' | 'scheduler' | 'disk'
export const FAULTS: readonly Fault[] = ['kubelet', 'apiserver', 'scheduler', 'disk']
export const REPORT: Record<Fault, string> = {
  kubelet: 'worker-2 takes no pods',
  apiserver: 'kubectl does not answer',
  scheduler: 'New pods never start',
  disk: 'Pods vanish from worker-2',
}
export type Look = 'nodes' | 'system' | 'journal' | 'crictl' | 'df'
export const LOOKS: readonly Look[] = ['nodes', 'system', 'journal', 'crictl', 'df']
export const LOOK_LABEL: Record<Look, string> = {
  nodes: 'get nodes',
  system: 'get pods -n kube-system',
  journal: 'Kubelet log on the node',
  crictl: 'crictl on cp1',
  df: 'Disk space on worker-2',
}
const LOOK_COMMAND: Record<Look, string> = {
  nodes: '$ kubectl get nodes',
  system: '$ kubectl get pods -n kube-system',
  journal: '$ sudo journalctl -u kubelet',
  crictl: 'cp1$ sudo crictl ps -a',
  df: 'worker-2$ df -h /var',
}
const REFUSED = ['connection refused']
const HEALTHY: Record<Look, readonly string[]> = {
  nodes: ['cp1       Ready', 'worker-1  Ready', 'worker-2  Ready'],
  system: ['kube-apiserver-cp1  1/1 Running', 'kube-scheduler-cp1  1/1 Running'],
  journal: ['# no errors'],
  crictl: ['kube-apiserver  Running', 'etcd            Running'],
  df: ['Use% 41%'],
}
const SICK: Record<Fault, Partial<Record<Look, readonly string[]>>> = {
  kubelet: {
    nodes: ['cp1       Ready', 'worker-1  Ready', 'worker-2  NotReady'],
    journal: ['worker-2: failed to run Kubelet:', 'swap on is not supported'],
  },
  apiserver: {
    nodes: REFUSED,
    system: REFUSED,
    crictl: [
      'kube-apiserver  Exited',
      '  log: unknown flag: --etcd-server',
      'etcd            Running',
    ],
  },
  scheduler: {
    system: ['kube-apiserver-cp1  1/1 Running', 'kube-scheduler-cp1  CrashLoopBackOff'],
    crictl: [
      'kube-scheduler  Exited',
      '  log: scheduler.cnf: no such file',
      'kube-apiserver  Running',
    ],
  },
  disk: {
    journal: ['worker-2: eviction manager:', 'attempting to reclaim', 'ephemeral-storage'],
    df: ['Use% 97%', '  /var/lib/containerd  88%'],
  },
}
export const output = (fault: Fault, look: Look, repaired: boolean): readonly string[] => [
  LOOK_COMMAND[look],
  ...((repaired ? undefined : SICK[fault][look]) ?? HEALTHY[look]),
]
/** The look that shows the cause, not only the symptom. */
export const PROOF: Record<Fault, Look> = {
  kubelet: 'journal',
  apiserver: 'crictl',
  scheduler: 'crictl',
  disk: 'df',
}
export const REPAIR: Record<Fault, { label: string; done: string }> = {
  kubelet: {
    label: 'Turn swap off, restart the kubelet',
    done: 'The kubelet starts, and worker-2 is Ready. Remove the swap entry from /etc/fstab too, or it is back after a reboot.',
  },
  apiserver: {
    label: 'Correct the flag in kube-apiserver.yaml',
    done: 'The flag is --etcd-servers. The kubelet saw the changed file and started the API server without another command.',
  },
  scheduler: {
    label: 'Correct the path in kube-scheduler.yaml',
    done: 'The file is scheduler.conf. The scheduler starts, and all waiting pods get a node.',
  },
  disk: {
    label: 'Remove unused images on worker-2',
    done: 'crictl rmi --prune freed the space. The pressure ends after a few minutes, and the node takes pods again.',
  },
}
export interface RepairState {
  seen: readonly Look[]
  last: Look | null
  repaired: boolean
}
export type RepairEvent = { type: 'look'; look: Look } | { type: 'repair'; fault: Fault }
export const repairMachine = (fault: Fault): Machine<RepairState, RepairEvent> => ({
  initial: { seen: [], last: null, repaired: false },
  intro: `Report: ${REPORT[fault]}. Decide where to look first.`,
  step(s, e) {
    if (e.type === 'look') {
      const sick = SICK[fault][e.look] !== undefined && !s.repaired
      return {
        state: { ...s, seen: s.seen.includes(e.look) ? s.seen : [...s.seen, e.look], last: e.look },
        note: s.repaired
          ? 'All is well here after the repair.'
          : e.look === PROOF[fault]
            ? 'This is the cause, not only a symptom. You can repair it now.'
            : sick
              ? fault === 'apiserver'
                ? 'The API server does not answer, so kubectl is no help. Look on cp1 itself.'
                : 'Something is wrong here, but this does not say why.'
              : 'Nothing unusual here.',
      }
    }
    if (s.repaired) return null
    if (e.fault !== fault)
      return {
        state: s,
        note: 'This would repair another fault. Nothing you can find on this cluster points to it.',
      }
    if (!s.seen.includes(PROOF[fault]))
      return {
        state: s,
        note: 'That is a guess so far. Find the proof before you change a cluster.',
      }
    return { state: { ...s, repaired: true, last: null }, note: REPAIR[fault].done }
  },
  next(s) {
    if (s.repaired) return null
    if (s.seen.length === 0 && PROOF[fault] !== 'nodes') return { type: 'look', look: 'nodes' }
    return s.seen.includes(PROOF[fault])
      ? { type: 'repair', fault }
      : { type: 'look', look: PROOF[fault] }
  },
})
export const REPAIRS = {
  kubelet: repairMachine('kubelet'),
  apiserver: repairMachine('apiserver'),
  scheduler: repairMachine('scheduler'),
  disk: repairMachine('disk'),
} satisfies Record<Fault, unknown>

export type Silence = 'ok' | 'disk' | 'silent'
export const CONDITIONS: Record<
  Silence,
  { ready: string; disk: string; taint: string; note: string }
> = {
  ok: {
    ready: 'True',
    disk: 'False',
    taint: 'none',
    note: 'Ready is True and the pressure is False. For each pressure, False is the good answer.',
  },
  disk: {
    ready: 'True',
    disk: 'True',
    taint: 'disk-pressure: NoSchedule',
    note: 'The kubelet reports, so Ready stays True. But the disk is nearly full: no new pods come, and some are evicted.',
  },
  silent: {
    ready: 'Unknown',
    disk: 'Unknown',
    taint: 'unreachable: NoExecute',
    note: 'Unknown means that no report arrives. The machine, its network or its kubelet is down, and only a login can tell which.',
  },
}

export type Trace = 'none' | 'exited' | 'running'
export const TRACES: Record<Trace, { lines: readonly string[]; next: string; note: string }> = {
  none: {
    lines: ['cp1$ sudo crictl ps -a', '# no kube-apiserver at all'],
    next: 'journalctl -u kubelet',
    note: 'The kubelet never started a container. Its log tells why: often the YAML file is broken, or the file is missing.',
  },
  exited: {
    lines: ['cp1$ sudo crictl ps -a', 'kube-apiserver  Exited  attempt 6'],
    next: 'crictl logs <container-id>',
    note: 'The file is fine for the kubelet, but the program stops. Its last lines name the wrong flag, file or address.',
  },
  running: {
    lines: ['cp1$ sudo crictl ps -a', 'kube-apiserver  Running'],
    next: 'the server line in your kubeconfig',
    note: 'The server runs. So the way to it is wrong: address, port, load balancer or firewall.',
  },
}

// ---------- Logs ----------

export interface LogState {
  /** MiB written since the pod started. */
  written: number
}
export type LogEvent = { type: 'write' }
export const FILE_MIB = 10
export const KEEP = 5
/** Files on the node, newest first, with the range of MiB each holds. */
export function logFiles(written: number): { from: number; to: number }[] {
  const count = Math.max(1, Math.ceil(written / FILE_MIB))
  return Array.from({ length: Math.min(count, KEEP) }, (_, i) => {
    const from = (count - 1 - i) * FILE_MIB
    return { from, to: Math.min(written, from + FILE_MIB) }
  })
}
export const LOGS: Machine<LogState, LogEvent> = {
  initial: { written: 6 },
  intro:
    'The container has written 6 MiB. All of it is in one file, and kubectl logs shows it all.',
  step(s) {
    if (s.written >= 66) return null
    const written = s.written + 12
    const files = logFiles(written)
    const oldest = files.at(-1)?.from ?? 0
    return {
      state: { written },
      note: `${written} MiB written. kubectl logs shows only the newest file, the last ${written - (files[0]?.from ?? 0)} MiB. ${
        oldest > 0
          ? `The first ${oldest} MiB are deleted: 5 files is the maximum.`
          : 'The older files are still on the node.'
      }`,
    }
  },
  next: () => ({ type: 'write' }),
}

// ---------- Used and requested ----------

/** Each node can give away 4000m. */
export const NODE_CPU = 4000
export interface App {
  id: string
  node: 0 | 1 | 2
  request: number
  use: number
  peak: number
}
export interface UsageState {
  apps: readonly App[]
  /** Node of the new pod; null while it is Pending; undefined before it is created. */
  fresh?: number | null
}
export type UsageEvent = { type: 'create' } | { type: 'right'; app: string }
export const NEW_REQUEST = 1000
export const requested = (s: UsageState, node: number) =>
  s.apps.filter((a) => a.node === node).reduce((sum, a) => sum + a.request, 0) +
  (s.fresh === node ? NEW_REQUEST : 0)
export const used = (s: UsageState, node: number) =>
  s.apps.filter((a) => a.node === node).reduce((sum, a) => sum + a.use, 0) +
  (s.fresh === node ? 300 : 0)
/** The peak plus a quarter. */
export const better = (a: App) => Math.ceil((a.peak * 1.25) / 50) * 50
const place = (s: UsageState): UsageState => {
  if (s.fresh !== null) return s
  const node = [0, 1, 2].find((n) => NODE_CPU - requested(s, n) >= NEW_REQUEST)
  return node === undefined ? s : { ...s, fresh: node }
}
export const USAGE: Machine<UsageState, UsageEvent> = {
  initial: {
    apps: [
      { id: 'payments-api', node: 0, request: 2000, use: 1100, peak: 1600 },
      { id: 'report-api', node: 0, request: 1500, use: 60, peak: 160 },
      { id: 'orders-api', node: 1, request: 1800, use: 700, peak: 1200 },
      { id: 'search', node: 1, request: 1700, use: 150, peak: 400 },
      { id: 'ingest-api', node: 2, request: 1500, use: 600, peak: 1000 },
      { id: 'wiki', node: 2, request: 2000, use: 40, peak: 120 },
    ],
  },
  intro:
    'Three nodes with 4000m CPU each. kubectl top shows that they are mostly idle. Create a pod that requests 1000m.',
  step(s, e) {
    if (e.type === 'create') {
      if (s.fresh !== undefined) return null
      const after = place({ ...s, fresh: null })
      return {
        state: after,
        note:
          after.fresh === null
            ? 'Pending: Insufficient cpu. No node has 1000m left that is not requested, although all have much more idle CPU.'
            : `node-${(after.fresh ?? 0) + 1} has room for the request, so the pod starts there.`,
      }
    }
    const app = s.apps.find((a) => a.id === e.app)
    if (!app || app.request <= better(app)) return null
    const request = better(app)
    const changed = { ...s, apps: s.apps.map((a) => (a === app ? { ...a, request } : a)) }
    const after = place(changed)
    return {
      state: after,
      note: `${app.id} had a peak of ${app.peak}m, so ${request}m is enough. That frees ${app.request - request}m.${
        s.fresh === null && after.fresh !== null
          ? ` Now node-${(after.fresh ?? 0) + 1} has room, and the waiting pod starts.`
          : s.fresh === null
            ? ' It is not enough on any one node yet, so the pod still waits.'
            : ''
      }`,
    }
  },
  next(s) {
    if (s.fresh === undefined) return { type: 'create' }
    if (s.fresh !== null) return null
    const worst = [...s.apps].sort((a, b) => b.request - better(b) - (a.request - better(a)))[0]
    return worst ? { type: 'right', app: worst.id } : null
  },
}
