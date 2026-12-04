# prompt/

定位：**业务** —— `forge:knowledge` 系统提示词两段函数化（stage③ C2 / 提案 §2.2 + §7 审核稿）。

- 静态瘦身段 `forge:knowledge`（order 560）：`renderKnowledgeStaticSection({ maxDepth })`——正文以 `prompts/knowledge.md` 为正本（构建期内联），`<最大层级>` 占位符取 lib/api `FRONTMATTER_DOMAIN_MAX_DEPTH`（由调用方注入），lib/api `wrapXmlBlock` 包裹（knowledge-base 标签）；写入面零工具说明（renderToolUsage 退役，工具加载由 dsh 机械承载）。
- 动态域索引段 `forge:knowledge-domains`（order 570）：`renderKnowledgeDomainsSection`——目录树形态：行形态 `路径 — 简介`（不带条目计数，相位内稳定）+ 子域缩进行（├─/└─），简介缺席降级 `<无简介>`；显示按域路径字典序，超配额时先按条目数选取保留者（并列按路径字典序）再排序；双限截断（单顶域 6 行 / 总量 28 行）+ 超出计数行；边界同经 `wrapXmlBlock`（knowledge-domains 标签）。篇数经 `knowledge_browse` 查看。
- 两段经 scoped 注册缝随会话绑定注入（`service/session-prompt.ts`——session-bind 时刻注册、闭包捕获 ws_path、未绑定不注册；静态段无条件注入（fix-11 裁决 B 侧）、动态段无注册库/无域空返 `''`）。
