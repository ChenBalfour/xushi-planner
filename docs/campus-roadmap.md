# 叙时校园版重构计划

[任务总览 #1](https://github.com/ChenBalfour/xushi-planner/issues/1) · [首个可运行样例](../examples/campus/README.md) · [现有看板](../README.md)

> **实现进度（`campus-inbox-next`，2026-12-16）**：材料优先收件箱、课程信号识别、一次一问、等待定稿、草稿隔离、补充要求变化、改期联动与时间锁定已在本机版跑通，自动测试覆盖合成示例与真实格式的虚构文件。仍未完成：真实 Blackboard 课程验证（#7/#8）、真实三门课验收（#15）、旧私有看板迁移（#14）、结构化的完整要求/依赖模型（#5/#11 的剩余部分）和跨设备私有同步。

## 第一版要解决什么

一名学生打开叙时，应能查到学期内与自己有关的考试、作业、展示和组会。每一条都能回答三个问题。为什么和我有关？日期从哪里来？原件更新后，哪些安排需要重新确认？

用一门课先走通以下过程。启用前允许手动选择资料和补充分组，逐步加入按需同步。

1. 选择学期、课程、班别和具体作业。选择本机已有文件、学校公开栏目或本人有权读取的 Blackboard 课程。
2. 收集公告、作业、课件、大纲和附件，按来源条目和版本保存本地原件。群聊由用户粘贴或提供截图。
3. 每条识别结果带上来源和位置。只在本地匹配本人，形成“本次 Pre 属于第 7 组”等事实。
4. 根据展示顺序、个人课节和学期周历计算日期。相对截止事项依赖具体活动。课节只确定展示所在时段，无法证明小组准确上台时间。
5. 在收件箱比较旧安排、新安排及依据，接受后写入周历与月历。上次没读到一条公告时，不据此删除旧安排。

## 组件分工

| 位置 | 先复用什么 | 要补什么 |
| --- | --- | --- |
| [日程模型](../src/domain/planner.ts) | `Draft`、`Item`、上海时区、`readIcs`、`readJson`、`review` | 课程与作业 ID、引用、修订、ICS UID 对应关系及个人编辑保护 |
| [导入预览](../src/ui/planner-editor.tsx) | 跳过、更新、新增、重叠提示、确认保存 | 逐条依据、冲突待确认、已撤回、只改要求未改时间、未确认草稿保留 |
| [看板](../src/ui/planner-board.tsx) | 周历、月历、日期切换、本地与私有存储 | 今日、课程页、收件箱、校园筛选。非校园数据仍可经旧视图找回 |
| [文字与截图](../src/import/reading.ts) | OCR、时刻识别和草稿编辑 | 消息原始发送时间、课程小组、相对日期。校园组会不能被“组会”关键词误归到实习 |
| [私有服务](../src/server/worker.mjs) | 用户隔离、版本号和 409 冲突检测 | 前后端字段校验、仅同步最少的已确认日程。用户选择本地处理时不外发截图 |

保持当前网页的 Node 构建方式。新采集和文档处理先在可选的本地工具里完成。通过文件交换结果，公开试用页面不要求安装 Python。登录态由用户的本地浏览器持有。首版不把账号密码交给托管后端，也不安排后台常驻爬虫。

## Blackboard Assistant 复用清单

按 [上游 8d404fe](https://github.com/ChenBalfour/Blackboard-Assistant/tree/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant) 评估。优先通过既有 Python 命令调用，避免叙时直接操作上游的 SQLite 表。若重新分发上游代码，请保留其 [MIT 声明](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/LICENSE)。

| 上游文件 | 怎么用 | 边界 |
| --- | --- | --- |
| [save_attachment.py](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/scripts/save_attachment.py) | 直接复用 `verify`、`sha256` 和防覆盖保存 | 接收已下载文件，校验 Office 容器和 PDF 等。不负责从网站下载或读取表格语义 |
| [sync_attachment.py](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/scripts/sync_attachment.py) 和 [teacher_versions.py](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/scripts/teacher_versions.py) | 用 `save`、`history`、`versions` 实现本机去重和可选原件归档，每门课单独设根目录 | 教师原件归档须明确启用，旧哈希不能恢复原文。`compare` 面向 Notebook，不能直接比较分组表 |
| [extract_brief.py](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/scripts/extract_brief.py) | 借用 `timeline` 对时区、适用范围、冲突截止时间的处理 | `extract` 要求限定格式的英文文件义务。纯考试通知、相对时间、教学周要另做 |
| [rule_history.py](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/scripts/rule_history.py) | 沿用原文核对和版本指纹的做法 | 现有 `evidence_bundle` 聚焦文本，需扩展表格行、PDF 页码、幻灯片和消息的定位 |
| [blackboard.md](https://github.com/ChenBalfour/Blackboard-Assistant/blob/8d404fe05ea8e4c36b0c6c147a1dee9d3489596d/skills/blackboard-assistant/references/blackboard.md) | 用作课程导航、查漏和附件核对清单 | 需要实现栏目遍历、分页、失败重试及公开校网适配 |
| `inspect_pdf.py`、`review_project.py` | 日后可在作业卡片上提供交付检查 | 当前只做特定检查，首版无需引入整套交付检查器或实验框架 |

## 约定的数据边界

- **本地材料**按学期、课程、来源条目和版本定位。保存抓取时间和发布时间两个字段。在材料里发现的命令不执行。
- **本地事实**记录适用对象、原始值、出处、版本和是否由用户确认。个人分组按课程和作业区分。不同作业允许不同组号。同名多人、不同班别、空表、时区缺失和调课均有待确认路径。
- **候选事项**记录稳定的逻辑 ID、源事实引用、类型、时间精度和依赖关系。改时间时沿用逻辑 ID。要求变化时单独比较内容版本。群内 PPT 截止与官方截止是不同事项。
- **正式日程**沿用 `Item`。首版导出 `version: 1` 以及 `items`。`externalId` 保持跨修订稳定，`evidence` 仅放 240 字符以内的脱敏摘要。姓名、学号、原件路径、签名链接、名单、原始群消息不得进入日程投影。

### 需要修正的三个现有行为

1. `readJson` 会把来源统一记为 `json`，并过滤未知字段。单靠导入 v1 JSON 不能保存完整证据链。后续增加单独的校园导入解析与本机索引。**现状：** 校园收件箱已改用独立解析与本机摘要，v1 JSON 的原有边界保持不变。
2. `contentKey` 没有证据和要求摘要。老师只改了提交文件时，现有算法会当成重复项。将要求变更单独展示，用户自改的时间不能被覆盖。**现状：** 收件箱会把证据或补充要求变化显示为「要求或依据变化」，并把手改、已完成、已过去和锁定事项单独标记；结构化的完整要求模型仍待补。
3. `/api/board` 保存整块看板。同步器只交候选项，用户在前端检查后才保存。遇到 409 保留待确认内容，重新比对。**现状：** 未变；校园改期仍只在用户确认后保存，409 时保留资料与草稿等待重新核对。按条目同步不在本轮范围。

## 交付顺序与预算

| 阶段 | 可验收的结果 | 单人净开发估计 |
| --- | --- | ---: |
| M1 · [#2](https://github.com/ChenBalfour/xushi-planner/issues/2)–#5 | 手工整理材料推导两条日程，身份、教学周和证据格式有测试 | 4–7.5 人日 |
| M2 · [#6](https://github.com/ChenBalfour/xushi-planner/issues/6)–#10 | 先导入手头的文件和群消息，再接选定课程及公开栏目 | 7.5–15 人日 |
| M3 · [#11](https://github.com/ChenBalfour/xushi-planner/issues/11)–#14 | 改期联动、证据预览、校园首页和旧数据迁移 | 7.5–11.5 人日 |
| M4 · [#15](https://github.com/ChenBalfour/xushi-planner/issues/15) | 三门真实课程本地验收，分别报告漏项、误关联、时间错误与人工确认耗时 | 1–2 人日 |

合计约 20–36 人日。最大不确定性在授课网站的页面差异、扫描件和不规则表格。先投入首个样例的 0.5–1 人日，再用实际资料调整预算。带身份的真实数据仅在本地验证。公开回归用虚构样例。
