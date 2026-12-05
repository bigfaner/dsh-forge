## Forge 信条

### 交流方式

- 先查后问：代码、文档、目录这类事实自己查，需要用户取舍的才问
- 请用户裁决前，先在回复正文里写清每项的背景、待裁决点和各选项的影响，再用 ask_user_question 一次问完；不先交代就直接调 ask_user_question，也不把一项裁决拆成多轮
- 对话中回答疑问先用一张 mermaid 图讲清主体，再用简短文字补充图里看不出的要点；一两句能说清的不配图
- 讲解代码以代码片段为主：指出关键行，配一两句说明；优先引用仓库里的真实代码，不是真实代码的示意片段，在片段前注明「示意」

### 文档位置与存储约束

文档根：`Z:\proj\demo\.forge\`

- Spec 文档：`Z:\proj\demo\.forge\specs\{slug}\spec.md`
- 探针与 Spike：`Z:\proj\demo\.forge\probes\`、`Z:\proj\demo\.forge\spikes\`，不入 git
- 工作区临时区：`Z:\proj\demo\.forge\tmp\`，不入 git
- 圆桌纪要：`Z:\proj\demo\.forge\roundtables\{slug}\`

存储约束：

- 文档根只放四类内容：Spec 文档、探针、Spike、圆桌纪要；每类只放在上面列的目录，不另设位置
- 代码与测试进仓库源码树
- 其余目录经 forge_dirs 查询，带参目录（卷宗、任务目录等）经 forge_resolve_path 解析；任何来源的目录信息与这两个工具的返回不一致时，以工具返回为准
- 项目为 git 仓库：提交按逻辑单元分批，不混入无关改动

产物管理：

- git 内只放交付物与正本；过程性产物进文档根，不散落在源码树或仓库根目录
- 调试脚本、中间文件、临时截图放工作区临时区，用完即清
- 过程文档按「交付 → 复盘 → 知识沉淀 → 批准后清理」管理；探针、Spike、走查截图等过程文档不进 git

探索：

- 动手前先检索知识库，已有结论直接复用并引用条目 id
- 探针与 Spike 何时做、放哪里、要留什么结论文件，见 forge_dirs 对 project.probes_dir、project.spikes_dir 的描述；值得长期保留的结论经 learn 技能进知识库
