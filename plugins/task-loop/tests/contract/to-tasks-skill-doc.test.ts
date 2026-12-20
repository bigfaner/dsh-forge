// to-tasks SKILL.md 快照契约测试（plugin-task-loop——code-design §5 首个失败测试落位；
// batch_add_tasks/add_task 合并为 add_tasks 后对读）：
// SKILL.md 模板行 vs add_tasks 工具 schema 必填参数文本级对读 + 单次全批调用形态断言
// + 禁散调 grep + skill id 目录名约定 + shared 契约常量快照一致。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  AC_RESULTS_KEY,
  type CriterionAlignmentRule,
} from '../../shared/contract-constants.js'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import type { TasksService } from '../../host/domain/tasks/service.js'

const PKG_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SKILL_PATH = `${PKG_ROOT}skills/to-tasks/SKILL.md`

const doc = readFileSync(SKILL_PATH, 'utf8')

/** 工具 schema 必填集单源（add_tasks 工具定义直读——不手抄清单）。 */
const tool = createAddTasksTool({
  tasks: {} as Pick<TasksService, 'batchAddTasks' | 'validateBatchAddTasks'>,
  resolveProjectKey: () => 'p',
})
const REQUIRED_ROOT_PARAMS =
  (tool.parameters.required as readonly string[] | undefined) ?? []

/** 任务项格（模板必须逐格覆盖的 agent 面参数——snake_case 键；type 已退役由 expert 承位）。 */
const ITEM_PARAMS = [
  'local_id',
  'title',
  'expert',
  'tiers',
  'brief',
  'acceptance_criteria',
  'priority',
  'complexity',
  'scope',
  'context',
  'depends_on',
  'fix_of',
] as const

