import { ApiClient, type TokenSource } from './api'

function tokens(values: (string | undefined)[], renewOk = true) {
  let i = 0
  const source: TokenSource = {
    token: vi.fn(() => Promise.resolve(values[Math.min(i, values.length - 1)])),
    renew: vi.fn(() => {
      i++
      return Promise.resolve(renewOk)
    }),
  }
  return source
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

test('sends the bearer token and parses JSON', async () => {
  const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(json(200, { a: 1 })))
  const api = new ApiClient(tokens(['t1']), vi.fn(), fetchImpl)
  const res = await api.request('PUT', '/progress', { version: 1 })
  expect(res).toEqual({ ok: true, status: 200, data: { a: 1 } })
  const [url, init] = fetchImpl.mock.calls[0] ?? []
  expect(url).toBe('/api/progress')
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer t1' })
  expect(init?.credentials).toBe('omit')
  expect(init?.body).toBe('{"version":1}')
})

test('a 401 renews the token once and retries', async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(401, {}))
    .mockResolvedValueOnce(json(200, {}))
  const source = tokens(['old', 'new'])
  const onUnauthorized = vi.fn()
  const res = await new ApiClient(source, onUnauthorized, fetchImpl).request('GET', '/me')
  expect(res.ok).toBe(true)
  expect(fetchImpl.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer new' })
  expect(onUnauthorized).not.toHaveBeenCalled()
})

test('a session that cannot be renewed signs the learner out', async () => {
  const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(json(401, {})))
  const onUnauthorized = vi.fn()
  const res = await new ApiClient(tokens(['t'], false), onUnauthorized, fetchImpl).request(
    'GET',
    '/me',
  )
  expect(res.status).toBe(401)
  expect(onUnauthorized).toHaveBeenCalledOnce()
  expect(fetchImpl).toHaveBeenCalledOnce()
})

test('a network failure is status 0, a 204 has no body', async () => {
  const offline = new ApiClient(tokens(['t']), vi.fn(), () => Promise.reject(new TypeError()))
  expect(await offline.request('GET', '/me')).toEqual({ ok: false, status: 0 })
  const empty = new ApiClient(tokens(['t']), vi.fn(), () =>
    Promise.resolve(new Response(null, { status: 204 })),
  )
  expect(await empty.request('DELETE', '/me')).toEqual({ ok: true, status: 204, data: undefined })
})
