import { useState } from 'react'

import { ChoiceView, MachineView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  dangling,
  dfGb,
  duGb,
  exists,
  fill,
  FILE_SIZES,
  INODE,
  inodeLinks,
  linkCount,
  names,
  PATHS,
  PID,
  type Files,
  type LinkEvent,
  type PathChoice,
} from './models/linux-inode-links'

const CODE = [
  'ln    in/etl.log archive/etl.log',
  'ln -s in/etl.log latest',
  `# loader, PID ${PID}, opens it`,
  'rm    in/etl.log',
  'rm    archive/etl.log',
  '# loader closes it',
  `sudo sh -c ": > /proc/${PID}/fd/3"`,
]
const LINE: Record<LinkEvent['type'], number> = {
  hard: 0,
  soft: 1,
  open: 2,
  rmMain: 3,
  rmArchive: 4,
  close: 5,
  truncate: 6,
}

const facts = (f: Files) => [
  { name: 'link count', value: String(names(f)) },
  { name: 'open by', value: f.open ? `PID ${PID}` : 'nobody' },
  { name: 'df (blocks used)', value: `${dfGb(f)} GB` },
  { name: 'du (by name)', value: `${duGb(f)} GB` },
]

export default function LinuxInodeLinks() {
  return (
    <VisualFrame id="linux-inode-links">
      {({ reducedMotion }) => (
        <LinuxSim
          machine={inodeLinks}
          still={reducedMotion}
          label="Do"
          actions={(f) => [
            { label: 'ln', event: { type: 'hard' } },
            { label: 'ln -s', event: { type: 'soft' } },
            { label: 'Loader opens', event: { type: 'open' }, when: !f.open },
            { label: 'rm in/', event: { type: 'rmMain' } },
            { label: 'rm archive/', event: { type: 'rmArchive' } },
            { label: 'Loader closes', event: { type: 'close' } },
            { label: 'Truncate', event: { type: 'truncate' } },
          ]}
          facts={facts}
          code={(_, event) => (
            <CodePanel
              label="bash, in /srv/etl"
              lines={CODE}
              current={event ? LINE[event.type] : []}
            />
          )}
        >
          {(f) => (
            <div className="boxes boxes--3">
              <Place name="Names" stack empty="no names left">
                {f.main && <Token id="main">in/etl.log → {INODE}</Token>}
                {f.archive && (
                  <Token id="archive" from="main">
                    archive/etl.log → {INODE}
                  </Token>
                )}
                {f.latest && (
                  <Token
                    id="latest"
                    {...(dangling(f) ? { state: 'failed', word: 'dangling' } : {})}
                  >
                    latest ⇢ &quot;in/etl.log&quot;
                  </Token>
                )}
              </Place>
              <Place name="Loader" kind="process" stack empty="no open file">
                {f.open && <Token id="fd">fd 3 → inode {INODE}</Token>}
              </Place>
              <Place name="Disk" kind="store" stack empty="blocks free">
                {exists(f) && (
                  <Token
                    id="inode"
                    rev={`${names(f)}-${dfGb(f)}`}
                    {...(names(f) === 0 ? { state: 'waiting', word: 'no name' } : {})}
                  >
                    inode {INODE}: {dfGb(f)} GB
                  </Token>
                )}
              </Place>
            </div>
          )}
        </LinuxSim>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const PATH_OPTIONS = (Object.keys(PATHS) as PathChoice[]).map((value) => ({
  value,
  label: PATHS[value].path,
}))

/** Learn step 1: the kernel reads a path one directory at a time. */
export function LinuxNameLookup() {
  const [choice, setChoice] = useState<PathChoice>('file')
  const { steps } = PATHS[choice]
  return (
    <ChoiceView
      id="linux-name-lookup"
      controls={
        <Choice label="Open the path" options={PATH_OPTIONS} value={choice} onChange={setChoice} />
      }
      note={
        choice === 'file'
          ? 'Three tables are read, then inode 531 says where the data is.'
          : choice === 'hard'
            ? 'Another name, another directory, the same inode 531.'
            : 'The link is an inode of its own. Its path is read and followed to inode 531.'
      }
    >
      <Place name="Directory tables read" stack>
        {steps.map(([dir, entry], i) => (
          <Token key={`${choice}-${i}`} id={`${i}`} rev={choice}>
            {dir} {entry}
          </Token>
        ))}
      </Place>
      <Place name="Disk" kind="store" stack>
        <Token id="inode" state="active" word="found">
          inode 531: owner, mode, size, data
        </Token>
      </Place>
    </ChoiceView>
  )
}

/** Learn step 3: the data goes when the count reaches 0. */
export function LinuxLinkCount() {
  return (
    <MachineView
      id="linux-link-count"
      machine={linkCount}
      actions={() => [
        { label: 'rm in/a.csv', event: 'in' as const },
        { label: 'rm old/a.csv', event: 'old' as const },
      ]}
    >
      {(s) => (
        <div className="boxes">
          <Place name="Names" stack empty="no names">
            {s.in && <Token id="in">in/a.csv → 531</Token>}
            {s.old && <Token id="old">old/a.csv → 531</Token>}
          </Place>
          <Place name="Disk" kind="store" stack empty="blocks free">
            {(s.in || s.old) && (
              <Token id="inode" rev={String(Number(s.in) + Number(s.old))}>
                inode 531, links: {Number(s.in) + Number(s.old)}
              </Token>
            )}
          </Place>
        </div>
      )}
    </MachineView>
  )
}

const SIZE_OPTIONS = FILE_SIZES.map((kb) => ({
  value: String(kb),
  label: kb >= 1024 ? '1 MB' : `${kb} KB`,
}))
const count = (n: number) => Math.round(n).toLocaleString('en-US')

/** Learn step 4: small files use up the inodes before the blocks. */
export function LinuxInodeFull() {
  const [kb, setKb] = useState('1')
  const r = fill(Number(kb))
  return (
    <ChoiceView
      id="linux-inode-full"
      controls={
        <Choice label="Size of each file" options={SIZE_OPTIONS} value={kb} onChange={setKb} />
      }
      note={
        r.inodePct === 100 && r.blockPct < 100
          ? `Inodes run out first. ${100 - r.blockPct}% of the space is still free and no file can be made.`
          : r.blockPct === 100 && r.inodePct < 100
            ? 'Blocks run out first. Many inodes are left unused.'
            : 'On paper both run out together. A real disk also needs some blocks for its own tables.'
      }
    >
      <Place name="Full 100 GB ext4, default settings" kind="store" stack>
        <Token id="files" rev={kb}>
          {count(r.files)} files fit
        </Token>
        <Token
          id="inodes"
          rev={kb}
          {...(r.inodePct === 100 ? { state: 'failed', word: 'full' } : {})}
        >
          inodes used: {r.inodePct}%
        </Token>
        <Token
          id="blocks"
          rev={kb}
          {...(r.blockPct === 100 ? { state: 'failed', word: 'full' } : {})}
        >
          blocks used: {r.blockPct}%
        </Token>
      </Place>
    </ChoiceView>
  )
}
