import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = join(root, 'src')
const allowedCss = new Set(['src/index.css', 'src/design-system/tokens/theme.css'])
const styleAttribute = /(?:^|[\s{(<])style\s*=/

const files = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  // Normalized to forward slashes -- path.relative() returns backslashes on
  // Windows, which would never match allowedCss's forward-slash entries.
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split('\\').join('/'))

const violations = []
for (const file of files) {
  if (file.endsWith('.css') && !allowedCss.has(file)) {
    violations.push(`${file}:1: hand-written CSS file. Style with Tailwind utility classes; tokens belong in src/design-system/tokens/theme.css.`)
  }
  if (!/\.[jt]sx$/.test(file)) continue
  readFileSync(join(root, file), 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (styleAttribute.test(line)) {
        violations.push(`${file}:${i + 1}: inline style attribute. Use Tailwind utility classes via className instead.`)
      }
    })
}

if (violations.length > 0) {
  console.error(violations.join('\n'))
  console.error(`\n${violations.length} styling violation(s). Frontend styling is Tailwind CSS only.`)
  process.exit(1)
}
console.log(`check-no-inline-style: ${files.length} files under src/, no inline styles or hand-written CSS`)
