// Two committed updates to `inventory`, a checkpoint between them, then a crash and recovery.
// With synchronous_commit = off, a commit returns before its WAL record is flushed.
export interface WalState {
  /** Pages in shared buffers; `*` marks a dirty page. */
  buffers: readonly string[]
  walBuffers: readonly string[]
  walDisk: readonly string[]
  dataFiles: readonly string[]
  /** Committed changes whose WAL never reached disk (after the crash). */
  lost: number
}

export const STEP_COUNT = 7
export const CRASH_STEP = 5

export function walState(step: number, syncOff: boolean): WalState {
  const committedB = syncOff ? [] : ['rec B · page 9']
  switch (step) {
    case 0:
      return {
        buffers: ['page 7', 'page 9'],
        walBuffers: [],
        walDisk: [],
        dataFiles: ['page 7 v1', 'page 9 v1'],
        lost: 0,
      }
    case 1:
      return {
        buffers: ['page 7*', 'page 9'],
        walBuffers: ['rec A · page 7'],
        walDisk: [],
        dataFiles: ['page 7 v1', 'page 9 v1'],
        lost: 0,
      }
    case 2:
      return syncOff
        ? {
            buffers: ['page 7*', 'page 9'],
            walBuffers: ['rec A · page 7'],
            walDisk: [],
            dataFiles: ['page 7 v1', 'page 9 v1'],
            lost: 0,
          }
        : {
            buffers: ['page 7*', 'page 9'],
            walBuffers: [],
            walDisk: ['rec A · page 7'],
            dataFiles: ['page 7 v1', 'page 9 v1'],
            lost: 0,
          }
    case 3:
      return {
        buffers: ['page 7', 'page 9'],
        walBuffers: [],
        walDisk: ['rec A · page 7', 'checkpoint'],
        dataFiles: ['page 7 v2', 'page 9 v1'],
        lost: 0,
      }
    case 4:
      return {
        buffers: ['page 7', 'page 9*'],
        walBuffers: syncOff ? ['rec B · page 9'] : [],
        walDisk: ['rec A · page 7', 'checkpoint', ...committedB],
        dataFiles: ['page 7 v2', 'page 9 v1'],
        lost: 0,
      }
    case 5:
      return {
        buffers: [],
        walBuffers: [],
        walDisk: ['rec A · page 7', 'checkpoint', ...committedB],
        dataFiles: ['page 7 v2', 'page 9 v1'],
        lost: syncOff ? 1 : 0,
      }
    default:
      return syncOff
        ? {
            buffers: ['page 7', 'page 9'],
            walBuffers: [],
            walDisk: ['rec A · page 7', 'checkpoint'],
            dataFiles: ['page 7 v2', 'page 9 v1'],
            lost: 1,
          }
        : {
            buffers: ['page 7', 'page 9'],
            walBuffers: [],
            walDisk: ['rec A · page 7', 'checkpoint', 'rec B · page 9', 'checkpoint 2'],
            dataFiles: ['page 7 v2', 'page 9 v2'],
            lost: 0,
          }
  }
}

/** WAL records after the last checkpoint: what recovery must replay. */
export function toReplay(s: WalState): number {
  const last = s.walDisk.findLastIndex((r) => r.startsWith('checkpoint'))
  return s.walDisk.length - last - 1
}

export function dirtyPages(s: WalState): number {
  return s.buffers.filter((p) => p.endsWith('*')).length
}

export function captions(syncOff: boolean): string[] {
  return [
    'Pages 7 and 9 of inventory are cached in shared buffers and match the data files.',
    'UPDATE a row on page 7. The page changes in memory only (dirty), and a WAL record of the change goes to the WAL buffers.',
    syncOff
      ? 'COMMIT returns at once. The WAL record is still in memory; the WAL writer flushes it within about 3 × wal_writer_delay (600 ms by default).'
      : 'COMMIT flushes the WAL up to this record to disk, then returns. The data file still holds the old page 7, and that is fine.',
    'CHECKPOINT: the WAL is flushed, every dirty page is written to the data files, and the redo point moves here. Older WAL is no longer needed for recovery.',
    syncOff
      ? 'UPDATE page 9 and COMMIT. The commit returns, but its WAL record is still in the WAL buffers.'
      : 'UPDATE page 9 and COMMIT. Its WAL record is flushed; page 9 stays dirty in memory.',
    syncOff
      ? 'Crash. Shared buffers and WAL buffers are gone, including the WAL record of a commit the client was told succeeded.'
      : 'Crash. Shared buffers are gone. The data files hold the old page 9, but its committed change is in the WAL on disk.',
    syncOff
      ? 'Recovery replays the WAL from the redo point. There is nothing to replay: commit B is lost, though the database is consistent.'
      : 'Recovery replays the WAL from the redo point: record B rebuilds page 9, and a checkpoint at the end of recovery writes it out. Only WAL after the last checkpoint is read, so checkpoints bound recovery time.',
  ]
}
