import { vi } from 'vitest'

import type { Progress } from '../progress/progress'

export function spyProgress() {
  return {
    recordAnswer: vi.fn(),
    recordPosition: vi.fn(),
    recordLessonComplete: vi.fn(),
    recordExamAttempt: vi.fn(),
  } satisfies Progress
}
