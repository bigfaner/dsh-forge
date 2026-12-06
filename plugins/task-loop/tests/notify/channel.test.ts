// notify · fail-soft 通道包装单测（task-loop-status-off-system-prompt 2.7——投递失败不再
// 静默）：吞掉发送异常的同一拍发 forge-narration warn 告警（AGENTS §7 失败不得静默），
// 循环行为不变——异常不外抛、后续调用不受影响；diag 缺席 = 零告警面兜底（既有行为）。
import { describe, expect, it, vi } from "vitest";
import { failSoftNarrationChannel } from "../../host/notify/channel.js";
import type { ForgeDiagBase } from "../../host/faces.js";
import type { NarrationChannel } from "../../host/notify/channel.js";

function recordingChannel(failModes: ("throw" | "reject")[] = []): NarrationChannel & { sends: number } {
  let calls = 0;
  return {
    get sends() {
      return calls;
    },
    send: vi.fn(async () => {
      const nth = calls++;
      const mode = failModes[nth];
      if (mode === "throw") throw new Error("session gone (sync)");
      if (mode === "reject") throw new Error("session gone (async)");
    }),
  };
}

function recordingDiag(): { records: ForgeDiagBase[]; face: (payload: ForgeDiagBase) => void } {
  const records: ForgeDiagBase[] = [];
  return { records, face: (payload) => records.push(payload) };
}

describe("notify · failSoftNarrationChannel 投递失败告警（2.7——失败不再静默）", () => {
  it("send 同步抛出：不外抛、warn 告警恰一次（event forge-narration、payload 带会话 id）", async () => {
    const { face, records } = recordingDiag();
    const safe = failSoftNarrationChannel(recordingChannel(["throw"]), face);
    await expect(safe.send("session-1", "文本", { form: "followup", wakeup: true })).resolves.toBeUndefined();
    expect(records).toHaveLength(1);
    expect(records[0]?.level).toBe("warn");
    expect(records[0]?.event).toBe("forge-narration");
    expect(records[0]?.sessionId).toBe("session-1");
    expect(records[0]?.message).toContain("投递失败");
  });

  it("send 拒绝（rejected promise）：同样吞掉并发 warn 告警一次", async () => {
    const { face, records } = recordingDiag();
    const safe = failSoftNarrationChannel(recordingChannel(["reject"]), face);
    await expect(safe.send("s", "文本")).resolves.toBeUndefined();
    expect(records).toHaveLength(1);
    expect(records[0]?.level).toBe("warn");
    expect(records[0]?.event).toBe("forge-narration");
  });

  it("通道后续调用不受影响：首调失败告警后，次调正常透传且不再告警", async () => {
    const { face, records } = recordingDiag();
    const inner = recordingChannel(["throw"]);
    const safe = failSoftNarrationChannel(inner, face);
    await safe.send("s", "第一发");
    await safe.send("s", "第二发");
    expect(inner.sends).toBe(2);
    expect(records).toHaveLength(1);
  });

  it("空 sessionId：零 inner 调用、零告警", async () => {
    const { face, records } = recordingDiag();
    const inner = recordingChannel();
    const safe = failSoftNarrationChannel(inner, face);
    await expect(safe.send("", "文本")).resolves.toBeUndefined();
    expect(inner.sends).toBe(0);
    expect(records).toHaveLength(0);
  });

  it("diag 缺席 = 零告警面兜底：异常照吞、不外抛（既有静默行为零回归）", async () => {
    const safe = failSoftNarrationChannel(recordingChannel(["throw"]));
    await expect(safe.send("s", "文本")).resolves.toBeUndefined();
  });
});
