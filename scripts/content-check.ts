// pnpm content:check — validates every file in content/ against
// docs/content-guide.md and prints file path + field for each error.
import { formatError } from '../web/src/content/validate.ts'
import { loadContent } from '../web/plugins/content-fs.ts'

const { errors, components, fileCount } = loadContent()

for (const e of errors) console.error(formatError(e))

const lessons = components.reduce((n, c) => n + c.lessons.length, 0)
const summary = `content-check: ${fileCount} file(s), ${components.length} component(s), ${lessons} lesson(s), ${errors.length} error(s)`
if (errors.length > 0) {
  console.error(summary)
  process.exit(1)
}
console.log(summary)
