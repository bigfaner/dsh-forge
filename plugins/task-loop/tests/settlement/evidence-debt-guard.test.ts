// bug 82e26739（e2e 欠账卡伪清账）定向单测——两种伪清形态的结算门：
// ① evidence_debt 申报 specs 指向非 e2e 执行树（vitest 单测/源码文件）→ submit_task 直接拒写
//    （入参校验，错误信息写明原因与改法）；
// ② 欠账卡（context E2E_DEBT_SOURCE 在场）无验收判据（ac_json 空）→ 不得结算 success。
// e2e spec 判定口径：仓内既定划分——Playwright 旅程 *.spec.ts（e2e/specs 执行树，suite
// 相对路径形如 specs/a.spec.ts 亦合法）；vitest 单测为 *.test.ts（vitest.config.ts include 面）。
import { describe, expect, it } from "vitest";
import { submitTask } from "../../host/domain/tasks/submit.js";
import { createTasksHarness, seedTask } from "../domain-tasks/harness.js";

const DEBT_SOURCE_CONTEXT = JSON.stringify({ E2E_DEBT_SOURCE: "feat-x/2.5", E2E_DEBT_SPECS: "e2e/specs/a.spec.ts" });

function inProgressDebtCard(h: ReturnType<typeof createTasksHarness>, acJson: string | null): { slug: string; localId: string } {
  seedTask(h, "feat-x", "2.6", { status: "in_progress", type: "test-run", contextJson: DEBT_SOURCE_CONTEXT, acJson });
  return { slug: "feat-x", localId: "2.6" };
}

function inProgressPlainCard(h: ReturnType<typeof createTasksHarness>): { slug: string; localId: string } {
  seedTask(h, "feat-x", "2.7", { status: "in_progress", type: "coding-feature" });
  return { slug: "feat-x", localId: "2.7" };
}

describe("bug 82e26739 · evidence_debt 伪清账结算门", () => {
  it("evidence_debt.specs 指向 vitest 单测文件 → 拒写（ERR_EVIDENCE_DEBT_SPEC_NOT_E2E，含原因与改法）", async () => {
    const h = createTasksHarness();
    try {
      const ref = inProgressPlainCard(h);
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: "success",
          summary: "跑绿了单测",
          evidenceDebt: { suite: "e2e", specs: ["plugins/task-loop/tests/dispatch/settle-e2e-debt.test.ts"] },
        }),
      ).rejects.toThrow(/evidence_debt\.specs/);
    } finally {
      h.dispose();
    }
  });

  it("evidence_debt.specs 指向源码文件 → 拒写", async () => {
    const h = createTasksHarness();
    try {
      const ref = inProgressPlainCard(h);
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: "success",
          summary: "改了源码",
          evidenceDebt: { suite: "e2e", specs: ["plugins/task-loop/host/dispatch-core/settle.ts"] },
        }),
      ).rejects.toThrow(/e2e/);
    } finally {
      h.dispose();
    }
  });

  it("evidence_debt.specs 指向 e2e/ 下 Playwright spec → 放行", async () => {
    const h = createTasksHarness();
    try {
      const ref = inProgressPlainCard(h);
      const result = await submitTask(h.verbDeps, { gate: { test: true },
        projectKey: h.projectKey,
        taskRef: ref,
        result: "success",
        summary: "实现完成，真机 e2e 欠账",
        evidenceDebt: { suite: "e2e", specs: ["e2e/specs/a.spec.ts"] },
      });
      expect(result.status).toBe("completed");
    } finally {
      h.dispose();
    }
  });

  it("欠账卡（E2E_DEBT_SOURCE 在场）ac_json 空 → success 拒写（ERR_EVIDENCE_DEBT_CARD_AC_REQUIRED）", async () => {
    const h = createTasksHarness();
    try {
      const ref = inProgressDebtCard(h, null);
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: "success",
          summary: "过自动债务任务",
        }),
      ).rejects.toThrow(/acceptance criteria/);
    } finally {
      h.dispose();
    }
  });

  it("欠账卡带验收判据 + ac_results 全 met → success 放行", async () => {
    const h = createTasksHarness();
    try {
      const ac = JSON.stringify(["在官方宿主内实际执行被测路径并留取证产物"]);
      const ref = inProgressDebtCard(h, ac);
      const result = await submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: ref,
        result: "success",
        summary: "真机 e2e 已执行并留取证",
        gate: { test: true },
        acceptanceCriteria: [{ criterion: "在官方宿主内实际执行被测路径并留取证产物", met: true }],
      });
      expect(result.status).toBe("completed");
    } finally {
      h.dispose();
    }
  });

  it("普通卡（非欠账卡）无验收判据 → 结算行为不变（不设新门）", async () => {
    const h = createTasksHarness();
    try {
      const ref = inProgressPlainCard(h);
      const result = await submitTask(h.verbDeps, { gate: { test: true },
        projectKey: h.projectKey,
        taskRef: ref,
        result: "success",
        summary: "普通卡零 AC 直通",
      });
      expect(result.status).toBe("completed");
    } finally {
      h.dispose();
    }
  });
});
