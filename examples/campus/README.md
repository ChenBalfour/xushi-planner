# 校园版第一个例子 · 我哪天做 Pre？

[任务 #2](https://github.com/ChenBalfour/xushi-planner/issues/2) · [重构计划](../../docs/campus-roadmap.md)

所有数据均为虚构。这里验证已经提取出的事实怎样变成个人日程。学校网页采集、读取原始 PDF 和表格、自动理解群聊需要后续实现。

## 直接试用

在[叙时试用版](https://chenbalfour.github.io/xushi-planner/)打开「导入安排」，在 ICS / JSON 页选择 [expected.json](expected.json)。看到两项后可关闭预览，或在试用看板确认保存。先前有自己的日程时，建议用独立浏览器配置试用。

- 第 7 组在第 11 周的 T02 课节展示。示例周历给出的周一是 2026 年 11 月 16 日，因此周三是 11 月 18 日，课节为 14:00–16:00。具体上台顺序仍未知。
- 群里要求前一天 20:00 交材料，因此组内 PPT 截止时间是 11 月 17 日 20:00。所有时间采用 UTC+8。
- 确认保存后再导入一次，两个候选项都应判为重复。再试 [revised.json](revised.json)，展示挪到第 12 周，两项分别改为 11 月 25 日和 11 月 24 日，可选择更新已有事项。

## 本地复现

从仓库根目录运行以下命令。前两条只需 Node.js 22.13+，不会写入看板。

```sh
node scripts/campus-replay.mjs
node --test tests/campus.test.mjs
```

[输入](presentation.json)中有另一门课、同门课另一个作业的分组和另一个 Tutorial。复制这份文件到临时目录，修改 `presentations[0].week` 为 12，用 `node scripts/campus-replay.mjs PATH_TO_COPY.json` 验证改期。删除教学周或增加冲突分组时命令退出码为 2，并且不会向标准输出写出可导入的日程。该样例遇到矛盾会停止整批，后续收件箱会分别处理每条待确认事项。

样例只适用于一名学生、一次按课节展示的活动和至多一条相对截止要求。组号范围已展开，来源标签已脱敏。勿填真实名单或原始群聊。

## 验证原有导入逻辑

```sh
node scripts/build-portable.mjs
node scripts/build-portable.mjs --demo
node --experimental-vm-modules --test tests/*.test.mjs
```

最后一项测试加载真实构建的日程模块，执行 `readJson`、`draftProblem` 和 `review`。它验证新增、重复、改期和事项身份，不会保存日程。
