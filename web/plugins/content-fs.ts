// Reads content/ and web/src/visuals/ from disk and validates them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { validateContent, type ValidationResult } from '../src/content/validate.ts'

const here = import.meta.dirname
export const REPO_ROOT = join(here, '..', '..')
export const CONTENT_DIR = join(REPO_ROOT, 'content')
export const VISUALS_DIR = join(here, '..', 'src', 'visuals')

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Ids with a component file: web/src/visuals/<id>.tsx */
export function readVisualIds(dir = VISUALS_DIR): Set<string> {
  if (!existsSync(dir)) return new Set()
  return new Set(
    readdirSync(dir)
      .filter((f) => /^[a-z0-9]+(-[a-z0-9]+)*\.tsx$/.test(f))
      .map((f) => f.replace(/\.tsx$/, '')),
  )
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
