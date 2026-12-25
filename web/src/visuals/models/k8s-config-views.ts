// Small views for "Config, secrets and persistent volumes". Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/configuration/configmap/ (mounted files follow after the
// kubelet sync, environment variables need a restart),
// .../docs/concepts/configuration/secret/ and .../docs/tasks/administer-cluster/encrypt-data/
// (base64 in the API, plain text in etcd by default, the k8s:enc: prefix; API reads are decrypted),
// .../docs/concepts/storage/persistent-volumes/ (binding, reclaim policy Delete for dynamic
// volumes), .../docs/concepts/workloads/controllers/statefulset/ (ordered start and stop).
// Names, sizes and the password are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. How a changed setting reaches a running pod ----------

export interface ConfigState {
  map: number
  env: number
  file: number
  restarts: number
}
export type ConfigEvent = { type: 'change' } | { type: 'sync' } | { type: 'restart' }

export const CONFIG: Machine<ConfigState, ConfigEvent> = {
  initial: { map: 500, env: 500, file: 500, restarts: 0 },
  intro:
    'Two pods read BATCH_SIZE from the same ConfigMap: one as an environment variable, one from a mounted file. Change the value and follow it.',
  step(s, e) {
    switch (e.type) {
      case 'change': {
        const map = s.map + 500 // always a value that no pod has seen
        return {
          state: { ...s, map },
          note: `The ConfigMap in etcd now says ${map}. No pod was restarted, and no container has seen the new value yet.`,
        }
      }
      case 'sync':
        return s.file === s.map
          ? null
          : {
              state: { ...s, file: s.map },
              note: `The kubelet notices the change and rewrites the mounted file: ${s.map}. The app must read the file again to use it. The kubelet cannot change the environment of a running process.`,
            }
      case 'restart':
        return s.env === s.map && s.file === s.map
          ? null
          : {
              state: { ...s, env: s.map, file: s.map, restarts: s.restarts + 1 },
              note: `kubectl rollout restart replaces both pods. Each new container starts with ${s.map}, in the environment and in the file.`,
            }
    }
  },
  next: () => ({ type: 'change' }),
}

// ---------- 2. Who can read a Secret ----------

export const PLAIN = 'example-only'
export const ENCODED = btoa(PLAIN)

/** What is on the disk of etcd. */
export const stored = (encrypted: boolean) =>
  encrypted ? 'k8s:enc:secretbox:v1:key1:…' : `password: ${PLAIN}`

export function terminal(allowed: boolean): string[] {
  const ask = ['kubectl get secret mail-relay \\', '  -o jsonpath={.data.password}']
  return allowed
    ? [...ask, ENCODED, '', `echo ${ENCODED} \\`, '  | base64 -d', PLAIN]
    : [...ask, 'Error from server (Forbidden):', 'secrets "mail-relay" is forbidden']
}

export function secretNote(encrypted: boolean, allowed: boolean): string {
  if (allowed && encrypted)
    return 'A stolen copy of etcd is now useless. The API server decrypts for everyone who may get the Secret, so this developer still reads the password.'
  if (allowed)
    return 'etcd holds the password as plain text. kubectl shows it in base64, which only changes the letters: the developer turns it back with one command.'
  if (encrypted)
    return 'Both ways are closed: the API server refuses the developer, and the copy of etcd is encrypted.'
  return 'The API server refuses the developer, but anyone with a copy of etcd, such as a backup, still reads the password.'
}

// ---------- 3. From claim to disk ----------

export interface ClaimState {
  claim: 'none' | 'pending' | 'bound'
  pod: boolean
}
export type ClaimEvent =
  { type: 'claim' } | { type: 'pod' } | { type: 'unpod' } | { type: 'unclaim' }

export const CLAIM: Machine<ClaimState, ClaimEvent> = {
  initial: { claim: 'none', pod: false },
  intro:
    'StorageClass fast-ssd can make disks, and none exists yet. Create a claim, then a pod that uses it. Afterwards delete the pod, and then the claim.',
  step(s, e) {
    switch (e.type) {
      case 'claim':
        return s.claim === 'none'
          ? {
              state: { ...s, claim: 'pending' },
              note: 'The claim only says what is needed: 100Gi of fast-ssd. This class has volumeBindingMode WaitForFirstConsumer, so the claim stays Pending until a pod wants it.',
            }
          : null
      case 'pod':
        return s.pod || s.claim === 'none'
          ? null
          : {
              state: { claim: 'bound', pod: true },
              note:
                s.claim === 'pending'
                  ? 'A pod uses the claim and gets a node. Now the storage driver makes a 100Gi disk that this node can reach, and claim and volume are bound to each other.'
                  : 'The new pod names the same claim. The claim is still bound, so the pod gets the same disk with its data.',
            }
      case 'unpod':
        return s.pod
          ? {
              state: { ...s, pod: false },
              note: 'The pod is gone. The claim is still Bound, and the disk keeps its data.',
            }
          : null
      case 'unclaim':
        return s.claim === 'none' || s.pod
          ? null
          : {
              state: { ...s, claim: 'none' },
              note:
                s.claim === 'bound'
                  ? 'Deleting the claim deletes the disk and its data too: reclaimPolicy Delete is the default for disks made by a class. With Retain the disk would stay.'
                  : 'The claim is gone. No disk was made for it.',
            }
    }
  },
  next: () => ({ type: 'claim' }),
}

// ---------- 4. One after the other ----------

export const MOST = 3
export interface OrderState {
  replicas: number
  pods: readonly { id: number; ready: boolean }[]
  claims: number
}
export type OrderEvent = { type: 'scale'; to: number } | { type: 'work' }

export const ORDER: Machine<OrderState, OrderEvent> = {
  initial: { replicas: MOST, pods: [{ id: 0, ready: true }], claims: 1 },
  intro:
    'You asked for 3 members, and pg-0 is ready. Let the controller work, and count how many pods it starts at a time.',
  step(s, e) {
    if (e.type === 'scale')
      return e.to === s.replicas
        ? null
        : {
            state: { ...s, replicas: e.to },
            note: `replicas is now ${e.to}. ${
              e.to < s.pods.length
                ? 'The controller will remove the highest number first.'
                : e.to > s.pods.length
                  ? 'The controller will add the missing numbers in order.'
                  : 'That many pods exist, so there is nothing to add or remove.'
            }`,
          }
    const last = s.pods.at(-1)
    // Too many: the highest number goes, ready or not (processCondemned in stateful_set_control.go).
    if (s.pods.length > s.replicas && last)
      return {
        state: { ...s, pods: s.pods.slice(0, -1) },
        note: `pg-${last.id} has the highest number, so it stops first. Its claim data-pg-${last.id} stays.`,
      }
    if (last && !last.ready)
      return {
        state: { ...s, pods: s.pods.map((p) => ({ ...p, ready: true })) },
        note: `pg-${last.id} is ready. Only now may the controller go on to the next number.`,
      }
    if (s.pods.length < s.replicas) {
      const id = s.pods.length
      const old = id < s.claims
      return {
        state: {
          ...s,
          pods: [...s.pods, { id, ready: false }],
          claims: Math.max(s.claims, id + 1),
        },
        note: `The controller creates pg-${id} ${old ? `and finds its old claim data-pg-${id}: the member returns with its data` : `and its claim data-pg-${id}`}. It waits until this pod is ready.`,
      }
    }
    return null
  },
  next: () => ({ type: 'work' }),
}
