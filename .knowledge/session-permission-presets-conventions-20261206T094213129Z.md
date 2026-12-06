---
title: 会话权限档位机制与装配
summary: |-
  >-
    官方权限档机制：档位 = sandbox+approval 双旋钮捆绑；pinInitialPermission 挂 session/created 只钉一次；defaultPreset volatile 三级解析链；每操作边界 sandboxPolicy.resolve；预铸挂靠掉档经 onSessionAdopted 锚 + permissionPresets.set 补钉（实现 = plugins/project/host/worktrees/）；装配行居 plugins/forge/cordis.patch.yml（defaultPreset: danger-full-access）；禁改红线 = 权限事件不得直写。
keywords:
  - permission
  - preset
  - sandbox
  - approval
  - pin
id: session-permission-presets-conventions
status: unconfirmed
version_ts: '2026-12-06T09:42:13.129Z'
updated: '2026-12-06T09:42:13.129Z'
type: conventions
supersedes: '2026-11-05T14:46:59.672Z'
---
# 会话权限档位（permission presets）——机制与 dsh-forge 装配

> 适用范围：会话权限档（完全权限 / 工作区内修改 / 只读 + 审批策略）在 dsh 与 dsh-forge 中的产生、钉档与消费。正本 = docs/conventions/session-permission-presets.md。

## 机制总览（官方）

- 组合层：`permission` 行（dsh-permission-presets，presets 表 + defaultPreset）+ `sandbox-policy` 行（mode = DSH_PERMISSION_MODE ?? workspace-write）。
- 运行层：`session/created` → `pinInitialPermission`——genuinely fresh（三旋钮全空 ∧ 无 end-seed）钉 defaultPreset（设置 UI 值 > yaml > 推断）；已种子化（日志含 session/end-seed）保留空档按组合缺省补齐。
- 消费层：每操作边界 `sandboxPolicy.resolve`：显式批准 > 会话 sandbox/mode 事件 > 部署缺省。
- **档位 = 双旋钮捆绑**：`presets` 表把 `sandbox`（read-only / workspace-write / danger-full-access）与 `approval`（ask / never）绑成一个 preset；`custom` 为派生态。
- **钉档只发生一次**：此后用户经 UI/命令切换（`permissionPresets.set`——同一官方写路径，落 `permission/preset` 等三条事件）。

## dsh-forge 装配

[plugins/forge/cordis.patch.yml](../../plugins/forge/cordis.patch.yml) `permission` 行（按 id 覆盖出厂同 id 行）：三档表与出厂一致 + `defaultPreset: danger-full-access`（开发期免确认打断）。

## 两条创建路径的分支差（装配面必须知道的坑）

| | 官方新建流 | 预铸挂靠（worktree 编排） |
|---|---|---|
| controller.create 分支 | `agents.create`（空日志） | `agents.resume`（磁盘已有日志） |
| 官方恢复链 | — | 补 `session/end-seed` 种子边界 |
| pin 分支 | genuinely fresh → **defaultPreset** | 已种子化 → **组合缺省**（绕过 defaultPreset） |

预铸挂靠因此掉档。装配方补齐：worktree 编排服务的 `onSessionAdopted` 锚（adopt 成功后恰一次，fail-soft）经官方 `permissionPresets.set(session, defaultPreset)`（UI 选择器同径公共 API）补钉（实现 = `plugins/project/host/worktrees/`）。语义边界：补钉只在采纳时点一次；`defaultPreset === 'custom'` 或服务缺席 = no-op；非预铸会话零影响。

## 禁改红线

- 权限事件（`permission/preset` / `sandbox/mode` / `approval/policy`）为持久 surface 事件——**不得**经 SessionHandle.append 直写（合法直写缝仅限 ignorable 事件，见 official-mechanics-interception.md）；
- 一切切换经 `permissionPresets.set` / UI / 官方命令——事件由官方 `session.append` 正门落盘（单写者铁律）。

> 注：旧文「dev 形态 = apps/host/profile.dev 手维文件、打包形态用户层无此行」的双形态表述已随 apps/ 退役——permission 行现居 `plugins/forge/cordis.patch.yml`，补钉实现居 `plugins/project/host/worktrees/`。
