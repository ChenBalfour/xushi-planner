// Offline example for #2. Inputs are already normalized facts, never raw student files.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const code = /^[A-Za-z0-9_-]{1,40}$/;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function one(rows, field) {
  check(rows.length === 1, rows.length ? field + "存在多条匹配，请确认。" : "缺少" + field + "。");
  const row = rows[0];
  check(typeof row.ref === "string" && row.ref.trim(), field + "缺少来源位置。");
  return row;
}

function mondayOf(week) {
  check(/^\d{4}-\d{2}-\d{2}$/.test(week.monday), "校历日期格式不正确。");
  const date = new Date(week.monday + "T00:00:00Z");
  check(date.getUTCDay() === 1 && date.toISOString().slice(0, 10) === week.monday, "校历必须给出有效的周一。");
  check(!week.exception, "教学周存在例外，请确认实际课节。");
  return date;
}

// Do date arithmetic on whole days. Attach the Shanghai offset only after the date is resolved.
function at(monday, days, time) {
  const date = new Date(monday);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10) + "T" + time + ":00+08:00";
}

function cite(...facts) {
  const evidence = facts.map(fact => fact.ref).join(" · ");
  check(evidence.length <= 240, "引用超出 JSON v1 的长度限制，请缩短来源标签。");
  return evidence;
}

export function replay(data) {
  const { term, course, assignment, studentKey, section } = data.selection;
  check([term, course, assignment, section, studentKey].every(value => typeof value === "string" && code.test(value)),
    "请确认学期、课程、作业、班别和本地身份。");
  const inCourse = row => row.term === term && row.course === course;
  const inTask = row => inCourse(row) && row.assignment === assignment;
  const team = one(data.groups.filter(row => inTask(row) && row.studentKey === studentKey), "本人分组");
  check(typeof team.group === "string" && code.test(team.group), "分组无效。");
  const plan = one(data.presentations.filter(row => inTask(row) && Array.isArray(row.groups)
    && row.groups.includes(team.group)), "本组展示周");
  check(Number.isSafeInteger(plan.week) && plan.week > 0, "展示周无效。");
  const tutorial = one(data.tutorials.filter(row => inCourse(row) && row.section === section), "个人课节");
  const week = one(data.weeks.filter(row => row.term === term && row.week === plan.week), "教学周历");
  const monday = mondayOf(week);
  const day = tutorial.weekday - 1;
  check(Number.isInteger(tutorial.weekday) && day >= 0 && day < 7 && clock.test(tutorial.start)
    && clock.test(tutorial.end) && tutorial.start < tutorial.end, "课节时间无效。");

  const base = { group: course, category: "school" };
  const key = ["campus", term, course, assignment].join(":");
  const sources = [team, plan, tutorial, week];
  const items = [{
    ...base, title: "第 " + team.group + " 组展示（所在课节）", type: "event",
    externalId: key + ":presentation",
    startAt: at(monday, day, tutorial.start), endAt: at(monday, day, tutorial.end),
    evidence: cite(...sources),
  }];
  const messages = data.messages.filter(row => inTask(row) && row.group === team.group);
  if (messages.length) {
    const request = one(messages, "组内 PPT 截止要求");
    check(Number.isSafeInteger(request.daysBefore) && request.daysBefore > 0 && request.daysBefore <= 366
      && clock.test(request.at), "请确认组内截止时间。");
    items.push({
      ...base, title: "组内提交 PPT", type: "deadline", externalId: key + ":slides",
      dueAt: at(monday, day - request.daysBefore, request.at), evidence: cite(...sources, request),
    });
  }
  return { version: 1, items };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const input = process.argv[2] ?? new URL("../examples/campus/presentation.json", import.meta.url);
    const data = JSON.parse(await readFile(input, "utf8"));
    console.log(JSON.stringify(replay(data), null, 2));
  } catch (error) {
    console.error("未生成导入文件。" + error.message);
    process.exitCode = 2;
  }
}
