// Four events hit the orders-api Application. What Argo CD does depends on its sync policy.
// Checked on Argo CD 3.6.6 (core install on k3s): automated sync applies new commits; without
// selfHeal a live change is reported OutOfSync and left alone; without prune a resource
// removed from Git stays in the cluster and is marked as needing pruning.
export type Mode = 'manual' | 'automated'

export interface Settings {
  mode: Mode
  selfHeal: boolean
  prune: boolean
}

export interface Event {
  text: string
  status: 'Synced' | 'OutOfSync'
  cluster: string
  why: string
  line: number
}

export interface Loop {
  events: Event[]
  drift: number
}

export function code(s: Settings): string[] {
  const head = [
    'kind: Application',
    'metadata: { name: orders-api }',
    'spec:',
    '  source:',
    '    repoURL: git@github.com:acme/deploy.git',
    '    path: orders-api',
    '  syncPolicy:',
  ]
  if (s.mode === 'manual') return [...head, '    # no automated: you press Sync']
  return [...head, '    automated:', `      selfHeal: ${s.selfHeal}`, `      prune: ${s.prune}`]
}

export function loop(s: Settings): Loop {
  const auto = s.mode === 'automated'
  const heal = auto && s.selfHeal
  const prune = auto && s.prune
  const healLine = auto ? 8 : 7
  const pruneLine = auto ? 9 : 7
  // What differs from Git right now. A resource counts once, however many ways it differs.
  let stale = false // the replicas commit is not applied (manual mode)
  let scaled = false
  let flagsLeft = false
  let missing = false
  const drift = () => Number(stale || scaled || missing) + Number(flagsLeft)
  const events: Event[] = []
  const push = (text: string, cluster: string, why: string, line: number) =>
    events.push({ text, status: drift() === 0 ? 'Synced' : 'OutOfSync', cluster, why, line })

  // 1. A commit sets replicas 2 -> 3.
  if (auto) {
    push(
      'Commit: replicas 2 → 3',
      '3 replicas',
      'Automated sync applies the new commit after the next poll or refresh',
      5,
    )
  } else {
    stale = true
    push(
      'Commit: replicas 2 → 3',
      '2 replicas',
      'Argo CD sees the new commit, but waits for someone to press Sync',
      7,
    )
  }

  // 2. Someone runs kubectl scale --replicas=5.
  if (heal) {
    push(
      'kubectl scale --replicas=5',
      '3 replicas',
      'Self-heal puts the Git value back within seconds',
      healLine,
    )
  } else {
    scaled = true
    push(
      'kubectl scale --replicas=5',
      '5 replicas',
      auto
        ? 'The drift is reported, but without selfHeal nothing undoes it yet'
        : 'The drift is reported; a manual Sync would undo it',
      healLine,
    )
  }

  // 3. A commit deletes the orders-flags ConfigMap.
  if (auto) {
    const undone = scaled
    scaled = false
    flagsLeft = !prune
    push(
      'Commit: delete orders-flags',
      `${prune ? 'orders-flags deleted' : 'orders-flags still there'}, 3 replicas`,
      `${undone ? 'The new commit triggers a sync, which also undoes the replica drift. ' : ''}${
        prune
          ? 'Prune removes what Git no longer has'
          : 'Without prune, the ConfigMap is only marked as needing pruning'
      }`,
      pruneLine,
    )
  } else {
    flagsLeft = true
    push(
      'Commit: delete orders-flags',
      'orders-flags still there, 5 replicas',
      'Nothing is applied until someone syncs, with prune',
      pruneLine,
    )
  }

  // 4. Someone deletes the Deployment by hand.
  if (heal) {
    push(
      'kubectl delete deploy orders-api',
      'Deployment recreated',
      'Self-heal recreates the Deployment from Git',
      healLine,
    )
  } else {
    missing = true
    push(
      'kubectl delete deploy orders-api',
      'Deployment missing',
      'Health turns Missing; nothing recreates it without selfHeal or a Sync',
      healLine,
    )
  }

  return { events, drift: drift() }
}
