// Calls to our API (/api) with the signed-in user's access token. The API derives the
// user from the token alone; nothing here names a user.

export interface ApiResult<T> {
  ok: boolean
  /** HTTP status, or 0 when the request did not reach the server. */
  status: number
  data?: T
}

export interface TokenSource {
  /** The current access token, renewed if it expired; undefined when signed out. */
  token(): Promise<string | undefined>
  /** Get a fresh token after the API rejected one; false if the session is gone. */
  renew(): Promise<boolean>
}

export class ApiClient {
  private readonly tokens: TokenSource
  private readonly fetchImpl: typeof fetch
  private readonly onUnauthorized: () => void

  constructor(
    tokens: TokenSource,
    onUnauthorized: () => void,
    // Wrapped: browsers reject fetch called as a method of another object.
    fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.tokens = tokens
    this.onUnauthorized = onUnauthorized
    this.fetchImpl = fetchImpl
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
    let result = await this.send<T>(method, path, body)
    if (result.status === 401) {
      if (!(await this.tokens.renew())) {
        this.onUnauthorized()
        return result
      }
      result = await this.send<T>(method, path, body)
      if (result.status === 401) this.onUnauthorized()
    }
    return result
  }

  private async send<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
    const token = await this.tokens.token()
    if (!token) return { ok: false, status: 401 }
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    let response: Response
    try {
      response = await this.fetchImpl(`/api${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
      })
    } catch {
      return { ok: false, status: 0 }
    }
    let data: T | undefined
    if (response.status !== 204) {
      try {
        data = (await response.json()) as T
      } catch {
        data = undefined
      }
    }
    return { ok: response.ok, status: response.status, data }
  }
}
