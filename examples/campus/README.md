# 校园版第一个例子 · 我哪天做 Pre？

[任务 #2](https://github.com/ChenBalfour/xushi-planner/issues/2) · [重构计划](../../docs/campus-roadmap.md) · [本地使用指南](../../docs/campus-local.md)

所有数据均为虚构。这里验证已经提取出的事实怎样变成个人日程，也提供材料优先收件箱的脱敏样例。

## 材料优先收件箱

在本机启动服务并打开「课程收件箱」后，可以先填学号 `0002`，再添加本目录的 [roster.csv](roster.csv)、[notice.txt](notice.txt) 和 [DEMO101-schedule.txt](DEMO101-schedule.txt)。材料里给出第 7 组、T01/T02、第 11 周、首周周一和一场考试；收件箱只会问一次课节。选择 T02 后，可以看到：

- 11 月 18 日 14:00–16:00 第 7 组展示所在课节；
- 11 月 20 日 09:00–11:00 考试；
- 若再粘贴示例群消息，还会生成组内交稿和固定组会。

也可以直接用「虚构示例：展示与交稿」「虚构示例：考试通知」「虚构示例：未定稿排期」体验一次一问、等待定稿、锁定改期和补充要求变化，不需要准备任何真实材料。

## 离线复核已整理事实

[presentation.json](presentation.json) 是已经整理好的结构化事实，用于离线复核时间推导和改期：

```sh
node scripts/campus-replay.mjs
node --test tests/campus.test.mjs
```

从仓库根目录运行。输出 [expected.json](expected.json) 中的两项：

- 第 7 组在第 11 周的 T02 课节展示。示例周历给出的周一是 2026 年 11 月 16 日，因此周三是 11 月 18 日，课节为 14:00–16:00。具体上台顺序仍未知。
- 群里要求前一天 20:00 交材料，因此组内 PPT 截止时间是 11 月 17 日 20:00。所有时间采用 UTC+8。

确认保存后再导入会有重复提示；再试 [revised.json](revised.json)，展示挪到第 12 周，两项分别改为 11 月 25 日和 11 月 24 日，可选择更新已有事项。

也可以把 [expected.json](expected.json) 作为普通 JSON 导入公开试用版或本机看板的「导入」入口，验证原有导入逻辑。

[输入](presentation.json)中有另一门课、同门课另一个作业的分组和另一个 Tutorial。复制这份文件到临时目录，修改 `presentations[0].week` 为 12，用 `node scripts/campus-replay.mjs PATH_TO_COPY.json` 验证改期。删除教学周或增加冲突分组时命令退出码为 2，并且不会向标准输出写出可导入的日程。

离线重放只适用于一名学生、一次按课节展示的活动和至多一条相对截止要求；收件箱原型会分别处理多个事项、待确认和等待定稿。样例只用于虚构资料，勿把真实名单或原始群聊提交到仓库。

## 验证构建与自动测试

```sh
node scripts/build-portable.mjs
node scripts/build-portable.mjs --demo
node --experimental-vm-modules --test tests/*.test.mjs
python -B -m unittest discover -s tools/campus
```

Node 测试加载真实构建的日程与校园模块，检查新增、重复、改期、一次一问、锁定和本机数据边界，不会写入真实日历。
