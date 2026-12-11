import { accessAuthTime } from './auth-time'

const b64url = (o: object) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

test('reads auth_time from an access token payload', () => {
  expect(accessAuthTime(`h.${b64url({ sub: 's', auth_time: 1765400000 })}.sig`)).toBe(1765400000)
  expect(accessAuthTime(`h.${b64url({ sub: 's' })}.sig`)).toBeUndefined()
  expect(accessAuthTime('not-a-jwt')).toBeUndefined()
  expect(accessAuthTime('h.%%%.sig')).toBeUndefined()
  expect(accessAuthTime(undefined)).toBeUndefined()
})
