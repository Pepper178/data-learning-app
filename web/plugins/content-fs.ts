// Reads content/ and web/src/visuals/ from disk and validates them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { validateContent, type ValidationResult } from '../src/content/validate.ts'
import { visualIds } from '../src/visuals/registry.ts'

const here = import.meta.dirname
export const REPO_ROOT = join(here, '..', '..')
/** content/, or another tree for test builds (the final-test e2e uses a fixture bank). */
export const CONTENT_DIR = process.env.CONTENT_DIR
  ? resolve(process.env.CONTENT_DIR)
  : join(REPO_ROOT, 'content')
export const VISUALS_DIR = join(here, '..', 'src', 'visuals')

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Ids registered in web/src/visuals/registry.ts. */
export function readVisualIds(): Set<string> {
  return new Set(visualIds)
}

export function readContentFiles(dir = CONTENT_DIR): Record<string, string> {
  const files: Record<string, string> = {}
  for (const path of walk(dir)) {
    if (!/\.ya?ml$/.test(path)) continue
    files[relative(dir, path).split(sep).join('/')] = readFileSync(path, 'utf8')
  }
  return files
}

export function loadContent(): ValidationResult & { fileCount: number } {
  const files = readContentFiles()
  const result = validateContent({ files, visualIds: readVisualIds() })
  return { ...result, fileCount: Object.keys(files).length }
}
