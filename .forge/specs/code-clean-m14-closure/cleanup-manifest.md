# M14 3.6 过程产物清理清单（cleanup-manifest）

- 生成：2026-12-16（任务 code-clean-m14-closure/3.6）
- 范围：仅 `code-clean` 路线图（M1–M13b 及本收口）的过程产物；路线图外目录（`walk-edge-profile` 等）不入清单。
- 状态：**已确认并执行**（用户 2026-12-16 选择「按清单执行（推荐）」，同日执行删除，删除后逐项 Test-Path 核空全空）。
- `.forge/tmp/test-host/`：`node scripts/test-host.mjs status` 实测 `running:false`，无需 down；按 AGENTS §1.8 豁免清理，**保留**。

## 一、建议删除（本路线图产物，确认后删并逐项核空）

### `.forge/tmp/` 目录

| 路径 | 大小（字节） | 来源里程碑 | 处置 |
|---|---:|---|---|
| `.forge/tmp/plugins-clean-inventory/` | 16,937,876 | M1（插件清理盘点） | 删 |
| `.forge/tmp/m10-22/` | 873 | M10 | 删 |
| `.forge/tmp/m11-project/` | 29,105 | M11 | 删 |
| `.forge/tmp/m12-task-loop/` | 45,782 | M12 | 删 |
| `.forge/tmp/m13-lib-api/` | 4,345,896 | M13 | 删 |
| `.forge/tmp/m13b/` | 2,790,533 | M13b | 删 |
| `.forge/tmp/m14/` | 1,624 | M14 本收口 | 删 |
| `.forge/tmp/verify-2.11/` | 508,568 | M2.x 验证 | 删 |
| `.forge/tmp/verify-2.13/` | 542,214 | M2.x 验证 | 删 |
| `.forge/tmp/verify-2.13b/` | 8,278 | M2b 验证 | 删 |
| `.forge/tmp/verify-2.23/` | 34,190 | M2 验证 | 删 |
| `.forge/tmp/verify-3.1/` | 28,877,794 | M3 验证 | 删 |
| `.forge/tmp/verify-3.2/` | 28,628,128 | M3 验证 | 删 |
| `.forge/tmp/verify-3.3/` | 5,120 | M3 验证 | 删 |
| `.forge/tmp/verify-5.9/` | 28,964,440 | M5 验证 | 删 |
| `.forge/tmp/verify-edr-1.2/` | 470,922 | 早段验证 | 删 |
| `.forge/tmp/verify-picm1/` | 29,488,264 | 早段验证 | 删 |
| `.forge/tmp/verify-ssfd/` | 28,869,152 | 早段验证 | 删 |

### `.forge/tmp/` 散文件（路线图命名）

| 路径 | 大小 | 来源里程碑 | 处置 |
|---|---:|---|---|
| `plugins-clean-inventory-src.csv` | 10,900 | M1 盘点 | 删 |
| `baseline-final.json` / `baseline-final.log` | 5,527,938 / 12,936 | 收口基线 | 删 |
| `baseline-hpr.json` / `baseline-hpr.log` | 4,412,404 / 12,780 | 基线对账 | 删 |
| `m2-baseline.json` | 4,447,477 | M2 | 删 |
| `code-clean-m2b-4-2-approval.json` | 1,362 | M2b | 删 |
| `approval-m13b-1-2-baseline-test.json` | 864 | M13b | 删 |
| `m13b-2.1-approval.json` / `-2.json` / `m13b-2.2-approval.json` | 1,600 / 807 / 2,071 | M13b | 删 |
| `m1b-42-baseline-prune.mjs` / `m1b-42-case-diff.mjs` | 474 / 1,062 | M1b | 删 |
| `m1b53-analysis.txt` / `-2.txt` / `-3.txt` | 4,616 / 11,605 / 7,519 | M1b | 删 |
| `m12-1-4-audit/baseline/comment-clean/comment-polish/fix3/fix4/fix5/manual`（.mjs ×7） | 共约 17,504 | M12 | 删 |
| `retro-code-clean-m13-lib-api.md` | 5,544 | M13 复盘（已被 closure-record.md 取代） | 删 |

### `.forge/probes/`

| 路径 | 来源里程碑 | 处置 |
|---|---|---|
| `.forge/probes/ac-projection/` | 收口期 AC 投影探针（spec 点名） | 删 |

删除小计：约 173 MB（以实测删除时为准）。

## 二、保留（不删，理由）

