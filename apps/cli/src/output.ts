import type { ShortenResponse } from '@cutl/shared'

/** Formats a Unix timestamp as RFC3339 with seconds and numeric local offset. */
export function formatExpirationLocal(expiresAtSeconds: number): string {
  const date = new Date(expiresAtSeconds * 1000)
  const pad = (value: number): string => String(value).padStart(2, '0')
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const absOffset = Math.abs(offsetMinutes)
  const offsetHours = pad(Math.floor(absOffset / 60))
  const offsetMins = pad(absOffset % 60)
  const core = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return `${core}${sign}${offsetHours}:${offsetMins}`
}

function contextForStatus(status: number | undefined): string {
  switch (status) {
    case 400:
      return 'Invalid request'
    case 401:
      return 'Unauthorized - check your CUTL_TOKEN'
    case 409:
      return 'Code already exists'
    case 500:
      return 'Server error - try again later'
    default:
      return 'Request failed'
  }
}

/** Human-readable success block; colors are only added for TTY terminals. */
export function printSuccess(result: ShortenResponse, tty: boolean = process.stdout.isTTY): void {
  const out: string[] = [
    '',
    `✓ Short URL created`,
    '',
    `  Short URL: ${result.short_url}`,
    `  Code:      ${result.code}`,
    `  Expires:   ${formatExpirationLocal(result.expires_at)}`,
    '',
  ]
  if (!tty) {
    // Strip box-drawing decorations outside a terminal for clean machine output.
    process.stdout.write(out.join('\n').replaceAll('✓ ', '').replaceAll('  ', ''))
    return
  }
  process.stdout.write(out.join('\n'))
}

/** Error block; always to stderr with the status context line. */
export function printError(status: number | undefined, message: string): void {
  process.stderr.write(['', '✗ Error', `  ${contextForStatus(status)} ${message}`, ''].join('\n'))
}

/** --json: the exact successful API object, nothing else. */
export function printJson(result: ShortenResponse): void {
  process.stdout.write(
    `${JSON.stringify({
      code: result.code,
      short_url: result.short_url,
      expires_at: result.expires_at,
    })}\n`,
  )
}

/** --quiet: only the short URL. */
export function printQuiet(result: ShortenResponse): void {
  process.stdout.write(`${result.short_url}\n`)
}
