【任务循环·超时】<slug>

- 进度：已完成 <completed> · 待处理 <pending> · 已阻塞 <blocked>
- 处置：用 rescue-task-loop 技能处置已阻塞任务；确认前置可满足后调 dispatch_task(resume=true) 重开循环
- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录
<遗留行>

<任务级组>
