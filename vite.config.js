import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'

/**
 * The git commit the bundle was built from.
 *
 * Analytics pings carry this so a config change can be traced back to an exact
 * revision (`git show <commit>`). It falls back to `"unknown"` outside a git
 * checkout, and appends `-dirty` when the working tree has uncommitted changes
 * so a local build is not mistaken for a clean release.
 */
function gitCommit() {
  try {
    const commit = execSync('git rev-parse HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    })
      .toString()
      .trim()
    if (commit === '') return 'unknown'

    const status = execSync('git status --porcelain', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    })
      .toString()
      .trim()
    return status === '' ? commit : `${commit}-dirty`
  } catch {
    return 'unknown'
  }
}

export default defineConfig({
  base: '',
  define: {
    __GIT_COMMIT__: JSON.stringify(gitCommit()),
  },
})
