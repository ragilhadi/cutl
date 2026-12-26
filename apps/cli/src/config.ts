import { DEFAULT_SERVER, validateServerUrl } from '@cutl/shared'

export interface CliConfig {
  server: string
  token?: string
}

/** Precedence: explicit flag > environment > documented default. */
export function resolveServerConfig(options: {
  server?: string
  env?: Record<string, string | undefined>
}): CliConfig {
  const env = options.env ?? Bun.env
  const raw = options.server ?? env.CUTL_SERVER ?? DEFAULT_SERVER
  const server = validateServerUrl(raw)
  const token = env.CUTL_TOKEN && env.CUTL_TOKEN.length > 0 ? env.CUTL_TOKEN : undefined
  return { server, token }
}
