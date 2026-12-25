// A release with a broken image tag is live. Three ways to undo it, under two sync policies.
// git revert and self-heal were checked on Argo CD 3.6.6; the docs state that rollback cannot
// be performed against an application with automated sync enabled, and that without automated
// sync each new commit needs a manual sync.
export type Undo = 'revert' | 'kubectl' | 'argocd'

export interface Settings {
  undo: Undo
  autoSync: boolean
}

export interface Moment {
  when: string
  running: string
  git: string
  status: 'Synced' | 'OutOfSync'
  why: string
  line: number
}

export interface Result {
  moments: Moment[]
  goodAtEnd: boolean
  gitMatches: boolean
}

const GOOD = '8a1b0c2'
const BAD = '9f3c2e1'

export function code(s: Settings, gitTag: string): string[] {
  const cmd = {
    revert: 'git revert 4c1d9e7 && git push',
    kubectl: 'kubectl -n orders rollout undo deploy/orders-api',
    argocd: 'argocd app rollback orders-api 41',
  }[s.undo]
  return [
    '# Application orders-api',
    'syncPolicy:',
    s.autoSync ? '  automated: {selfHeal: true}' : '  # no automated sync',
    '# the undo',
    cmd,
    '# overlays/prod in Git',
    `newTag: ${gitTag}`,
  ]
}

export function rollback(s: Settings): Result {
  const moments: Moment[] = [
    {
      when: 'Bad release',
      running: BAD,
      git: BAD,
      status: 'Synced',
      why: 'The new tag does not start; the app is Synced and Degraded',
      line: 6,
    },
  ]
  const add = (m: Omit<Moment, 'status'>) =>
    moments.push({ ...m, status: m.running === m.git ? 'Synced' : 'OutOfSync' })

  if (s.undo === 'revert' && !s.autoSync) {
    add({
      when: 'Undo',
      running: BAD,
      git: GOOD,
      why: 'The revert commit fixes Git, but with no automated sync Argo CD only reports the difference',
      line: 4,
    })
    add({
      when: 'A minute later',
      running: BAD,
      git: GOOD,
      why: 'Nothing changes until someone runs argocd app sync, which would bring the good tag',
      line: 2,
    })
    add({
      when: 'Next commit',
      running: BAD,
      git: GOOD,
      why: 'New commits wait for a manual sync too; Git holds the good tag, ready to be synced',
      line: 6,
    })
  } else if (s.undo === 'revert') {
    add({
      when: 'Undo',
      running: GOOD,
      git: GOOD,
      why: 'The revert commit puts the good tag back in Git, and Argo CD applies it',
      line: 4,
    })
    add({
      when: 'A minute later',
      running: GOOD,
      git: GOOD,
      why: 'Git and cluster agree, so there is nothing to heal',
      line: 2,
    })
    add({
      when: 'Next commit',
      running: GOOD,
      git: GOOD,
      why: 'Later commits build on the revert, so the good tag stays',
      line: 6,
    })
  } else if (s.undo === 'kubectl') {
    add({
      when: 'Undo',
      running: GOOD,
      git: BAD,
      why: 'The Deployment rolls back, but Git still says the bad tag',
      line: 4,
    })
    if (s.autoSync) {
      add({
        when: 'A minute later',
        running: BAD,
        git: BAD,
        why: 'Self-heal sees the drift and applies the bad tag again',
        line: 2,
      })
    } else {
      add({
        when: 'A minute later',
        running: GOOD,
        git: BAD,
        why: 'Nothing heals it, so the drift stays and the app is OutOfSync',
        line: 2,
      })
    }
    if (s.autoSync) {
      add({
        when: 'Next commit',
        running: BAD,
        git: BAD,
        why: 'Each sync applies Git, which still holds the bad tag',
        line: 6,
      })
    } else {
      add({
        when: 'Next commit',
        running: GOOD,
        git: BAD,
        why: 'Nothing is applied until someone syncs, and that sync brings the bad tag back',
        line: 6,
      })
    }
  } else if (s.autoSync) {
    add({
      when: 'Undo',
      running: BAD,
      git: BAD,
      why: 'Refused: rollback is not allowed while automated sync is on',
      line: 2,
    })
    add({
      when: 'A minute later',
      running: BAD,
      git: BAD,
      why: 'Still on the bad tag; nobody has changed Git',
      line: 2,
    })
    add({
      when: 'Next commit',
      running: BAD,
      git: BAD,
      why: 'Git still holds the bad tag, so nothing improves',
      line: 6,
    })
  } else {
    add({
      when: 'Undo',
      running: GOOD,
      git: BAD,
      why: 'Argo CD redeploys an earlier synced revision from its history',
      line: 4,
    })
    add({
      when: 'A minute later',
      running: GOOD,
      git: BAD,
      why: 'With automated sync off, the app stays OutOfSync on purpose',
      line: 2,
    })
    add({
      when: 'Next commit',
      running: GOOD,
      git: BAD,
      why: 'The fix still has to land in Git before automation is turned back on',
      line: 6,
    })
  }
  const last = moments[moments.length - 1] ?? moments[0]
  return {
    moments,
    goodAtEnd: last?.running === GOOD,
    gitMatches: last?.running === last?.git,
  }
}
