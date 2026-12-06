// A Deployment that wants 3 replicas of orders-api, and what happens after an event.
export type Event = 'delete' | 'node' | 'scale'

export interface Pod {
  name: string
  node: string
  phase: 'Running' | 'Pending' | 'Unknown' | 'ContainerCreating'
}

export interface Frame {
  desired: number
  pods: Pod[]
}

const A: Pod = { name: 'orders-api-a', node: 'node-1', phase: 'Running' }
const B: Pod = { name: 'orders-api-b', node: 'node-2', phase: 'Running' }
const C: Pod = { name: 'orders-api-c', node: 'node-3', phase: 'Running' }
const d = (node: string, phase: Pod['phase']): Pod => ({ name: 'orders-api-d', node, phase })
const e = (node: string, phase: Pod['phase']): Pod => ({ name: 'orders-api-e', node, phase })

export const FRAMES: Record<Event, Frame[]> = {
  delete: [
    { desired: 3, pods: [A, B, C] },
    { desired: 3, pods: [A, C] },
    { desired: 3, pods: [A, C, d('none', 'Pending')] },
    { desired: 3, pods: [A, C, d('node-2', 'ContainerCreating')] },
    { desired: 3, pods: [A, C, d('node-2', 'Running')] },
  ],
  node: [
    { desired: 3, pods: [A, B, C] },
    { desired: 3, pods: [A, { ...B, phase: 'Unknown' }, C] },
    { desired: 3, pods: [A, C, d('none', 'Pending')] },
    { desired: 3, pods: [A, C, d('node-1', 'ContainerCreating')] },
    { desired: 3, pods: [A, C, d('node-1', 'Running')] },
  ],
  scale: [
    { desired: 3, pods: [A, B, C] },
    { desired: 5, pods: [A, B, C] },
    { desired: 5, pods: [A, B, C, d('none', 'Pending'), e('none', 'Pending')] },
    {
      desired: 5,
      pods: [A, B, C, d('node-1', 'ContainerCreating'), e('node-3', 'ContainerCreating')],
    },
    { desired: 5, pods: [A, B, C, d('node-1', 'Running'), e('node-3', 'Running')] },
  ],
}

export const CAPTIONS: Record<Event, string[]> = {
  delete: [
    'Desired 3, running 3: nothing to do.',
    'You delete orders-api-b. The ReplicaSet controller sees 2 of 3.',
    'The controller creates orders-api-d. It is Pending: no node chosen yet.',
    'The scheduler picks node-2; the kubelet there pulls the image and starts it.',
    'Running 3 of 3 again: a new pod, with a new name and IP.',
  ],
  node: [
    'Desired 3, running 3 on three nodes.',
    'node-2 stops answering. Its pod shows Unknown while Kubernetes waits to be sure.',
    'After the timeout the pod is evicted, and the controller creates orders-api-d.',
    'The scheduler places it on node-1, a healthy node.',
    'Running 3 of 3 on the two remaining nodes.',
  ],
  scale: [
    'Desired 3, running 3.',
    'A new manifest sets replicas: 5. The desired count changes in etcd.',
    'The controller creates two pods to close the gap. Both are Pending.',
    'The scheduler places them on node-1 and node-3.',
    'Running 5 of 5.',
  ],
}

export function running(f: Frame): number {
  return f.pods.filter((p) => p.phase === 'Running').length
}
