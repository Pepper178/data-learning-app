/** `auth_time` from the access token, which the API checks (unverified: UX only). */
export function accessAuthTime(accessToken: string | undefined): number | undefined {
  const part = accessToken?.split('.')[1]
  if (!part) return undefined
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    const value: unknown = (JSON.parse(json) as { auth_time?: unknown }).auth_time
    return typeof value === 'number' ? value : undefined
  } catch {
    return undefined
  }
}
