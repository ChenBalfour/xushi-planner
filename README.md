# 叙时

从课程资料、通知和群聊中找出与你有关的安排。用分组名单和教学周推算展示课节，再按群内约定计算交稿时间。保存前逐条看依据，检查重复和改期。切换「完整看板」可以查看实习和自主学习。

**[校园版使用指南](docs/campus-local.md)** · [交互设计与验收场景](docs/campus-assistant-design.md) · [重构路线](docs/campus-roadmap.md) · [虚构样例](examples/campus/)

本机校园版支持读取表格、PDF、Word、PPT、研究生院公开通知和指定的 Blackboard 课程。首次运行需要 Node.js 22.13+ 和 Python 3.10+。

~~~sh
python -m pip install -r tools/campus/requirements.txt
node scripts/build-portable.mjs --demo
python -B tools/campus/serve.py
~~~

打开 [校园版](http://127.0.0.1:4174/xushi-planner/)，点击「课程收件箱」，再点「虚构示例：展示与交稿」。也可以先填学号，再添加 `examples/campus/roster.csv`、`notice.txt`、`DEMO101-schedule.txt`，或打开已同步的课程文件夹。

要从 Blackboard 读取资料，按[单门课程同步指南](docs/campus-local.md#blackboard)安装可选依赖，然后运行 `python -B tools/campus/blackboard.py`。登录和选课由本人完成，学校原件保存在本机。

## 收件箱现在怎么工作

- **先放资料。** 课程、班别、组号、展示周和首周周一从名单、排期表、课程大纲、周历和通知里推导，不要求先填完一张表单。
- **一次只问一个关键问题。** 问题带原因和候选值；可以「稍后再说」或「仍在修改」，不阻塞其他已确定的事项。
- **草稿与日历分开。** 未定稿、缺依据或待确认的事项留在等待区；只有逐条选择并确认后才写入日历。
- **改期会联动，也会尊重锁定。** 正式改期时展示课节和组内相对截止一起预览，固定组会保持不变；在事项详情或收件箱里锁定过的时间不会被自动覆盖；手改、已完成和已过去的事项会单独标明。
- **补充要求可单独比较。** 只改要求、不改时间时显示为「要求或依据变化」，不会当成重复项悄悄丢掉。
- **本机优先。** 学号、姓名、原件和群消息原文不写入长期草稿；未决事项只保留脱敏摘要、来源标签和已答信息，原始聊天只留在本次浏览器会话。课程、任务名、课节、组号和首周会按学期与课程记在本机，减少下次提问。

## 已发布的试用版

[打开叙时试用版](https://chenbalfour.github.io/xushi-planner/)（当前仍是 v0.1.0）。试用版适合用手机或电脑看界面、试导入，数据保存在当前浏览器里。本分支的材料优先收件箱请按上面的本机方式体验；跨设备使用仍需要登录后的私有部署。

## 仅预览网页

需要 Node.js 22.13 或更新版本。首次构建会下载固定版本的浏览器依赖。

```sh
node scripts/build-portable.mjs
node scripts/preview-portable.mjs
```

打开 [本地预览](http://127.0.0.1:4173/)。公开构建没有本机文件解析接口，仍可使用虚构示例、文字和截图。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/ui/` | 叙时界面、周历、月历、材料优先收件箱和导入表单 |
| `src/domain/` | ICS 和 JSON 解析、事项模型、重复与撞期检查、校园推导与本地账本 |
| `src/import/` | 截图识别、文本提取、课程消息与同步资料读取 |
| `src/server/` | 私有部署的登录后存储和可选云端识别接口 |
| `deploy/sites/` | Sites 数据库迁移 |
| `scripts/` | 构建、启动本地预览和离线重放 |
| `tools/campus/` | 本机读取、校网采集、BB 同步和附件归档 |
| `tests/` | 构建产物、日程规则、校园推导、锁定与持久化检查 |
| `examples/campus/` | 脱敏虚构课程材料与期望输出 |

## 测试

```sh
node scripts/build-portable.mjs
node scripts/build-portable.mjs --demo
node --experimental-vm-modules --test tests/*.test.mjs
python -B -m unittest discover -s tools/campus
```

浏览器验收默认跳过。本机已安装 Playwright 时，可以设置 `XUSHI_BROWSER=msedge`（或 `chrome`）并把 `.sites-runtime/pw-local` 加入 `PYTHONPATH`，再运行 `python -B -m unittest tools.campus.test_bb_browser -v`。它覆盖材料优先示例、改期/锁定、虚构示例和真实文件读取。

## 构建与发布

- `main` 存放源码，`v0.1.0` 等标签记录验收过的版本，变更见 [CHANGELOG.md](CHANGELOG.md)。
- 运行 `node scripts/build-portable.mjs --demo` 生成公开试用版。将 `dist/demo` 的内容发布到 `gh-pages` 分支根目录。
- 私有部署使用默认构建生成的 `dist/server`。Sites 负责登录和 D1 绑定。需要云端截图与多轮对话时，通过托管端配置 `OPENAI_API_KEY`，可选配置 `OPENAI_MODEL`。
- 生成两种构建后运行 Node 与 Python 检查；本机校园版需要 `tools/campus/serve.py` 提供文件解析和通知读取。

## JSON 导入

JSON 包含 `version: 1` 和 `items`，导入界面可下载示例。归属字段支持 `school`、`internship`、`learning`。截止事项用 `dueAt` 或 `dueDate`，占用时间的安排用 `startAt` 和 `endAt`，学习计划可填写 `durationMinutes`。日期以中国标准时间显示。
