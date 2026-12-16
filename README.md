# 叙时

从课程资料、通知和群聊中找出与你有关的安排。用分组名单和教学周推算展示课节，再按群内约定计算交稿时间。保存前逐条看依据，检查重复和改期。切换「完整看板」可以查看实习和自主学习。

**[校园版使用指南](docs/campus-local.md)** · [下一版交互设计（草案）](docs/campus-assistant-design.md) · [重构路线](docs/campus-roadmap.md) · [虚构样例](examples/campus/)

本机校园版支持读取表格、PDF、Word、PPT 和研究生院公开通知。首次运行需要 Node.js 22.13+ 和 Python 3.10+。

~~~sh
python -m pip install -r tools/campus/requirements.txt
node scripts/build-portable.mjs --demo
python -B tools/campus/serve.py
~~~

打开 [校园版](http://127.0.0.1:4174/xushi-planner/)，点击「课程收件箱 → 填入虚构示例」。

要从 Blackboard 读取资料，按[单门课程同步指南](docs/campus-local.md#blackboard)安装可选依赖，然后运行 `python -B tools/campus/blackboard.py`。登录和选课由本人完成，学校原件保存在本机。

## 已发布的试用版

[打开叙时试用版](https://chenbalfour.github.io/xushi-planner/)

试用版适合用手机或电脑看界面、试导入。试用数据保存在当前浏览器里。跨设备使用需要登录私有部署，日程由后端保存。

## 仅预览网页

需要 Node.js 22.13 或更新版本。首次构建会下载固定版本的浏览器依赖。

```sh
node scripts/build-portable.mjs
node scripts/preview-portable.mjs
```

打开 [本地预览](http://127.0.0.1:4173/)。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/ui/` | 叙时界面、周历、月历与导入表单 |
| `src/domain/` | ICS 和 JSON 解析、事项模型、重复与撞期检查 |
| `src/import/` | 截图识别和文本提取 |
| `src/server/` | 私有部署的登录后存储和可选云端识别接口 |
| `deploy/sites/` | Sites 数据库迁移 |
| `scripts/` | 构建和启动本地预览 |
| `tools/campus/` | 本机读取、校网采集和 BB 附件归档 |
| `tests/` | 部署产物、日程规则和持久化检查 |

## 构建与发布

- `main` 存放源码，`v0.1.0` 等标签记录验收过的版本，变更见 [CHANGELOG.md](CHANGELOG.md)。
- 运行 `node scripts/build-portable.mjs --demo` 生成公开试用版。将 `dist/demo` 的内容发布到 `gh-pages` 分支根目录。
- 私有部署使用默认构建生成的 `dist/server`。Sites 负责登录和 D1 绑定。需要云端截图与多轮对话时，通过托管端配置 `OPENAI_API_KEY`，可选配置 `OPENAI_MODEL`。
- 生成两种构建后运行 `node --experimental-vm-modules --test tests/*.test.mjs`。

## JSON 导入

JSON 包含 `version: 1` 和 `items`，导入界面可下载示例。归属字段支持 `school`、`internship`、`learning`。截止事项用 `dueAt` 或 `dueDate`，占用时间的安排用 `startAt` 和 `endAt`，学习计划可填写 `durationMinutes`。日期以中国标准时间显示。
