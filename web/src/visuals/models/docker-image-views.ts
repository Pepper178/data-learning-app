// Small views for "Small and safe images". Facts:
// - COPY --from: https://docs.docker.com/build/building/multi-stage/
// - Image contents: https://hub.docker.com/_/python (variants),
//   https://github.com/GoogleContainerTools/distroless (no shell, no package manager)
// - Ownership in a bind mount is checked by number, and root passes the checks:
//   https://docs.docker.com/engine/storage/bind-mounts/ and man 7 capabilities (CAP_DAC_OVERRIDE,
//   which is in Docker's default set)
// - Cache mounts: https://docs.docker.com/build/cache/optimize/#use-cache-mounts
// Sizes, names and package counts are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. What COPY --from takes ----------

export type Taken = 'dist' | 'app'
export const BUILD_FILES = [
  { path: '/usr/local', what: 'node and npm', mb: 160 },
  { path: '/app/node_modules', what: 'packages', mb: 480 },
  { path: '/app/src', what: 'source code', mb: 4 },
  { path: '/app/dist', what: 'the finished website', mb: 3 },
] as const
export const CADDY_MB = 50
export const PATH: Record<Taken, string> = { dist: '/app/dist', app: '/app' }
export const takes = (t: Taken) =>
  BUILD_FILES.filter((f) => f.path === PATH[t] || f.path.startsWith(`${PATH[t]}/`))
export const finalMb = (t: Taken) => takes(t).reduce((mb, f) => mb + f.mb, CADDY_MB)

// ---------- 2. What a base image brings ----------

export type BaseName = 'full' | 'slim' | 'alpine' | 'distroless'
export const BASES: Record<
  BaseName,
  {
    mb: number
    libc: string
    shell: string | null
    packages: string | null
    build: string | null
    note: string
  }
> = {
  full: {
    mb: 1020,
    libc: 'glibc',
    shell: 'bash, sh',
    packages: 'apt',
    build: 'gcc, make, git',
    note: 'Everything you need to build software, and everything an intruder would like to find.',
  },
  slim: {
    mb: 125,
    libc: 'glibc',
    shell: 'bash, sh',
    packages: 'apt',
    build: null,
    note: 'The same Debian without the build tools. You can still open a shell and install a tool to look around.',
  },
  alpine: {
    mb: 50,
    libc: 'musl',
    shell: 'sh',
    packages: 'apk',
    build: null,
    note: 'Small, but another C library: a program built on Debian may not run here.',
  },
  distroless: {
    mb: 50,
    libc: 'glibc',
    shell: null,
    packages: null,
    build: null,
    note: 'Python and its libraries, and no more. Nobody opens a shell here, not an intruder and not you.',
  },
}

// ---------- 3. A user is a number ----------

export type User = 'root' | 'app'
export const UID: Record<User, number> = { root: 0, app: 10001 }
/** Both files belong to uid 0 on the host. The modes are for everybody else. */
export const HOST_FILES = [
  { name: 'smtp.conf', mode: 'rw-r--r--' },
  { name: 'backup.key', mode: 'rw-------' },
] as const
export function access(user: User, mode: string): string {
  if (UID[user] === 0) return 'read and write'
  return mode[6] === 'r' ? 'read only' : 'no access'
}

// ---------- 4. A cache for one RUN ----------

export const PACKAGES = 60
export interface CacheState {
  builds: number
  downloaded: number
}
export interface CacheEvent {
  type: 'build'
}
export const cacheMachine = (mount: boolean): Machine<CacheState, CacheEvent> => ({
  initial: { builds: 0, downloaded: 0 },
  intro: `The app has ${PACKAGES} packages. Build once, then change one package in the lockfile and build again.`,
  step(s) {
    if (s.builds > 1) return null
    const first = s.builds === 0
    const downloaded = first || !mount ? PACKAGES : 1
    return {
      state: { builds: s.builds + 1, downloaded },
      note: first
        ? `uv downloads all ${PACKAGES} packages. ${mount ? 'They land in the cache mount, outside the layer.' : 'What it downloads stays in the layer, next to the installed packages.'}`
        : mount
          ? 'The lockfile changed, so the RUN runs again. Its cache mount is still there: one package is downloaded, 59 are not.'
          : 'The lockfile changed, so the RUN starts from an empty folder again and downloads everything, for one changed package.',
    }
  },
  next: () => ({ type: 'build' }),
})
