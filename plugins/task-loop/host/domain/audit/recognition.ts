export interface SleepCommandParser {
  parse(command: string): number | undefined
}

export interface RecognitionRules {
  readonly shellToolNames: readonly string[]
  readonly sleepParsers: readonly SleepCommandParser[]
}

export const DEFAULT_SHELL_TOOL_NAMES = [
  'pwsh',
  'bash',
] as const satisfies readonly string[]

export function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ')
}

function tokensOf(command: string): readonly string[] {
  return command.split(' ').filter((token) => token !== '')
}

function numericValue(token: string): number | undefined {
  return /^\d+(?:\.\d+)?$/.test(token) ? Number(token) : undefined
}

const SECONDS_NAMES: readonly string[] = ['-seconds', '-s']
const MILLISECONDS_NAMES: readonly string[] = ['-milliseconds', '-ms']

export function powershellSleepParser(): SleepCommandParser {
  return {
    parse(command) {
      const tokens = tokensOf(command)
      if (!/^start-sleep$/i.test(tokens[0] ?? '')) return undefined
      let namedSeconds: number | undefined
      let sawNamed = false
      let positional: number | undefined
      for (let i = 1; i < tokens.length; i++) {
        const token = (tokens[i] ?? '').toLowerCase()
        const valueToken = tokens[i + 1]
        const value =
          valueToken === undefined ? undefined : numericValue(valueToken)
        if (value === undefined) {
          if (positional === undefined)
            positional = numericValue(tokens[i] ?? '')
          continue
        }
        if (SECONDS_NAMES.includes(token)) {
          namedSeconds = value
          sawNamed = true
          i++
        } else if (MILLISECONDS_NAMES.includes(token)) {
          namedSeconds = value / 1000
          sawNamed = true
          i++
        } else if (positional === undefined) {
          positional = value
        }
      }
      return sawNamed ? namedSeconds : positional
    },
  }
}

const POSIX_SUFFIX_SECONDS = { s: 1, m: 60, h: 3600 } as const

export function posixSleepParser(): SleepCommandParser {
  return {
    parse(command) {
      const tokens = tokensOf(command)
      if (tokens[0]?.toLowerCase() !== 'sleep' || tokens.length < 2) {
        return undefined
      }
      let total = 0
      for (const token of tokens.slice(1)) {
        const match = /^(\d+(?:\.\d+)?)([smh])?$/.exec(token)
        if (match === null) return undefined
        const value = Number(match[1])
        const suffix = match[2] as keyof typeof POSIX_SUFFIX_SECONDS | undefined
        total +=
          suffix === undefined ? value : value * POSIX_SUFFIX_SECONDS[suffix]
      }
      return total
    },
  }
}

export function cmdTimeoutParser(): SleepCommandParser {
  return {
    parse(command) {
      const tokens = tokensOf(command)
      if (!/^timeout$/i.test(tokens[0] ?? '')) return undefined
      const operands = tokens
        .slice(1)
        .filter((token) => token.toLowerCase() !== '/t')
      if (operands.length !== 1) return undefined
      return numericValue(operands[0] ?? '')
    },
  }
}

export const DEFAULT_SLEEP_PARSERS: readonly SleepCommandParser[] = [
  powershellSleepParser(),
  posixSleepParser(),
  cmdTimeoutParser(),
]

export const DEFAULT_RECOGNITION_RULES: RecognitionRules = {
  shellToolNames: DEFAULT_SHELL_TOOL_NAMES,
  sleepParsers: DEFAULT_SLEEP_PARSERS,
}
