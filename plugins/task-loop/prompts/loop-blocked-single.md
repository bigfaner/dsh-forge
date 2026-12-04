【任务循环·挂起】<slug>

- 进度：已完成 <completed> · 待处理 <pending> · 已阻塞 <blocked>
- 状态：等待裁决
- 处置：用 rescue-task-loop 技能；同一处阻塞复发 2 次以上，不再盲目重试修复
- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；疑似同族的候选用 list_bugs 核对；再读材料目录。深挖根因用 investigate-bug 技能
- 续跑：dispatch_task(slug="<slug>", resume=true)