| 路径 | 理由 |
|---|---|
| `.forge/tmp/test-host/`（34,426,920） | AGENTS §1.8 明文豁免：实例状态、隔离 home 与出包保留；当前未运行 |
| `.forge/tmp/walk-edge-profile/`（503,960,691） | spec §1 不在范围（路线图外） |
| 其余 tmp 散件（`fix2-*`、`task16-*`、`2.5a-*`、`1.14/1.15-*`、`bundle-*`、`combo-*` 等日志与脚本） | 归属本路线图的证据不足，属其它路线图/其它工作的可能性大，待用户逐项裁决；本轮不删 |
| `.forge/tmp/retro-knowledge-*`、`retro-loop-*`、`retro-plugin-*`、`retro-spec-*` 等复盘件 | 其它路线图/提案的复盘文档，非本路线图 |
| `.forge/probes/m2c-baseline/` | 命名疑与本路线图 M2 相关但代号 `m2c` 未见于路线图里程碑清单，待确认 |
| `.forge/specs/code-clean-m14-closure/`（baseline-reconciliation.md、closure-record.md、version-impact.md、spec.md、design/） | 交付正本，非过程产物 |
| `.forge/docs/`、`.forge/roundtables/`、`.forge/adr/`、`.forge/spikes/`、`.forge/logs/` | 未识别出本路线图专属过程产物（grep 实查 `plugins-clean-inventory|verify-|baseline-|m1b|ac-projection` 命中均为其它提案的走查记录或本 spec 正本）；`docs/probes/verify-r9.mjs` 归属不明，不动 |

## 三、执行结果回写（确认后补）

| 路径 | Test-Path 删除后 | 结果 |
|---|---|---|
| `.forge/tmp/plugins-clean-inventory/` | False | 已删空 |
| `.forge/tmp/m10-22/` | False | 已删空 |
| `.forge/tmp/m11-project/` | False | 已删空 |
| `.forge/tmp/m12-task-loop/` | False | 已删空 |
| `.forge/tmp/m13-lib-api/` | False | 已删空 |
| `.forge/tmp/m13b/` | False | 已删空 |
| `.forge/tmp/m14/` | False | 已删空 |
| `.forge/tmp/verify-2.11/` | False | 已删空 |
| `.forge/tmp/verify-2.13/` | False | 已删空 |
| `.forge/tmp/verify-2.13b/` | False | 已删空 |
| `.forge/tmp/verify-2.23/` | False | 已删空 |
| `.forge/tmp/verify-3.1/` | False | 已删空 |
| `.forge/tmp/verify-3.2/` | False | 已删空 |
| `.forge/tmp/verify-3.3/` | False | 已删空 |
| `.forge/tmp/verify-5.9/` | False | 已删空 |
| `.forge/tmp/verify-edr-1.2/` | False | 已删空 |
| `.forge/tmp/verify-picm1/` | False | 已删空 |
| `.forge/tmp/verify-ssfd/` | False | 已删空 |
| `.forge/tmp/plugins-clean-inventory-src.csv` | False | 已删空 |
| `.forge/tmp/baseline-final.json` / `.log` | False / False | 已删空 |
| `.forge/tmp/baseline-hpr.json` / `.log` | False / False | 已删空 |
| `.forge/tmp/m2-baseline.json` | False | 已删空 |
| `.forge/tmp/code-clean-m2b-4-2-approval.json` | False | 已删空 |
| `.forge/tmp/approval-m13b-1-2-baseline-test.json` | False | 已删空 |
| `.forge/tmp/m13b-2.1-approval.json` / `-2.json` / `m13b-2.2-approval.json` | False / False / False | 已删空 |
| `.forge/tmp/m1b-42-baseline-prune.mjs` / `m1b-42-case-diff.mjs` | False / False | 已删空 |
| `.forge/tmp/m1b53-analysis.txt` | False | 已删空（`-2.txt`/`-3.txt` 盘点时已不存在） |
| `.forge/tmp/m12-1-4-*.mjs`（audit/baseline/comment-clean/comment-polish/fix3/fix4/fix5/manual ×8） | False ×8 | 已删空（实际 8 个文件，清单原文标 ×7） |
| `.forge/tmp/retro-code-clean-m13-lib-api.md` | False | 已删空 |
| `.forge/probes/ac-projection/` | False | 已删空 |

执行说明：

- 全部 42 个删除目标在删除前逐项经 `[IO.Path]::GetFullPath` 解析并核对落在 `Z:\project\dsh\dsh-forge\.forge\tmp\` 或 `.forge\probes\ac-projection\` 内（BAD_COUNT=0），边界外零改动。
- 删除后逐项 `Test-Path` 复核全部为 False，FAILURES=0。
- 未动 git 跟踪文件；第二部分保留项全部未动。