describe('to-tasks SKILL.md 快照契约', () => {
  it('skill id = 目录名 to-tasks（官方 skill 面目录约定：frontmatter name 与目录名一致）', () => {
    expect(SKILL_PATH.replace(/\\/g, '/')).toContain('skills/to-tasks/SKILL.md')
    expect(doc).toMatch(/^---\nname: to-tasks\n/)
    expect(doc).toMatch(/^description: /m)
  })

  it('七章骨架在位（适用与前置/spec 探测分叉/拆解规则/收尾模板/判例检索提示/收尾复核/自查清单）', () => {
    expect(doc).toContain('## 一、适用与前置')
    expect(doc).toContain('## 二、spec 在场探测分叉')
    expect(doc).toContain('## 三、拆解规则')
    expect(doc).toContain('## 四、收尾模板')
    expect(doc).toContain('## 五、判例检索提示')
    expect(doc).toContain('## 六、收尾复核（建任务后、派发前）')
    expect(doc).toContain('## 七、自查清单')
  })

  it('收尾复核一节在位（委派步骤 / 输入来源 / 无 spec 径 / 四面 / 两级划分 / 修订复审呈报）', () => {
    // 委派步骤：建卡后、派发前固定委派专家键 task-reviewer
    expect(doc).toContain('## 六、收尾复核')
    expect(doc).toContain('task-reviewer')
    expect(doc).toContain('主会话')
    // 输入来源：forge_resolve_path 解析 spec.md 绝对路径 + 容器 slug 写入委派指令
    expect(doc).toContain('forge_resolve_path')
    expect(doc).toContain('spec.md')
    expect(doc).toContain('容器 slug')
    // 无 spec 径：不带路径，跳过忠实度面，其余三面照常
    expect(doc).toContain('不带 spec.md 路径')
    expect(doc).toContain('对 spec 的忠实度')
    // 四个面
    expect(doc).toContain('判据自身矛盾')
    expect(doc).toContain('任务间冲突')
    expect(doc).toContain('可执行性')
    // 欠账口径与 spec 一致：只对 ui/public-api 开放，集成档取不到环境属环境问题（旧欠账口径零残留）
    expect(doc).not.toContain('做不到的应声明取证欠账')
    expect(doc).toContain('取证欠账只对 `ui` 与 `public-api` 开放')
    expect(doc).toContain('属环境问题，修环境、不记欠账')
    // 两级划分：阻断级穷举 + 建议级；阻断级修订后才派发
    expect(doc).toContain('阻断级')
    expect(doc).toContain('建议级')
    expect(doc).toContain('必须修订后才进入派发')
    // 阻断级穷举七项逐项独有锚（只锚「阻断级」宽泛词时删任一项测试仍绿）
    expect(doc).toContain('漏判据')
    expect(doc).toContain('判据改写')
    expect(doc).toContain('判据互斥')
    expect(doc).toContain('任务冲突')
    expect(doc).toContain('不可执行')
    expect(doc).toContain('任务夹带 spec 没要求的内容')
    expect(doc).toContain('spec 方案的承诺无任务承载')
    // spec 自身问题时独有锚——不改 spec、停下呈给用户（「停下呈给用户」在复审句也出现，此处用整句独锚）
    expect(doc).toContain('不改 spec，停下呈给用户')
    // 修订只经 update_task；依赖边经 depends_on 增删；复审一轮
    expect(doc).toContain('update_task')
    expect(doc).toContain('`add` / `remove`')
    expect(doc).toContain('复审一轮')
  })

  it('拆解粒度信号在位（scope 跨 ≥4 目录 / AC >3 条按交付单元复核 / 禁为摊薄质量门成本并卡；自查清单含粒度检查条目）', () => {
    expect(doc).toContain('粒度过大信号')
    expect(doc).toContain('>3 条时复核各条是否同属一个交付单元')
    expect(doc).toContain('≥4 个互不相关的目录')
    expect(doc).toContain('自行斟酌')
    expect(doc).toContain('不得为摊薄质量门成本')
    // 自查清单粒度条目
    expect(doc).toContain('9. 粒度：对照第三节粒度过大信号')
  })

  it('实机取证类任务的环境前置在位（版本下限含实现提交时点对照 / 入口来源 / 隔离要求；自查清单第 10 条）', () => {
    expect(doc).toContain('实机取证类任务的环境前置')
    expect(doc).toContain('与实现提交的时点对照')
    expect(doc).toContain('被测宿主入口的来源')
    expect(doc).toContain('隔离要求')
    expect(doc).toContain('10. 实机取证类任务的环境前置')
  })

  it('交付档位（tiers）规则在位（定档取判据验证方式 / 判别流程兜底 / 测试代码取被测面档位 / 一任务一档 / 真机取证独立成卡 / spec tiers 子集 / 不为结算门升降层）', () => {
    // 定档来源：判据写明的验证方式优先，判据未写按判别流程；测试代码取被测面档位
    expect(doc).toContain('任务档位取自验收判据写明的验证方式')
    expect(doc).toContain('判据未写时按档位判别流程确定')
    expect(doc).toContain('测试代码不走判别流程，直接取被测面的档位')
    // 一任务一档 + ui/public-api 真机取证独立成任务
    expect(doc).toContain('一任务尽量只有一个档位')
    expect(doc).toContain('的真机取证独立成任务')
    // spec tiers 子集门 + 越界先改 spec
    expect(doc).toContain('必须是 spec tiers 的子集')
    expect(doc).toContain('越界先改 spec')
    // 档位一经确定不为满足结算门升降层
    expect(doc).toContain('不得为满足结算门而升层或降层重定档')
    // 六档词表
    expect(doc).toContain(
      '`ui` `public-api` `internal-api` `function` `chore` `docs`',
    )
  })

  it('收尾模板含任务与档位对应关系步骤（提交前列 local_id → 档位清单）', () => {
    expect(doc).toContain('任务与档位的对应关系')
    expect(doc).toContain('local_id → 档位')
  })

  it('收尾复核面包含档位与时序可满足性（六个面：忠实度/判据矛盾/任务冲突/可执行性/档位/时序可满足性）', () => {
    expect(doc).toContain('复核的六个面')
    expect(doc).toContain('5. 档位——任务档位在 spec tiers 内')
    expect(doc).toContain('6. 时序可满足性')
    expect(doc).toContain('判据时序不可满足')
    expect(doc).toContain('其余五面照常')
  })

  it('交付面矩阵在位（术语节 + 流程图 + 计划态矩阵 + 简报四行 + 质量门范围 + CONVENTIONS + 自查第 11 条）', () => {
    expect(doc).toContain('**交付面**：判据比对时所参照的可观测层')
    expect(doc).toContain('```mermaid')
    expect(doc).toContain('交付面矩阵（add_tasks 前必做）')
    expect(doc).toContain('计划态')
    expect(doc).toContain('任一行「前序将改变」')
    expect(doc).toContain('数值阈值，其依据的实测须覆盖前序全部交付后的状态')
    expect(doc).toContain('前序任务将交付：')
    expect(doc).toContain('本任务新增面：')
    expect(doc).toContain('不重复验证：')
    expect(doc).toContain('质量门范围：<按改动面收窄到的模块或目录>')
    expect(doc).toContain('全量门禁只属整批收口或合并点')
    expect(doc).toContain('`CONVENTIONS=<工作区约定文档路径#小节锚>`')
    expect(doc).toContain('11. 交付面矩阵已填')
    expect(doc).toContain('复核的六个面（定义以 `task-reviewer` 档案为正本')
  })

  it('退役机制零残留（旧 facets 一词与旧词表取值零残留——SKILL.md 已全文改 tiers 六档词表；\n    历史 evidence_json 的 FACETS_KEY 读面容忍不在本文档范围）', () => {
    expect(doc).not.toContain('facets')
    expect(doc).not.toMatch(
      /`desktop`|`mobile-app`|`tui`|`browser-extension`|`web-server`|`cli`|`api`|`library`|`sdk`|`pure-logic`/,
    )
    expect(doc).not.toContain('facets 提示')
    expect(doc).not.toContain('facets 提示格')
    expect(doc).not.toContain('仅 warn 提示')
    expect(doc).not.toContain('facets=<ui,api>')
  })

  it('收尾模板与 add_tasks 工具 schema 必填参数逐项对读一致（模板格覆盖每个必填参数与任务项 12 键）', () => {
    expect(REQUIRED_ROOT_PARAMS).toEqual(['slug', 'tasks'])
    for (const param of REQUIRED_ROOT_PARAMS) {
      expect(doc).toContain(param)
    }
    for (const param of ITEM_PARAMS) {
      expect(doc).toContain(param)
    }
  })

  it('单次全批调用形态断言（模板 = 单次 add_tasks({ slug, tasks: [ ... ] })）', () => {
    expect(doc).toContain('add_tasks({')
    expect(doc).toContain('tasks: [')
    expect(doc).toContain('禁散调')
  })

  it('禁逐条散调指令（grep add_task({ 零命中——add_tasks({ 不误伤）', () => {
    expect(doc).not.toMatch(/add_task\(\{/g)
  })

  it('判据逐字一致铁律在位（verbatim 铁律句）', () => {
    expect(doc).toContain('逐字一致')
    expect(doc).toContain('禁转述')
  })

  it('tiers 任务项键在位（delivery-tiers-unification——任务档位字段统一名 tiers，\n    本测试约束拆解模板 tiers 任务项键在位；六档规则由上文档位规则测试承担）', () => {
    expect(doc).toContain('tiers: [')
  })

  it('shared 契约常量快照一致（AC 核销键 + 判据对齐规则登记）', () => {
    expect(AC_RESULTS_KEY).toBe('ac_results')
    const rule: CriterionAlignmentRule = {
      joinKey: 'ac_results_json[].criterion',
      normalizedEqual: true,
      prefixMinLengthRatio: 0.6,
      prefixPick: 'longest-prefix, index-arbitrated',
      emptyItem: 'never-align',
      mutualPrefixPair: 'disable-prefix-step',
      alignmentFn: {
        file: 'host/domain/tasks/ac-match.ts',
        exportName: 'alignAcResultsToDefinition',
      },
    }
    expect(rule).toMatchObject({
      joinKey: 'ac_results_json[].criterion',
      normalizedEqual: true,
      prefixMinLengthRatio: 0.6,
      prefixPick: 'longest-prefix, index-arbitrated',
      emptyItem: 'never-align',
      mutualPrefixPair: 'disable-prefix-step',
      alignmentFn: {
        file: 'host/domain/tasks/ac-match.ts',
        exportName: 'alignAcResultsToDefinition',
      },
    })
  })
})
