// 里程碑详情真实形态回归锚（bug 3fa59572 ④ / b3074655）：真实登记册副本 M2 的
// milestoneDetail DTO 形态（UUID 里程碑、判据文本直出、对齐全 uncovered、所挂 Spec
// 带 Goal AC）经真实页面流（Roadmap 展开 → 里程碑卡 → useMilestoneModal →
// MilestoneModal 投影）端到端呈装——左栏判据文本与「未覆盖」、右栏所挂 Spec，
// 不暴露 UUID，零空态。
import { expect, test } from '@playwright/test'

const UUID_SHAPE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

const CRITERIA = [
  '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
  '工作台跟随项目列表当前绑定的项目，项目概览展示 Roadmap 与里程碑的简介状态和 AC、Spec 列表、需关注与缺陷列表。',
  '可深入查看任一 Spec 的基本信息与关联文档、Goal、任务执行态与 Spec 级复盘，全程不触发页面级切换。',
]

const EVIDENCE_DIR = '.forge/tmp/m2-evidence/disc-27'

test('里程碑详情浮层（真实形态）：页面流打开、判据文本直出、全条未覆盖、所挂 Spec 在列、零 UUID 暴露', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  // 真实页面流：展开 forge-workbench Roadmap 行，点 M2 里程碑卡打开详情浮层
  await page.locator("[data-dswf-rm-item='forge-workbench']").waitFor()
  await page.locator("[data-dswf-rm-toggle='forge-workbench']").click()
  await page.locator("[data-dswf-rm-ms-h='fm-2']").click()
  const modal = page.locator('[data-dswf-msd]')
  await expect(modal).toBeVisible()

  // 左栏：里程碑 AC 条目判据文本直出（读面真实形态——无 address、按判据对齐）
  for (const criterion of CRITERIA) {
    await expect(modal).toContainText(criterion)
  }
  // 真实数据下三条 AC 均与所挂 Spec 的 Goal AC 对不上：逐条「未覆盖」、零连线
  await expect(modal.locator('[data-dswf-msd-uncovered]')).toHaveCount(3)
  await expect(modal.locator('[data-dswf-msd-empty]')).toHaveCount(0)
  await expect(modal.locator('[data-dswf-msd-no-goal-acs]')).toHaveCount(0)
  await expect(modal.locator('[data-dswf-msd-note]')).toHaveCount(0)

  // 右栏：所挂 Spec（D10 直接关联）带状态胶囊，有 Goal AC 不标「暂无 Goal AC」
  await expect(modal).toContainText('forge-workbench-panorama')
  await expect(modal).toContainText('Forge 工作台 M2：全景与下钻')

  const modalText = (await modal.textContent()) ?? ''
  expect(modalText, '浮层不得向用户暴露 UUID 形态内部 id').not.toMatch(
    UUID_SHAPE,
  )

  // 真机截图留证（真实形态数据经真实页面流的浮层呈装）
  await page.screenshot({
    path: `${EVIDENCE_DIR}/milestone-detail-realshape-${testInfo.project.name}.png`,
    fullPage: true,
  })
})
