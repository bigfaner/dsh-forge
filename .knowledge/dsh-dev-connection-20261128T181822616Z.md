---
title: 本机 dsh 命令是 dev 检出垫片——官方宿主 connection 插件激活失败
summary: >-
  本机 `dsh --profile web` 启动必挂（connection 插件 cannot get property "root" without
  inject）：PATH 上的 dsh 是指向 Z:\project\github\deepseek-harness 的 dev 垫片，运行期 cordis
  来自该检出 vendor/cordis，与官方 rc.5 插件不同源。属用户环境裁决，e2e 前先断言 dsh 解析路径不在 git 检出内。bug
  5f6506d8。
keywords:
  - dsh-cli
  - dev-shim
  - connection-plugin
  - ctx-root
  - environment
  - e2e-readiness
id: dsh-dev-connection
status: unconfirmed
version_ts: '2026-11-28T18:18:22.616Z'
updated: '2026-11-28T18:18:22.616Z'
type: pitfalls
candidate_of: boot-profile-renderer
slug_hint: dsh-cli-path-is-dev-checkout-shim
---
## 症状

`dsh --profile web` 启动即失败：`Failed plugins (1): connection (required) @deepseek-ai/dsh-client-connection — cannot get property "root" without inject`（`lib/index.js:1034`），12 个插件连带等待 `connection` 服务，端口不起。stack 里的 cordis 路径是 `file:///Z:/project/github/deepseek-harness/vendor/cordis/lib/index.js`。

## 根因

PATH 上的 `dsh` 不是官方包，而是 pnpm 全局 bin 下的垫片，内容为 `node "Z:\project\github\deepseek-harness\apps\cli\lib\bin.js"`——指向本地 dev 检出（2026-10-30 起）。运行期 cordis 来自该检出的 `vendor/cordis`，与 profile `web` 内官方 `@deepseek-ai/dsh-client-connection@0.2.2-rc.5` 不同源；版本号名义相同（CLI 0.2.2-rc.5、cordis 4.1.0），实现不同。dev 检出还含未跟踪的 `packages/client/connection/dist/` 等本地构建产物。

## 判别命令

```powershell
Get-Content C:\Users\panda\AppData\Local\pnpm\bin\dsh.ps1
where.exe dsh
```

解析路径落在任何 git 工作检出内即为该问题。官方 Desktop 自带宿主不受影响（本会话所在 GUI 正常）。

## 处置

属用户本机环境裁决，agent 不得擅改 PATH 垫片：恢复官方 CLI（重装 `@deepseek-ai/dsh` 官方包或用 Desktop 自带 CLI）后重跑真机 e2e；或修 dev 检出。依赖宿主启动的真机取证前，把「`dsh` 解析路径不在 git 检出内」加入就绪断言。

- 台账：bug 5f6506d8-d7e8-4460-9785-05f6c58d7805（open）
- 来源容器：plugins-remediation-m2c-isomorphic-convergence（任务 1.1 环境深查报告 verification-report.md）
