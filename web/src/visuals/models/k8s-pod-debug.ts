// Four broken pods and what each debugging command shows. Output is shortened.
export type Symptom = 'pending' | 'pull' | 'crash' | 'oom'

export interface Case {
  get: string
  describe: string
  logs: string
  cause: string
}

export const CASES: Record<Symptom, Case> = {
  pending: {
    get: 'NAME           READY  STATUS   RESTARTS\nspark-exec-1   0/1    Pending  0',
    describe:
      'Events:\n  Warning  FailedScheduling  0/5 nodes are available: 5 Insufficient memory.',
    logs: '(no logs: the container never started)',
    cause: 'Requests too high for every node',
  },
  pull: {
    get: 'NAME            READY  STATUS            RESTARTS\nfx-loader-7d9   0/1    ImagePullBackOff  0',
    describe:
      'Events:\n  Warning  Failed  Failed to pull image "registry.internal/fx-loader:1.4": 401 Unauthorized',
    logs: '(no logs: the image was never pulled)',
    cause: 'No imagePullSecret for the private registry',
  },
  crash: {
    get: 'NAME           READY  STATUS            RESTARTS\netl-runner-x2  0/1    CrashLoopBackOff  7',
    describe: 'Last State:  Terminated\n  Reason:    Error\n  Exit Code: 1',
    logs: 'FATAL: password authentication failed for user "etl"',
    cause: 'The app exits: wrong database password',
  },
  oom: {
    get: 'NAME            READY  STATUS   RESTARTS\ningest-api-5f   1/1    Running  4',
    describe: 'Last State:  Terminated\n  Reason:    OOMKilled\n  Exit Code: 137',
    logs: '(the previous log just stops: the kernel killed the process)',
    cause: 'Memory above the limit: raise it or use less',
  },
}
