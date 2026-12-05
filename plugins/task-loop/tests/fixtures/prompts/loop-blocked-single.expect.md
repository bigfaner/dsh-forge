【任务循环·挂起】dispatch-loop-hardening

- 进度：已完成 5 · 待处理 2 · 已阻塞 1
- 状态：等待裁决
- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复
- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；疑似同族的候选用 list_bugs 核对；再读材料目录。深挖根因用 investigate-bug 技能
- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)

任务级：dispatch-loop-hardening/2.3（专家 feature-builder）

- 原因：验收标准要求「全部测试通过」，但任务范围内 3 个既有用例与改动冲突，属规划缺口。
- 已做：提交 3f2a1c9
- 续跑说明：`C:\rt\dispatch-loop-hardening\2.3\resume.md`
- 修复轮次：第 2 次修复后仍阻塞
- 复发：同一处阻塞已复发 2 次
- 归类：同族复发（前驱 bug-a）
- 疑似同族候选：3 条
- 材料：`C:\rt\dispatch-loop-hardening\2.3\_incident\`