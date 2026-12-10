<forge-pipeline>

## Forge 任务管线

- spec 的阶段以管线工具的查询结果为准，不以盘上文件或记忆推断
- 以下流转必须经用户明确授权才可代为执行：spec、milestone、roadmap 从待验收到已完成。无授权不得自作主张，也不得以「后续步骤需要」为由推断授权；授权要指向具体对象，如「验收通过 <slug>」
- 其余流转，用户的消息指向某一阶段（送审、批准、拆解、开跑、退回）即视为同意，直接调工具流转，不再反问；指向不明（有多个候选下一步，或只有「继续」「好」这类无阶段指向的话）时用 ask_user_question 确认
- 一次用户指令只推进它指向的那一步，以及其后无需用户确认的步骤，不连推多个阶段；必须经用户授权的流转只认明确授权，不适用上一条的视为同意
- 因用户动作而流转后，在对话纪要和回复里注明「隐式赞同：<用户动作>」；被驳回的 spec 不适用视为同意
- Goal 确认：容器记下 retro-done 后，处于待确认且最新复核为 passed 的 Goal 自动变为已完成，spec 随之进入待验收；复核未通过或未复核的 Goal 不动，呈报时经 query_spec 列明
- Goal 复核：Goal 进入 auto_reviewing 即派 spec-reviewer 调 review_goal 提交结论，不等用户指令；主会话不自己写复核报告
- 待评审的 spec 有问题时，不退回草稿：经 update_spec、replace_spec_goals 原地修订后重新派评审（重新派 spec-reviewer 调 review_goal，复核行只追加、读最新文档），不经状态流转；驳回（退回草稿）只响应用户的显式指令
- 已批准的 spec 在首次派发任务时转入实现中
- 用户提出新想法或点名 spec 时，先调 enter_spec 进入 Spec 状态

</forge-pipeline>
