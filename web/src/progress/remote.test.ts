import type { ApiClient, ApiResult } from '../auth/api'
import { answer, catalog, L1, L1_QS } from './fixtures.test-helpers'
import { fromServer, OUTBOX_PREFIX, RemoteProgress } from './remote'
import { emptyState, type ProgressState } from './state'

interface Call {
  method: string
  path: string
  body?: unknown
}

/** A fake API: records calls and answers with `respond` (default: OK, server copy). */
function fakeApi(server: { state: ProgressState } = { state: emptyState() }) {
  const calls: Call[] = []
  let respond = (call: Call): ApiResult<unknown> | Promise<ApiResult<unknown>> => {
    if (call.method === 'GET') return { ok: true, status: 200, data: { progress: server.state } }
    return { ok: true, status: 200, data: {} }
  }
  const api = {
    request: (method: string, path: string, body?: unknown) => {
      const call = { method, path, body }
      calls.push(call)
      return Promise.resolve(respond(call))
    },
  } as unknown as ApiClient
  return {
    api,
    calls,
    server,
    setRespond: (fn: typeof respond) => {
      respond = fn
    },
  }
}

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size
    },
  }
}

const settle = () => vi.waitFor(() => new Promise((r) => setTimeout(r, 0)))

async function idle(remote: RemoteProgress) {
  await vi.waitFor(() => expect(remote.getSyncStatus()).toBe('saved'))
}

test('loads the server copy on start', async () => {
  const server = { state: { ...emptyState(), xp: 40, days: ['2026-03-01'] } }
  const { api, calls } = fakeApi(server)
  const remote = new RemoteProgress(catalog, api, 'u1')
  expect(remote.getSyncStatus()).toBe('loading')
  remote.start()
  await idle(remote)
  expect(remote.getState().xp).toBe(40)
  expect(calls).toEqual([{ method: 'GET', path: '/progress', body: undefined }])
  remote.stop()
})

test('an answer shows at once and is sent with the learner’s UTC offset', async () => {
  const { api, calls } = fakeApi()
  const remote = new RemoteProgress(catalog, api, 'u1')
  remote.start()
  await idle(remote)
  remote.recordAnswer(answer(`${L1}#s0`, false))
  expect(remote.getState().questions[`${L1}#s0`]?.correct).toBe(false)
  await idle(remote)
  const post = calls.find((c) => c.method === 'POST')
  expect(post).toEqual({
    method: 'POST',
    path: '/answers',
    body: {
      questionId: `${L1}#s0`,
      source: 'lesson',
      answer: [1],
      correct: false,
      // vitest runs in Asia/Ho_Chi_Minh, UTC+7.
      tzOffsetMinutes: 420,
    },
  })
  // The server's answer to the wrong question already created the review item, so
  // nothing else is sent for it.
  expect(calls.filter((c) => c.method === 'PUT')).toEqual([])
  remote.stop()
})

test('reaching proficient also saves the milestone and the mastery review', async () => {
  const { api, calls } = fakeApi()
  const remote = new RemoteProgress(catalog, api, 'u1')
  remote.start()
  await idle(remote)
  for (const q of L1_QS) remote.recordAnswer(answer(q, true))
  await vi.waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const put = calls.find((c) => c.method === 'PUT')?.body as ProgressState
  expect(put.lessons[L1]?.proficientAt).toBeDefined()
  expect(Object.keys(put.review)).toEqual([L1_QS[L1_QS.length - 1]])
  remote.stop()
})

test('positions sent while a request is in flight merge into one PUT', async () => {
  const { api, calls, setRespond } = fakeApi()
  const remote = new RemoteProgress(catalog, api, 'u1')
  remote.start()
  await idle(remote)
  let release: () => void = () => undefined
  setRespond((call) =>
    call.method === 'PUT' && calls.filter((c) => c.method === 'PUT').length === 1
      ? new Promise((r) => (release = () => r({ ok: true, status: 200 })))
      : { ok: true, status: 200, data: { progress: emptyState() } },
  )
  remote.recordPosition(L1, 0, 5)
  remote.recordPosition(L1, 1, 5)
  remote.recordPosition(L1, 2, 5)
  remote.recordPosition(L1, 3, 5)
  await settle()
  release()
  await idle(remote)
  const puts = calls.filter((c) => c.method === 'PUT').map((c) => c.body as ProgressState)
  expect(puts.map((p) => p.lessons[L1]?.step)).toEqual([0, 3])
  remote.stop()
})

