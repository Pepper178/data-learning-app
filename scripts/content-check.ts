// Validates lesson content in content/. Task 02 replaces this stub with the full
// schema and rule checks from docs/content-guide.md. For now it only confirms the
// directory exists and lists the YAML files it would check.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = 'content'

function listYaml(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return listYaml(path)
    return /\.ya?ml$/.test(name) ? [path] : []
  })
}

if (!existsSync(root)) {
  console.error(`content-check: missing ${root}/ directory`)
  process.exit(1)
}

const files = listYaml(root)
console.log(
  `content-check: ${files.length} file(s) found, 0 errors (stub: rules arrive in task 02)`,
)
