import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RECOGNITION_RULES,
  DEFAULT_SHELL_TOOL_NAMES,
  cmdTimeoutParser,
  normalizeCommand,
  posixSleepParser,
  powershellSleepParser,
} from '../../host/domain/audit/recognition.js'

describe('normalizeCommand', () => {
  it('去首尾空白并折叠连续空白', () => {
    expect(normalizeCommand('  a  b  ')).toBe('a b')
    expect(normalizeCommand('a\tb')).toBe('a b')
    expect(normalizeCommand('a\n\n b \t c')).toBe('a b c')
  })
})

describe('缺省 shell 工具名清单（判据 10）', () => {
  it('缺省清单恰为官方注册的 shell 工具名 pwsh 与 bash', () => {
    expect([...DEFAULT_SHELL_TOOL_NAMES]).toEqual(['pwsh', 'bash'])
    expect([...DEFAULT_RECOGNITION_RULES.shellToolNames]).toEqual([
      'pwsh',
      'bash',
    ])
  })
})

describe('识别范围（判据 11）', () => {
  it('清单内工具的睡眠命令文本可识别，清单外工具不参与', () => {
    expect(powershellSleepParser().parse('Start-Sleep 5')).toBe(5)
    expect(posixSleepParser().parse('sleep 5')).toBe(5)
    expect(posixSleepParser().parse('curl https://example.com')).toBeUndefined()
    expect(powershellSleepParser().parse('Get-ChildItem')).toBeUndefined()
    expect(cmdTimeoutParser().parse('dir /w')).toBeUndefined()
  })
})

describe('命令归一分组（判据 12）', () => {
  it('规范化后相同的命令文本归入同一组', () => {
    expect(normalizeCommand('  a  b ')).toBe(normalizeCommand('a b'))
    expect(normalizeCommand('a\tb')).toBe(normalizeCommand('a b'))
    expect(normalizeCommand('git status')).not.toBe(
      normalizeCommand('git  Status'),
    )
  })
})

describe('PowerShell Start-Sleep（判据 13–15、20）', () => {
  const parse = powershellSleepParser().parse

  it('命名参数 -Seconds / -s 按秒、-Milliseconds / -ms 换算为秒并保留小数', () => {
    expect(parse('Start-Sleep -Seconds 3')).toBe(3)
    expect(parse('Start-Sleep -s 2')).toBe(2)
    expect(parse('Start-Sleep -Milliseconds 1500')).toBe(1.5)
    expect(parse('Start-Sleep -ms 250')).toBe(0.25)
  })

  it('不带命名参数时裸位置参数按秒计', () => {
    expect(parse('Start-Sleep 5')).toBe(5)
  })

  it('命名参数与位置参数同时出现时忽略位置参数', () => {
    expect(parse('Start-Sleep 9 -Seconds 4')).toBe(4)
  })

  it('多个命名参数取最后一个命中的', () => {
    expect(parse('Start-Sleep -s 1 -Seconds 7')).toBe(7)
    expect(parse('Start-Sleep -Seconds 7 -ms 500')).toBe(0.5)
  })

  it('命令名与参数名大小写不敏感', () => {
    expect(parse('start-sleep -SECONDS 2')).toBe(2)
    expect(parse('START-SLEEP -Seconds 3')).toBe(3)
  })

  it('非数值操作数不识别', () => {
    expect(parse('Start-Sleep -Seconds abc')).toBeUndefined()
    expect(parse('Start-Sleep abc')).toBeUndefined()
    expect(parse('Start-Sleep')).toBeUndefined()
  })
})

describe('POSIX sleep（判据 16–17、20）', () => {
  const parse = posixSleepParser().parse

  it('操作数带小写 s / m / h 后缀时换算为秒，无后缀即秒', () => {
    expect(parse('sleep 2s')).toBe(2)
    expect(parse('sleep 3m')).toBe(180)
    expect(parse('sleep 1h')).toBe(3600)
    expect(parse('sleep 90')).toBe(90)
  })

  it('带多个操作数时各操作数换算后求和', () => {
    expect(parse('sleep 1 30s 2m')).toBe(151)
    expect(parse('sleep 1s 1m 1h')).toBe(3661)
  })

  it('大写后缀不识别——后缀只认小写', () => {
    expect(parse('sleep 2S')).toBeUndefined()
    expect(parse('sleep 3M')).toBeUndefined()
  })

  it('非数值操作数不识别', () => {
    expect(parse('sleep abc')).toBeUndefined()
    expect(parse('sleep 5x')).toBeUndefined()
    expect(parse('sleep')).toBeUndefined()
  })
})

describe('cmd timeout（判据 18–19）', () => {
  const parse = cmdTimeoutParser().parse

  it('timeout 后只有时长、无其余操作数时按秒计，/t 可省', () => {
    expect(parse('timeout 30')).toBe(30)
    expect(parse('timeout /t 15')).toBe(15)
    expect(parse('timeout 15 /t')).toBe(15)
  })

  it('timeout 之后还有其它操作数时不计为睡眠等待', () => {
    expect(parse('timeout 5 some-command')).toBeUndefined()
    expect(parse('timeout 10 curl https://example.com')).toBeUndefined()
  })

  it('命令名与选项大小写不敏感', () => {
    expect(parse('TIMEOUT 30')).toBe(30)
    expect(parse('timeout /T 15')).toBe(15)
  })

  it('非数值时长不识别', () => {
    expect(parse('timeout abc')).toBeUndefined()
    expect(parse('timeout /t abc')).toBeUndefined()
    expect(parse('timeout')).toBeUndefined()
  })
})

describe('缺省规则组合', () => {
  it('三解析器依次尝试，首个命中即计', () => {
    const rules = DEFAULT_RECOGNITION_RULES
    expect(rules.sleepParsers).toHaveLength(3)
    expect([...rules.shellToolNames]).toEqual(['pwsh', 'bash'])
  })
})
