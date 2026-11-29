---
title: 测试 junction 指向真实依赖包 + 递归删除 = 每跑一次全量测试清空一次 node_modules
summary: >-
  测试在临时目录建 junction 指向工作区依赖树里的真实包，清理时递归删除穿过 junction
  把包内容清空——全量测试每跑一次依赖树就坏一次；pnpm install 报「Already up to date」不修复。规避：junction
  目标用独立临时目录。修复：同时移走 .pnpm-workspace-state / .modules.yaml / .pnpm/lock.yaml
  三份元数据后重装。
keywords:
  - junction
  - rmSync
  - node_modules
  - 依赖树
  - pnpm
  - Already up to date
  - 测试清理
  - boot-chain
id: junction-node-modules
status: unconfirmed
version_ts: '2026-11-29T05:23:45.757Z'
updated: '2026-11-29T05:23:45.757Z'
type: pitfalls
candidate_of: boot-profile-renderer
---
## 症状

- `node_modules/.pnpm/<官方包>/…` 下某个包的目录还在，里面的文件被清空（本例 `@deepseek-ai/dsh`）。
- 类型检查与测试报 `Cannot find module`；失败数随每次全量测试递增。
- `pnpm install`（含 `--force`）报「Already up to date」，不修复——pnpm 只核对清单与状态文件，不核对包目录内容。

## 根因

测试用例在临时目录里建 junction，**直接指向工作区依赖树里的真实包目录**，用完后对临时目录做递归删除。Windows 上递归删除会穿过 junction，把目标内容一并删掉。每跑一次全量测试，依赖树就被清空一次。

判例：`apps/host/src/boot/boot-chain.test.ts`「树内标记在场但解析逃逸出树」用例，2026-10 引入，`afterAll` 的 `rmSync(dir, { recursive, force, maxRetries })` 清掉了真实的 `@deepseek-ai/dsh`。

## 规避

- 测试里需要「指向树外的 junction」时，目标用**另一个临时目录**，不指向 `node_modules` 里的真包。
- 清理含 junction 的目录前先拆 junction 本身；能不建 junction 就不建。
- 写测试时反问一句：这个路径被删掉时，会不会删到工作区的东西。

## 修复依赖树的办法

同时移走三份元数据再安装，缺一个 pnpm 都会认为「已是最新」：

```
node_modules/.pnpm-workspace-state-v1.json
node_modules/.modules.yaml
node_modules/.pnpm/lock.yaml
```

然后 `pnpm install --frozen-lockfile`——从本地存储复用，零下载，约一分钟。

## 定位方法

按「质量门分阶段 + 每阶段后探测包内容是否还在」定位，比搜索代码里的删除语句可靠得多：lint 链跑完包还在、全量测试跑完包没了，肇事范围一步缩小到测试。

## 溯源

- 来源容器：task-loop-decomposition-review（收口质量门排查）
- 修复提交：`apps/host/src/boot/boot-chain.test.ts` 分裂守卫用例改指独立临时目录
