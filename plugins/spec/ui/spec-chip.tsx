// SpecChip —— conversation.input.left 列表槽状态钮（forge-spec-command-ui）。
// 与官方「计划」钮（@deepseek-ai/dsh-client-ui-plan PlanChip）同型：读会话
// forgeSpec 投影的 wire 客户端视图（useProjection 为渲染器标准 kit prop），仅
// 协作状态激活时渲染；结构 = 标签 `Spec`（纯展示，点击不触发任何动作）+ 删除
// 图标按钮（复用官方基础件 IconCloseOutlineRegular，aria-label「退出 Spec 协作」）。
// 删除钮交互照官方引用预览移除钮先例：指针按下与按键事件阻止冒泡（不外溢
// composer 行），点击才触发。悬停提示与点击失败反馈由下一任务承接（落点：
// 整钮外包裹官方 Tooltip，label 取 specChipTooltipText；失败反馈挂在 onExit
// 返回的 promise 上）。
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { IconCloseOutlineRegular } from "@deepseek-ai/dsh-client-ui-primitives";
import "./spec-chip.css";

/** forgeSpec 投影 wire 客户端视图（host/collab/projection.ts 形状 { active, slug }）。 */
export interface ForgeSpecView {
  readonly active: boolean;
  readonly slug: string | null;
}

export interface SpecChipProps {
  /** 渲染器标准 kit prop——读会话 forgeSpec 投影客户端视图（缺席 = 协作未激活）。 */
  readonly useProjection?: (key: string) => ForgeSpecView | undefined;
  /** 删除图标点击——注册面注入：经 ctx.remote.commands.execute 执行 /forge-spec exit。 */
  readonly onExit?: () => Promise<unknown>;
}

export function SpecChip({ useProjection, onExit }: SpecChipProps) {
  const view = useProjection?.(FORGE_SPEC_PROJECTION_KEY);
  if (view === undefined || !view.active) return null;
  const stop = (event: PointerEvent | MouseEvent | KeyboardEvent) => {
    event.stopPropagation();
  };
  return (
    <span className="dswf-spchip" data-dswf-spchip>
      {/* 悬停提示落点（下一任务）：官方 Tooltip 包裹整个钮。 */}
      <span className="dswf-spchip-label">Spec</span>
      <button
        type="button"
        className="dswf-spchip-exit"
        data-dswf-spchip-exit
        aria-label="退出 Spec 协作"
        onPointerDown={stop}
        onKeyDown={stop}
        onClick={() => {
          void onExit?.();
        }}
      >
        <IconCloseOutlineRegular size={14} />
      </button>
    </span>
  );
}

/** forgeSpec 投影键（host/collab/projection.ts FORGE_SPEC_PROJECTION_KEY 同源字面量——客户端半不依赖 host 模块）。 */
const FORGE_SPEC_PROJECTION_KEY = "forgeSpec";
