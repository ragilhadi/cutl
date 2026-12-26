/**
 * Host permission helpers for optional Chrome permissions.
 *
 * Chrome match patterns cover scheme/host rather than a single port or API
 * path — this is disclosed in the options UI and code additionally enforces
 * the exact configured origin before any request.
 */

export function originToPattern(origin: string): string {
  const parsed = new URL(origin)
  if (parsed.protocol !== 'https:' && !isLoopbackOrigin(origin)) {
    throw new Error('Only HTTPS hosts (or loopback HTTP) can be authorized')
  }
  return `${parsed.protocol}//${parsed.hostname}/*`
}

export function isLoopbackOrigin(origin: string): boolean {
  const parsed = new URL(origin)
  const host = parsed.hostname.toLowerCase()
  return parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(host)
}

export function permissionsApi(): {
  contains: (perms: { origins?: string[] }) => Promise<boolean>
  request: (perms: { origins?: string[] }) => Promise<boolean>
  remove: (perms: { origins?: string[] }) => Promise<boolean>
} {
  return {
    contains: (perms) => chrome.permissions.contains(perms),
    request: (perms) => chrome.permissions.request(perms),
    remove: (perms) => chrome.permissions.remove(perms),
  }
}

/** True when the exact-origin pattern is already granted. */
export async function hasOriginPermission(origin: string): Promise<boolean> {
  return permissionsApi().contains({ origins: [originToPattern(origin)] })
}

/**
 * Requests access for the selected host. Must be called synchronously in the
 * activation handler (before async work) so Chrome keeps a valid user gesture.
 * Returns false when denied; callers must keep previous configuration.
 */
export async function requestOriginPermission(origin: string): Promise<boolean> {
  return permissionsApi().request({ origins: [originToPattern(origin)] })
}

/** Drops the old host permission after a successful new configuration. */
export async function releaseOriginPermission(origin: string): Promise<void> {
  try {
    await permissionsApi().remove({ origins: [originToPattern(origin)] })
  } catch {
    // Removing an already-absent permission is not an error for the user.
  }
}
