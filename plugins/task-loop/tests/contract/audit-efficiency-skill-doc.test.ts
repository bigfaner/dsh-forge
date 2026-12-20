// audit-efficiency SKILL.md 快照契约测试（audit-efficiency——技能正文目标 5 判据逐条落锚）：
// frontmatter name = 目录名 + description 两触发场景；适用与次序 / 读指标 / 归因方法 / 报告 /
// 用词纪律五节按小节标题加关键词锚定，不锚整句；禁词表（项目专有命令名与环境变量名）逐词独立 it。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PKG_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SKILL_PATH = `${PKG_ROOT}skills/audit-efficiency/SKILL.md`

const doc = readFileSync(SKILL_PATH, 'utf8')

/** 禁词表：项目专有命令名与项目专有环境变量名——平台级技能正文一律不得出现。 */
const FORBIDDEN_WORDS = [
  'pnpm',
  'npx',
  'vitest',
  'oxlint',
  'tsc',
  'playwright',
  'AGENTS.md',
  'forge_resolve_path',
  'lint-all',
  'FORGE_',
  'DSH_HOME',
  'E2E_',
  'scripts/',
] as const

describe('audit-efficiency SKILL.md 快照契约', () => {
  it('skill id = 目录名 audit-efficiency（frontmatter name 与目录名一致），description 写明两个触发场景', () => {
    expect(SKILL_PATH.replace(/\\/g, '/')).toContain(
      'skills/audit-efficiency/SKILL.md',
    )
    expect(doc).toMatch(/^---\nname: audit-efficiency\n/)
    expect(doc).toMatch(/^description: /m)
    expect(doc).toContain('循环收口后复盘')
    expect(doc).toContain('空转')
  })

  it('适用与次序一节在位：先调工具取指标、再逐条归因、后写报告的固定次序（含恰给其一）', () => {
    expect(doc).toContain('## 一、适用与次序')
    expect(doc).toContain('先取指标')
    expect(doc).toContain('再归因')
    expect(doc).toContain('后写报告')
    expect(doc).toContain('恰给其一')
  })

  it('每条浪费项标注实测或推断并给出证据（归因方法一节：标注要求 + 证据定位）', () => {
    expect(doc).toContain('## 三、归因方法')
    expect(doc).toContain('实测')
    expect(doc).toContain('推断')
    expect(doc).toContain('证据定位')
  })

  it('四条判读阈值在位（工具失败率 > 30% / 重复 ≥ 3 次 / 睡眠等待 > 5% / 单段闲置 > 30 分钟）', () => {
    expect(doc).toContain('工具失败率')
    expect(doc).toContain('30%')
    expect(doc).toContain('≥ 3 次')
    expect(doc).toContain('5%')
    expect(doc).toContain('30 分钟')
  })

  it('闲置特例：核对紧邻前一会话的结算结果后标注实测或推断', () => {
    expect(doc).toContain('紧邻前一会话')
    expect(doc).toContain('结算结果')
  })

  it('睡眠等待口径：已含在工具耗时内，有效工具耗时须相减得出', () => {
    expect(doc).toContain('已含在工具耗时内')
    expect(doc).toContain('相减')
    expect(doc).not.toContain('工具耗时即有效耗时')
  })

  it('睡眠等待识别覆盖 PowerShell、POSIX shell、cmd 三类写法', () => {
    expect(doc).toContain('PowerShell')
    expect(doc).toContain('POSIX shell')
    expect(doc).toContain('cmd')
    // 写法细节交给工具口径，正文不复述命令字面
    expect(doc).not.toContain('Start-Sleep')
    expect(doc).not.toContain('sleep N')
  })

  it('报告六节结构在位（口径与来源 / 总览 / 逐会话 / 浪费清单 / 优化建议 / 未能核实的点）', () => {
    expect(doc).toContain('## 四、报告')
    expect(doc).toContain('口径与来源')
    expect(doc).toContain('总览')
    expect(doc).toContain('逐会话')
    expect(doc).toContain('浪费清单')
    expect(doc).toContain('优化建议')
    expect(doc).toContain('未能核实的点')
  })

  it('报告落点经 forge_dirs 解析，不硬编码路径', () => {
    expect(doc).toContain('forge_dirs')
    expect(doc).not.toMatch(/[A-Za-z]:[\\/]/)
    expect(doc).not.toContain('.forge')
  })

  it('能机械判定的优化建议落点为 lint', () => {
    expect(doc).toContain('能机械判定的')
    expect(doc).toContain('lint')
  })

  it('用词纪律一节在位（含禁词自检要求）', () => {
    expect(doc).toContain('## 五、用词纪律')
  })

  it('全文不出现内部代称「卡」（任务就是任务）', () => {
    expect(doc).not.toContain('卡')
  })

  it('禁词表非空且全部为专有名形态', () => {
    expect(FORBIDDEN_WORDS.length).toBeGreaterThan(0)
    for (const word of FORBIDDEN_WORDS) {
      expect(word.length).toBeGreaterThan(1)
    }
  })

  for (const word of FORBIDDEN_WORDS) {
    it(`全文不含项目专有名「${word}」`, () => {
      expect(doc).not.toContain(word)
    })
  }
})

