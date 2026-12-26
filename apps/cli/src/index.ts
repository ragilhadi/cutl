import {
  ClientError,
  createShortLink,
  type ShortenRequest,
  ValidationError,
  validateCode,
  validateUrl,
} from '@cutl/shared'
import { Command } from 'commander'
import releaseVersion from '../../../version/version' with { type: 'text' }
import { resolveServerConfig } from './config'
import { printError, printJson, printQuiet, printSuccess } from './output'

const program = new Command()

program
  .name('cutl')
  .description('Shorten URLs using the cutl API')
  .version(releaseVersion.trim().replace(/^v/, ''))
  .argument('[url]', 'destination URL to shorten')
  .option('-c, --code <code>', 'custom short code (1-32 chars: letters, digits, - or _)')
  .option('-t, --ttl <ttl>', 'time to live, e.g. 5m, 1h, 7d (min 5m, max 30d)')
  .option('-s, --server <url>', 'cutl server origin (overrides $CUTL_SERVER)')
  .option('--json', 'print the exact successful API object as JSON')
  .option('--quiet', 'print only the short URL')
  .action(
    async (
      url: string | undefined,
      options: Record<string, string | boolean | undefined>,
      command,
    ) => {
      if (options.json && options.quiet) {
        process.stderr.write('cutl: --json and --quiet are mutually exclusive\n')
        process.exit(2)
      }
      if (!url) {
        process.stderr.write('cutl: a URL argument is required\n\n')
        command.help({ error: true } as never)
        return
      }
      const request: ShortenRequest = { url }
      try {
        request.url = validateUrl(url)
        if (typeof options.code === 'string') {
          request.code = validateCode(options.code)
        }
        if (typeof options.ttl === 'string') {
          request.ttl = options.ttl
        }
      } catch (error) {
        if (error instanceof ValidationError) {
          process.stderr.write(`cutl: ${error.message}\n`)
          process.exit(2)
        }
        throw error
      }

      let config: ReturnType<typeof resolveServerConfig>
      try {
        config = resolveServerConfig({
          server: typeof options.server === 'string' ? options.server : undefined,
        })
      } catch (error) {
        if (error instanceof ValidationError) {
          process.stderr.write(`cutl: ${error.message}\n`)
          process.exit(2)
        }
        throw error
      }

      // Ctrl-C must terminate promptly; AbortSignal.timeout bounds the request.
      process.on('SIGINT', () => process.exit(130))

      try {
        const result = await createShortLink(
          { server: config.server, token: config.token },
          request,
        )
        if (options.json) {
          printJson(result)
        } else if (options.quiet) {
          printQuiet(result)
        } else {
          printSuccess(result)
        }
        process.exit(0)
      } catch (error) {
        if (error instanceof ClientError) {
          printError(error.status, error.message)
          process.exit(1)
        }
        printError(undefined, error instanceof Error ? error.message : 'Unknown error')
        process.exit(1)
      }
    },
  )

try {
  await program.parseAsync()
} catch (error) {
  printError(undefined, error instanceof Error ? error.message : 'Unknown error')
  process.exit(1)
}
