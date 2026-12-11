// Where an app's uploads live, and what survives common operations. Checked with Docker
// Engine 29 and Compose v2: a recreate keeps named and anonymous volumes, `down` removes
// containers (and their writable layers), `down -v` also removes the project's volumes.
export type Storage = 'layer' | 'named' | 'bind' | 'tmpfs'
export type EventId = 'restart' | 'reboot' | 'recreate' | 'down' | 'down-v'

export interface Settings {
  storage: Storage
}

export interface Outcome {
  event: EventId
  command: string
  kept: boolean
  why: string
  line: number
}

export const EVENTS: readonly { id: EventId; command: string }[] = [
  { id: 'restart', command: 'docker compose restart app' },
  { id: 'reboot', command: 'sudo reboot (restart: unless-stopped)' },
  { id: 'recreate', command: 'docker compose up -d (new image tag)' },
  { id: 'down', command: 'docker compose down; docker compose up -d' },
  { id: 'down-v', command: 'docker compose down -v; docker compose up -d' },
]

export function code(s: Settings): string[] {
  const head = ['services:', '  app:', '    image: learn-app:1.4']
  switch (s.storage) {
    case 'layer':
      return [...head, '    # nothing mounted: /data/uploads is in the container']
    case 'named':
      return [...head, '    volumes: [uploads:/data/uploads]', 'volumes:', '  uploads: {}']
    case 'bind':
      return [...head, '    volumes: [./uploads:/data/uploads]']
    case 'tmpfs':
      return [...head, '    tmpfs: [/data/uploads]']
  }
}

function decide(storage: Storage, event: EventId): { kept: boolean; why: string } {
  if (storage === 'tmpfs')
    return event === 'restart' || event === 'reboot' || event === 'recreate'
      ? { kept: false, why: 'tmpfs lives in memory and is emptied whenever the process stops' }
      : { kept: false, why: 'tmpfs lives in memory and goes with the container' }
  if (storage === 'bind')
    return {
      kept: true,
      why:
        event === 'down-v'
          ? 'down -v removes volumes, but a bind mount is a host folder'
          : 'The files are in a host folder that Docker never deletes',
    }
  if (storage === 'named')
    return event === 'down-v'
      ? { kept: false, why: 'down -v deletes the project’s named volumes' }
      : { kept: true, why: 'The volume outlives the container and is mounted again' }
  // writable layer
  if (event === 'restart' || event === 'reboot')
    return { kept: true, why: 'Same container, same writable layer' }
  return {
    kept: false,
    why:
      event === 'recreate'
        ? 'A new container starts with a new, empty writable layer'
        : 'down removed the container and its writable layer',
  }
}

export function outcomes(s: Settings): Outcome[] {
  const lines = code(s)
  const line = Math.max(
    0,
    lines.findIndex((l) => l.includes('/data/uploads')),
  )
  return EVENTS.map((e) => ({ event: e.id, command: e.command, line, ...decide(s.storage, e.id) }))
}
