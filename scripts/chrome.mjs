// Headless Chrome for the tests and the render scripts, kept away from the person's own Chrome: a
// throwaway profile, and a mock keychain so macOS never asks about "Chrome Safe Storage".
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

export const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// Runs Chrome with `args` until it exits, and resolves with its stdout.
export async function runChrome(args, options) {
  const profile = mkdtempSync(join(tmpdir(), 'orca-calendar-chrome-'))
  try {
    const { stdout } = await promisify(execFile)(
      CHROME,
      ['--headless=new', '--disable-gpu', '--no-first-run', '--use-mock-keychain', '--password-store=basic', `--user-data-dir=${profile}`, ...args],
      options
    )
    return stdout
  } finally {
    // Chrome's helpers may still be writing as it exits.
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}
