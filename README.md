# 叙时

个人日程看板，支持周视图、月视图以及校内 BB 的 ICS、版本 1 JSON、截图与文字导入。日程数据写入前可编辑并检查重复、改期与时段重叠。

## 本地开发

```sh
node scripts/build-portable.mjs
node scripts/preview-portable.mjs
```

预览地址是 `http://127.0.0.1:4173/`。本地用浏览器存储，私有云端站点用 Sites 登录和 D1 存储。首次运行构建命令会下载固定版本的前端依赖。

截图可在浏览器内识别。配置服务端 `OPENAI_API_KEY` 后，站点支持云端截图识别、连续对话和草稿修正。`OPENAI_MODEL` 是可选设置。密钥在 Sites 环境变量中配置。

## 输入格式

JSON 须包含 `version: 1` 与 `items`，导入页面可下载示例。学校、实习与学习分别用 `school`、`internship`、`learning`。截止事项用 `dueAt` 或 `dueDate`，时间安排用 `startAt` 和 `endAt`，学习计划可填写 `durationMinutes`。日期以中国标准时间显示。

