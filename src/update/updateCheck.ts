import { GIT_COMMIT } from '../analytics/version.ts'

/**
 * How often to check whether a newer build has been deployed.
 *
 * Ten minutes is frequent enough that a long-lived tab picks up a release soon
 * after it lands, without polling the server on every interaction.
 */
export const UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000

/** Path of the deployed commit marker, relative to the page. */
export const COMMIT_HASH_PATH = './.commit-hash'

/**
 * A git commit hash, optionally with the `-dirty` suffix a local build adds.
 *
 * The marker is validated against this so a server that answers a missing file
 * with an HTML page (Vite's dev and preview servers do) is not mistaken for a
 * commit.
 */
const COMMIT_PATTERN = /^[0-9a-f]{7,40}(-dirty)?$/i

export interface UpdateCheckOptions {
  /** The commit this build was made from. Defaults to `GIT_COMMIT`. */
  currentCommit?: string
  /** Fetch implementation, for tests. Defaults to `globalThis.fetch`. */
  fetchImpl?: typeof fetch
  /** How often to poll. Defaults to `UPDATE_CHECK_INTERVAL_MS`. */
  intervalMs?: number
  /** Path of the deployed commit marker. Defaults to `COMMIT_HASH_PATH`. */
  path?: string
  /** Called once when the deployed commit differs from this build. */
  onOutdated?: () => void
}

export interface UpdateChecker {
  /** Run a single check. Resolves to `true` when an update was detected. */
  check(): Promise<boolean>
  /** Stop polling. */
  stop(): void
}

/**
 * Fetch the commit the deployed site was built from.
 *
 * Returns `null` when the marker is missing, empty, unreachable, or does not
 * look like a commit — for example during local development, where no
 * `.commit-hash` is published and the dev server answers with the app shell.
 */
export async function fetchDeployedCommit(
  fetchImpl: typeof fetch = globalThis.fetch,
  path: string = COMMIT_HASH_PATH,
): Promise<string | null> {
  try {
    const response = await fetchImpl(path, { cache: 'no-store' })
    if (!response.ok) return null
    const commit = (await response.text()).trim()
    return COMMIT_PATTERN.test(commit) ? commit : null
  } catch {
    return null
  }
}

/** Strip the `-dirty` suffix a local build appends to its commit. */
function baseCommit(commit: string): string {
  return commit.replace(/-dirty$/, '')
}

/**
 * Poll for a newer deployment and report it once.
 *
 * The check is skipped when this build's commit is unknown (no git checkout) or
 * when the deployed marker cannot be read, so a missing file never triggers a
 * spurious reload prompt. Once an update is reported the checker stops calling
 * `onOutdated`, so the player is asked at most once.
 */
export function startUpdateChecker(
  options: UpdateCheckOptions = {},
): UpdateChecker {
  const {
    currentCommit = GIT_COMMIT,
    fetchImpl = globalThis.fetch,
    intervalMs = UPDATE_CHECK_INTERVAL_MS,
    path = COMMIT_HASH_PATH,
    onOutdated,
  } = options

  let reported = false
  let checking = false
  let timer: ReturnType<typeof setInterval> | null = null

  const check = async (): Promise<boolean> => {
    if (reported || checking || currentCommit === 'unknown') return false

    checking = true
    try {
      const deployed = await fetchDeployedCommit(fetchImpl, path)
      if (deployed === null) return false
      if (baseCommit(deployed) === baseCommit(currentCommit)) return false

      reported = true
      onOutdated?.()
      return true
    } finally {
      checking = false
    }
  }

  if (intervalMs > 0) {
    timer = setInterval(() => void check(), intervalMs)
  }

  return {
    check,
    stop(): void {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    },
  }
}
