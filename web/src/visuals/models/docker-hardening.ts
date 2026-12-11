// An attacker has code execution inside the API container. Which of five moves work, given
// the service's hardening settings? Simplified from Docker's documented behaviour: a non-root
// process has no effective capabilities, no-new-privileges stops setuid binaries from raising
// privileges, cap_drop removes even root's capabilities, and the Docker socket is root:docker 0660.
export interface Settings {
  nonRoot: boolean
  readOnly: boolean
  capDrop: boolean
  noNewPrivs: boolean
  dockerSock: boolean
}

export interface Move {
  text: string
  worked: boolean
  why: string
  line: number
}

export interface Attack {
  moves: Move[]
  hostTaken: boolean
}

export function code(s: Settings): string[] {
  return [
    'services:',
    '  api:',
    '    image: ghcr.io/pepper178/learn-api:1.4',
    s.nonRoot ? '    user: "10001"' : '    # user: root (the image default)',
    s.readOnly ? '    read_only: true' : '    # root file system writable',
    ...(s.readOnly ? ['    tmpfs: [/tmp]'] : []),
    s.capDrop ? '    cap_drop: [ALL]' : "    # Docker's default capabilities",
    s.noNewPrivs
      ? '    security_opt: [no-new-privileges:true]'
      : '    # setuid binaries can raise privileges',
    s.dockerSock
      ? '    volumes: [/var/run/docker.sock:/var/run/docker.sock]'
      : '    # no Docker socket mounted',
    '    mem_limit: 512m',
    '    pids_limit: 200',
  ]
}

export function attack(s: Settings): Attack {
  const lines = code(s)
  const at = (needle: string) =>
    Math.max(
      0,
      lines.findIndex((l) => l.includes(needle)),
    )
  const userLine = at('user')
  const roLine = at(s.readOnly ? 'read_only' : 'root file system')
  const capLine = at(s.capDrop ? 'cap_drop' : 'default capabilities')
  const nnpLine = at(s.noNewPrivs ? 'no-new-privileges' : 'setuid')
  const sockLine = at(s.dockerSock ? 'docker.sock' : 'no Docker socket')

  const moves: Move[] = []
  let root = !s.nonRoot
  if (!s.nonRoot) {
    moves.push({
      text: 'Become root',
      worked: true,
      why: 'Already root: the image never switched user',
      line: userLine,
    })
  } else if (s.noNewPrivs) {
    moves.push({
      text: 'Become root through a vulnerable setuid binary',
      worked: false,
      why: 'no-new-privileges: setuid bits are ignored',
      line: nnpLine,
    })
  } else {
    root = true
    moves.push({
      text: 'Become root through a vulnerable setuid binary',
      worked: true,
      why: 'Nothing stops a setuid binary from raising privileges',
      line: nnpLine,
    })
  }

  const write = (text: string, what: string): Move =>
    s.readOnly
      ? { text, worked: false, why: 'The root file system is read-only', line: roLine }
      : !root
        ? {
            text,
            worked: false,
            why: `uid 10001 cannot write ${what}, which root owns`,
            line: userLine,
          }
        : {
            text,
            worked: true,
            why: 'Root on a writable file system can change anything',
            line: roLine,
          }
  moves.push(write('Plant a backdoor in the app code', 'the app code'))
  moves.push(write('Install scanning tools with apt-get', 'the package folders'))

  moves.push(
    s.capDrop
      ? {
          text: 'Sniff the network with raw sockets',
          worked: false,
          why: 'cap_drop ALL removed NET_RAW, even from root',
          line: capLine,
        }
      : !root
        ? {
            text: 'Sniff the network with raw sockets',
            worked: false,
            why: 'A non-root process has no effective capabilities',
            line: userLine,
          }
        : {
            text: 'Sniff the network with raw sockets',
            worked: true,
            why: "Root keeps NET_RAW among Docker's default capabilities",
            line: capLine,
          },
  )

  let hostTaken = false
  if (!s.dockerSock) {
    moves.push({
      text: 'Take over the host',
      worked: false,
      why: 'No Docker socket inside: no API to ask',
      line: sockLine,
    })
  } else if (!root) {
    moves.push({
      text: 'Take over the host',
      worked: false,
      why: "The socket is root:docker 0660, and uid 10001's group is not the host's docker group",
      line: sockLine,
    })
  } else {
    hostTaken = true
    moves.push({
      text: 'Take over the host',
      worked: true,
      why: 'Ask the socket for a privileged container with / mounted',
      line: sockLine,
    })
  }
  return { moves, hostTaken }
}