describe('audit-efficiency SKILL.md 目标 6：委派与自行 / 主会话复核', () => {
  it('两条路径在位：审计可主会话直接做，也可委派通用子代理出初步结论、主会话复核后采信', () => {
    expect(doc).toContain('## 六、委派与自行')
    expect(doc).toContain('默认委派')
    expect(doc).toContain('初步结论')
    expect(doc).toContain('复核后采信')
    expect(doc).toContain('通用子代理')
    // 派发的执行会话结构性看不到审计工具，不得写成交付对象
    expect(doc).not.toContain('派发的执行会话可自行调用')
  })

  it('委派指令模板第 1 项：审计对象（容器 slug 或会话 id 列表）', () => {
    expect(doc).toContain('审计对象')
    expect(doc).toContain('会话 id')
    expect(doc).not.toContain('审计对象：主会话指定即可')
  })

  it('委派指令模板第 2 项：报告落点经目录解析，不得硬编码', () => {
    expect(doc).toContain('报告落点')
    expect(doc).toContain('目录解析')
    expect(doc).not.toMatch(/[A-Za-z]:[\\/]/)
  })

  it('委派指令模板第 3 项：返回内容（六节报告落盘 + 回父会话摘要）', () => {
    expect(doc).toContain('返回内容')
    expect(doc).toContain('摘要')
    expect(doc).not.toContain('返回内容：自行斟酌')
  })

  it('委派指令模板第 4 项：禁止事项（不改产品代码等）', () => {
    expect(doc).toContain('禁止事项')
    expect(doc).toContain('不改产品代码')
    expect(doc).not.toContain('禁止事项：无')
  })

  it('子代理返回的每条结论附可复核的证据定位', () => {
    expect(doc).toContain('每条结论')
    expect(doc).toContain('证据定位')
    expect(doc).not.toContain('结论无需附证据')
  })

  it('主会话复核动作一：抽检证据', () => {
    expect(doc).toContain('## 七、主会话复核')
    expect(doc).toContain('抽检')
    expect(doc).not.toContain('抽检可省略')
  })

  it('主会话复核动作二：核对实测与推断标注', () => {
    expect(doc).toContain('标注')
    expect(doc).toContain('实测')
    expect(doc).toContain('推断')
    expect(doc).not.toContain('标注可信任不核对')
  })

  it('主会话复核动作三：按指标重算阈值判断', () => {
    expect(doc).toContain('重算')
    expect(doc).toContain('阈值')
    expect(doc).not.toContain('重算可跳过')
  })

  it('复核不通过处置一：退回同一子代理重做', () => {
    expect(doc).toContain('退回')
    expect(doc).toContain('同一子代理')
    expect(doc).not.toContain('退回其他会话')
  })

  it('复核不通过处置二：主会话可自行重审', () => {
    expect(doc).toContain('自行重审')
    expect(doc).not.toContain('不得自行重审')
  })

  it('呈报门：只有复核通过的结论才向用户呈报', () => {
    expect(doc).toContain('复核通过')
    expect(doc).toContain('呈报')
    expect(doc).not.toContain('未复核也可呈报')
  })
})
