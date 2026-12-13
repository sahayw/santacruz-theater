import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export function runChecks(checks: Array<() => boolean>): boolean {
  let passed = true
  for (const check of checks) {
    if (!check()) passed = false
  }
  return passed
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const scripts = [
    'check-json.ts',
    'check-reference.ts',
    'check-shows.ts',
    'check-activities.ts',
    'check-services.ts',
    'check-markdown.ts',
    'check-emails.ts'
  ]
  const commands = [
    ...scripts.map((script) => ['--import', 'tsx', join(root, 'scripts', script)]),
    [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run']
  ]
  const passed = runChecks(
    commands.map((args) => () => {
      const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
      if (result.error) console.error(`Could not run ${args.join(' ')}: ${result.error.message}`)
      if (result.signal) console.error(`Check terminated by ${result.signal}: ${args.join(' ')}`)
      return result.status === 0
    })
  )
  if (!passed) process.exitCode = 1
}
