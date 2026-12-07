import { describe, expect, it } from 'vitest'
import { platformViolations } from '../../lints/lint-platform.mjs'

const RULE_CMD = 'platform-command'
const RULE_CASE = 'case-normalization'
const RULE_BACKSLASH = 'backslash-path'

const run = (code: string) => platformViolations('x.mjs', code)
const rulesOf = (code: string) => run(code).map((v) => v.rule)

const inIfBlock = (inner: string) =>
  `if (process.platform === 'win32') {\n  ${inner}\n}\n`
const inTernary = (a: string, b: string) =>
  `const x = process.platform === 'win32' ? ${a} : ${b}\n`
const inAndGuard = (expr: string) =>
  `const ok = process.platform === 'win32' && ${expr}\n`

describe('规则 1：平台专有命令字面', () => {
  it('分支外字符串中的命令字面即违规', () => {
    expect(rulesOf(`spawnSync('taskkill', ['/pid', '1'])\n`)).toEqual([
      RULE_CMD,
    ])
    expect(rulesOf(`const s = 'icacls'\n`)).toContain(RULE_CMD)
  })

  it('大小写敏感：CMD 不命中，cmd 命中', () => {
    expect(rulesOf(`const a = 'CMD'\n`)).not.toContain(RULE_CMD)
    expect(rulesOf(`const a = 'cmd'\n`)).toContain(RULE_CMD)
  })

  it('词边界：包含 cmd 的更长标识符不命中', () => {
    expect(rulesOf(`const a = 'cmder'\n`)).not.toContain(RULE_CMD)
  })

  it("win32 比较写法自身不是违规对象（'win32' 不在名单）", () => {
    expect(run(inIfBlock(`console.log('ok')\n`))).toEqual([])
    expect(run(`const isWin = process.platform === 'win32'\n`)).toEqual([])
  })

  it('非 win32 判分支的 if 不放行（认不出视为分支外）', () => {
    const code = `if (process.platform !== 'win32') {\n  const s = 'taskkill'\n}\n`
    expect(rulesOf(code)).toEqual([RULE_CMD])
    const isWinVar = `const isWin = process.platform === 'win32'\nif (isWin) {\n  const s = 'taskkill'\n}\n`
    expect(rulesOf(isWinVar)).toEqual([RULE_CMD])
  })

  it('行尾豁免只放行所在行', () => {
    const code = [
      `const a = 'taskkill' // platform-exempt: 测试豁免`,
      `const b = 'icacls'`,
      '',
    ].join('\n')
    const vs = run(code)
    expect(vs.map((v) => v.rule)).toEqual([RULE_CMD])
    expect(vs[0]?.line).toBe(2)
  })
})

describe('规则 2：路径大小写归一调用', () => {
  it('分支外 toLowerCase/toUpperCase/localeCompare 即违规', () => {
    expect(rulesOf(`const a = p.toLowerCase()\n`)).toEqual([RULE_CASE])
    expect(rulesOf(`const a = p.toUpperCase()\n`)).toEqual([RULE_CASE])
    expect(rulesOf(`const a = a.localeCompare(b)\n`)).toEqual([RULE_CASE])
  })

  it('三种可识别形态内放行：if 块、三元 win32 支、&& 右 operand', () => {
    expect(run(inIfBlock(`const a = p.toLowerCase()\n`))).toEqual([])
    expect(run(inTernary(`p.toLowerCase()`, `p`))).toEqual([])
    expect(run(inAndGuard(`p.toLowerCase() !== q`))).toEqual([])
  })

  it('三元 b 支不算 win32 区', () => {
    expect(rulesOf(inTernary(`p`, `q.toLowerCase()`))).toEqual([RULE_CASE])
  })

  it('非路径用途走行尾豁免', () => {
    const code = `const ext = name.toLowerCase() // platform-exempt: 扩展名归一，非路径比较\n`
    expect(run(code)).toEqual([])
  })
})

describe('规则 3：反斜杠路径字面', () => {
  it('被路径形字符夹持的 \\\\ 转义即违规（不看分支）', () => {
    const vs = run(`const p = 'C:\\\\Users\\\\me'\n`)
    expect(vs.map((v) => v.rule)).toEqual([RULE_BACKSLASH, RULE_BACKSLASH])
  })

  it('单个反斜杠字符、分隔符归一、正则转义不算', () => {
    expect(run(`const sep = replaceAll('\\\\', '/')\n`)).toEqual([])
    expect(run(`const re = /[/\\\\]/\n`)).toEqual([])
    expect(run(`const nl = 'a\\nb'\n`)).toEqual([])
  })

  it('win32 分支内同样违规（规则 3 不看分支）', () => {
    expect(rulesOf(inIfBlock(`const p = 'C:\\\\x'\n`))).toEqual([
      RULE_BACKSLASH,
    ])
  })

  it('行尾豁免放行', () => {
    const code = `const p = 'C:\\\\x' // platform-exempt: 一次性迁移工具的卷根字面\n`
    expect(run(code)).toEqual([])
  })
})

describe('扫描面与输出形态', () => {
  it('返回值带 rule/rel/line/message 且行号准确', () => {
    const code = `\n\nconst a = 'wmic'\n`
    const vs = run(code)
    expect(vs).toHaveLength(1)
    expect(vs[0]).toMatchObject({ rule: RULE_CMD, rel: 'x.mjs', line: 3 })
    expect(typeof vs[0]?.message).toBe('string')
    expect(vs[0]?.message.length).toBeGreaterThan(0)
  })

  it('注释中的命令字面不命中（注释已剥）', () => {
    expect(run(`// taskkill icacls pwsh\nconst a = 1\n`)).toEqual([])
  })
})