test('offline: keeps changes in order and sends them when back', async () => {
  const { api, calls, setRespond } = fakeApi()
  const remote = new RemoteProgress(catalog, api, 'u1', { retryMs: 5 })
  remote.start()
  await idle(remote)
  let online = false
  setRespond((call) =>
    online
      ? call.method === 'GET'
        ? { ok: true, status: 200, data: { progress: remote.getState() } }
        : { ok: true, status: 200 }
      : { ok: false, status: 0 },
  )
  remote.recordAnswer(answer(`${L1}#s0`, true))
  remote.recordPosition(L1, 1, 5)
  await vi.waitFor(() => expect(remote.getSyncStatus()).toBe('offline'))
  const before = calls.length
  online = true
  await idle(remote)
  const sent = calls.slice(before).filter((c) => c.method !== 'GET')
  expect(sent.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /answers', 'PUT /progress'])
  expect(remote.getState().questions[`${L1}#s0`]?.correct).toBe(true)
  remote.stop()
})

test('the outbox survives a reload and is sent by the next session', async () => {
  const storage = memoryStorage()
  const first = fakeApi()
  first.setRespond(() => ({ ok: false, status: 503 }))
  const a = new RemoteProgress(catalog, first.api, 'u1', { storage, retryMs: 60_000 })
  a.start()
  a.recordAnswer(answer(`${L1}#s0`, true))
  await vi.waitFor(() => expect(a.getSyncStatus()).toBe('offline'))
  a.stop()
  expect(storage.getItem(`${OUTBOX_PREFIX}u1`)).toContain(`${L1}#s0`)

  const second = fakeApi()
  const b = new RemoteProgress(catalog, second.api, 'u1', { storage })
  b.start()
  await idle(b)
  expect(second.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
    'POST /answers',
    'GET /progress',
  ])
  expect(storage.getItem(`${OUTBOX_PREFIX}u1`)).toBeNull()
  b.stop()
})

test('a request the server rejects as invalid is dropped, not retried forever', async () => {
  const { api, calls, setRespond } = fakeApi()
  setRespond((call) =>
    call.method === 'GET'
      ? { ok: true, status: 200, data: { progress: emptyState() } }
      : { ok: false, status: 422 },
  )
  const remote = new RemoteProgress(catalog, api, 'u1', { retryMs: 5 })
  remote.start()
  remote.recordPosition(L1, 1, 5)
  await idle(remote)
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
  remote.stop()
})

test('a change made while the server copy loads is not overwritten', async () => {
  const { api, setRespond } = fakeApi()
  let release: () => void = () => undefined
  setRespond((call) =>
    call.method === 'GET'
      ? new Promise(
          (r) => (release = () => r({ ok: true, status: 200, data: { progress: emptyState() } })),
        )
      : { ok: true, status: 200 },
  )
  const remote = new RemoteProgress(catalog, api, 'u1')
  remote.start()
  await settle()
  remote.recordPosition(L1, 2, 5)
  release()
  await settle()
  expect(remote.getState().lessons[L1]?.step).toBe(2)
  remote.stop()
})

test('server documents with null milestones parse as browser state', () => {
  const state = fromServer({
    ...emptyState(),
    lessons: {
      [L1]: {
        step: 1,
        steps: 5,
        updatedAt: '2026-03-01T10:00:00.123456Z',
        completedAt: null,
        proficientAt: null,
        masteredAt: null,
      },
    },
  })
  expect(state?.lessons[L1]).toEqual({
    step: 1,
    steps: 5,
    updatedAt: '2026-03-01T10:00:00.123456Z',
  })
})

test('final attempts sync as whole attempts; submit also sends the review items', async () => {
  const { api, calls, server, setRespond } = fakeApi()
  // The server keeps what it is sent, so its copy (loaded after each batch) has the attempt.
  setRespond((call) => {
    if (call.method === 'PUT') {
      const body = call.body as Partial<ProgressState>
      server.state = { ...server.state, finals: { ...server.state.finals, ...body.finals } }
    }
    const data = call.method === 'GET' ? { progress: server.state } : {}
    return { ok: true, status: 200, data }
  })
  const remote = new RemoteProgress(catalog, api, 'u1')
  remote.start()
  await idle(remote)
  const questions = [
    { id: 'de6-spark/bank#q1', order: [1, 0, 2] },
    { id: 'de6-spark/bank#q2', order: [0, 2, 1] },
  ]
  remote.startFinal({ id: 'attempt-0001', syllabus: 'de', questions })
  remote.answerFinal('attempt-0001', 'de6-spark/bank#q1', [1])
  remote.flagFinal('attempt-0001', 'de6-spark/bank#q2', true)
  await idle(remote)
  const puts = calls.filter((c) => c.method === 'PUT').map((c) => c.body as Partial<ProgressState>)
  const last = puts.at(-1)?.finals?.['attempt-0001']
  expect(last?.questions).toEqual(questions)
  expect(last?.answers['de6-spark/bank#q1']?.answer).toEqual([1])
  expect(last?.flags).toEqual(['de6-spark/bank#q2'])

  remote.submitFinal('attempt-0001', {
    correct: 0,
    total: 2,
    passed: false,
    wrong: ['de6-spark/bank#q1', 'de6-spark/bank#q2'],
  })
  await idle(remote)
  const submit = calls.filter((c) => c.method === 'PUT').at(-1)?.body as Partial<ProgressState>
  expect(submit.finals?.['attempt-0001']?.submittedAt).toEqual(expect.any(String))
  expect(Object.keys(submit.review ?? {}).sort()).toEqual([
    'de6-spark/bank#q1',
    'de6-spark/bank#q2',
  ])
  expect(submit.days).toHaveLength(1)
  remote.stop()
})
