# 叙时校园版 · 本地使用指南

一门课、一次作业，先确认哪些安排与你有关。收件箱会把名单、展示顺序、个人课节和群内约定放在一起。最后一步由你逐条决定哪些项目要进日历。

## 启动

在仓库根目录使用 Node.js 22.13+ 和 Python 3.10+。建议在虚拟环境中安装 Python 依赖。首次构建需要联网下载浏览器依赖。整个演示无需 API 密钥。

```powershell
python -m pip install -r tools/campus/requirements.txt
node scripts/build-portable.mjs --demo
python -B tools/campus/serve.py
```

打开 [本机校园版](http://127.0.0.1:4174/xushi-planner/)。服务只监听本机，按 Ctrl+C 停止。下次只需运行最后一条命令。改过前端源码后重新构建并刷新。公开静态网页只支持手填和浏览器处理，文件读取与学校官网采集需要上面的本机服务。

## 用虚构资料试一遍

1. 打开「课程收件箱 → 填入虚构示例」。清空「我的组号」，展示周次会跟着清空。留着 T02、首周周一、周三及课节时间。
2. 点「添加资料」，在学号框填写 `0002`，同时选择 [roster.csv](../examples/campus/roster.csv) 和 [notice.txt](../examples/campus/notice.txt)。表格的第 3 行指向第 7 组，通知第 1 行把第 7 至 8 组排在第 11 周。
3. 保留示例群消息和发送日期 2026-11-15，点击「预览日程」。以下均为虚构日期，按上海时间显示。

| 预计结果 | 依据 |
| --- | --- |
| 11 月 16 日 19:00–20:00 组会 | 消息中的「明晚」相对于原始发送日期 |
| 11 月 17 日 20:00 组内交稿 | 展示前一天晚上八点 |
| 11 月 18 日 14:00–16:00 展示所在课节 | 第 11 周周三 T02，组内准确上台时间仍需确认 |
| 11 月 20 日 09:00–11:00 考试 | 通知第 2 行的明确时间 |

4. 默认跳过所有候选项。逐条选择「新增到日历」才可确认保存。想只看效果，直接关闭即可。保存后再导入相同内容会提示重复。
5. 试试改期。保留学期、课程和任务名，把周次改成 12，移除旧周次来源或直接用示例预填后改周次。展示和交稿会各后移七天，组会保持原日期。按新安排更新可保留完成状态，手改过的标题也可以选择保留。

## 自己的课程

- 每次处理同一门课的一项任务。不同作业、两次不同的考试或多场不同组会请分开命名。课程、学期和任务名共同参与去重。
- 支持 CSV、XLSX、文本型 PDF、DOCX、PPTX、TXT、Markdown，每次最多 12 个文件，每份 12 MB。名单建议有 `Student ID / Name / Group`，顺序表用 `Group / Week`。保留学号前导零。先按学号匹配，同名、缺行、组号或周次冲突要人工核对。分批选择时先读名单。
- 调课可以填实际日期。整周停课且不计入教学周时，填该周的周一。只记会议、考试或交稿时切换为「考试、会议或截止事项」。
- 群消息由你粘贴或选截图，一行一件事。相对日期须填写原始发送日期。建议写完整年份和 24 小时时间。遇到指向其他组、疑问句或多个冲突时间时查看提示。扫描件、不规则表格、口语和 OCR 结果需要核对。
- 「在本机记住配置」保存课节、组号、周次等配置，不保存姓名、学号、补充要求或消息原文。日程详情只保存简短依据。材料序号按这次导入排列，之后不能靠日历还原原件。请自行保留原件。取消或撤回不会自动清除旧日程。

## 校网通知与附件

在第二步展开「从研究生院官网读取公开通知」，可以看[研究生院通知栏](https://gs.cuhk.edu.cn/taxonomy/term/160)最近两篇正文，或取最新一篇和附件。后一种方式合计最多 8 份、20 MB。点击「原文」核对适用范围。「下载」保存到浏览器下载目录，「用作本次材料」才会送入本机解析。学校通知可能与你无关，程序可能提取不到明确日期。

需要批量保存时，在 PowerShell 使用下面的命令。请在 Git 仓库外存放个人资料。

```powershell
$homeDir = Join-Path $HOME "XushiMaterials"
python -B tools/campus/collect.py --sources examples/campus/gs-public.json --root "$homeDir/downloads" --attachments
```

样例读取最近两篇。去掉 `--attachments` 仅取正文。[配置文件](../examples/campus/gs-public.json)中 `pages` 是起点，`articles`、`next`、`content` 分别选择新闻链接、下一页、正文及附件区域。读取单篇可省略前两个选择器。只支持学校域名下的 HTTPS 静态公开页面、同站链接和数字分页参数。不会登录、携带浏览器 Cookie 或跟随跳转。学校改版后请先核对网页和选择器。

输出在 `downloads/2026fall/GS/`。`sync-*.json` 记录标题、来源、文件名和 SHA-256。相同内容复用文件。检查 `issues`，读取不完整时不要把缺失的资料当作已撤回。

<a id="blackboard"></a>
## 同步一门 Blackboard 课程

首次使用需要 Edge 或 Chrome 和以下可选依赖。在仓库根目录运行。如果已将可选依赖安装在本机项目的 `.sites-runtime/pw-local`，可以跳过安装。

```powershell
python -m pip install -r tools/campus/requirements-bb.txt
python -B tools/campus/blackboard.py
```

1. 输入稳定的学期代号和课程代号，例如 `2026fall` 和 `DEMO101`。也可以直接传 `--term 2026fall --course DEMO101`。使用 Chrome 时追加 `--browser chrome`。
2. 在新开的临时浏览器里自行登录，在一门课里打开 **Announcements 或 Course Content 列表**，只保留一个课程页面。回终端按回车，核对编号再输入 `y`。同步期间不要切换课程。叙时不会读取其他浏览器配置，不要求你复制密码或 Cookie。
3. 程序读取该课菜单里支持的公告、课程资料目录和分页，下载正文与常见附件。失败时可按 `r` 重试。终端显示每项状态、上次完整同步时间和目录。登录失效、出现跳转或页面不受支持时，请回到课程页面核对。未核实的旧文件保留并跳过。
4. 打开本机校园版，在「课程收件箱 → 打开已同步的课程文件夹」选择最后一级课程文件夹，例如 `$HOME/XushiMaterials/bb/2026fall/DEMO101`。浏览器会请求读取整个所选目录的权限，请只选该课程目录。叙时用最新清单逐个核对 SHA-256，遇到文件缺失、损坏或未核实会跳过。
5. 填任务名称、班别和课节。在「添加资料」输入学号，勾选与本次任务有关的名单和安排，点「解析选中资料」。可补充群消息。确认后再保存。下次重复同步时沿用相同学期和课程代号。换了新的 BB 课程编号则用新目录。
6. 目录里的 `sync-*.json` 用于核对条目、来源、版本和同步状态。请勿修改以哈希命名的原件。在另一个位置记笔记。关掉同步程序后，可按课程整体复制该目录备份。要清除时先核对备份和课程目录，再删除对应的本地目录，另行清理可选工作副本和浏览器里已保存的日程。

**适用范围**　目前按 Learn Original 的课程列表和公告结构实现，已通过模拟页面的 Edge 测试。真实课程仍需验证。只读取同站允许的列表和附件，不读取私信、成绩或提交入口。每轮最多 25 个列表页，每门课最多 100 个逻辑文件，含未核实记录。每份不超过 12 MB，每轮保存不超过 80 MB。动态渲染的 Ultra 页面、外部存储、无明确文件类型、同一条目内重名附件等可能需要手动补录。ZIP 和 Notebook 仅归档。不要把一次成功同步当作整门课已经查全。

### 选用 Blackboard Assistant 归档

需要可编辑副本时，可在同步命令后加 `--skill ../Blackboard-Assistant/skills/blackboard-assistant`。程序会调用 [Blackboard Assistant](https://github.com/ChenBalfour/Blackboard-Assistant) 的 `sync_attachment.py save`，工作副本放在同步根目录下的 `_working`。同步目录本身保留历史内容。`--retain-originals` 另行启用 BB 助手的教师版本功能。

也可以自行在浏览器下载有权访问的课程资料，直接在叙时选择文件，或者按下方清单单独归档。
将下列示例保存为仓库外的 `manifest.json`，让 `roster.csv` 与其相邻。`download` 是相对来源路径，`item` 是同一材料历次修订共用的归档路径。学期、课程、标签使用字母、数字、下划线和短横线。

```json
{
  "term": "2026fall",
  "course": "DEMO101",
  "files": [
    {"download": "roster.csv", "item": "materials/groups.csv", "label": "groups"}
  ]
}
```

假设两个仓库位于同一父目录，`manifest.json` 在上面的 `$homeDir` 里。校网采集生成的 `sync-*.json` 也可以直接作为清单。

```powershell
python -B tools/campus/archive.py --skill ../Blackboard-Assistant/skills/blackboard-assistant --manifest "$homeDir/manifest.json" --root "$homeDir/library"
```

需要额外保留教师原件版本时加 `--retain-originals`。重复同步会检查内容，遇到个人修改会保留自己的版本。仅运行来源可信的技能脚本。

## 数据与验证

本机版将已确认日程留在当前浏览器。清理站点数据会丢失记录。课程文件和姓名、学号在本机服务内处理，不交给模型。校网按钮会访问学校网站，截图识别可能需要下载 OCR 资源。私有部署会同步已确认的日程字段和依据，请勿把学号、群聊或敏感内容填进标题、课程名或补充说明。

```powershell
node scripts/build-portable.mjs
node scripts/build-portable.mjs --demo
node --experimental-vm-modules --test tests/*.test.mjs
python -B -m unittest discover -s tools/campus
```

自动测试只使用虚构资料和模拟校网。没有相邻的 BB 仓库时可设 `XUSHI_BB_SKILL` 指向其技能目录，否则归档测试会跳过。下一阶段见[开发路线](campus-roadmap.md)和 [GitHub 任务总览](https://github.com/ChenBalfour/xushi-planner/issues/1)。

如已安装可选依赖，PowerShell 设置 `$env:XUSHI_BROWSER="msedge"` 后再次运行 Python 测试，即可包含 Edge 全流程测试。该测试只访问本机页面，学校网址均由虚构响应替代。
