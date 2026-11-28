import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const designSystem = join(root, 'src', 'design-system')
const components = join(root, 'src', 'components')
const insideDesignSystem = (path) => path.startsWith(designSystem) || path.startsWith(components)
const importSpecifier = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g

const appFiles = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((path) => !insideDesignSystem(path))

const violations = []
for (const path of appFiles) {
  const file = relative(root, path)
  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const [, spec] of line.matchAll(importSpecifier)) {
        const at = `${file}:${i + 1}`
        if (spec.startsWith('.') && insideDesignSystem(resolve(dirname(path), spec))) {
          violations.push(`${at}: '${spec}' reaches into the design system. Import from '@ds' instead.`)
        } else if (spec.startsWith('@ds/')) {
          violations.push(`${at}: '${spec}' is not a design-system entry point. Import from '@ds' instead.`)
        }
      }
    })
}

if (violations.length > 0) {
  console.error(violations.join('\n'))
  process.exit(1)
}
console.log(`check-ds-boundary: ${appFiles.length} app files import the design system only through its entry points`)
