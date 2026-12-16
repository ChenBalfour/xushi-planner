import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { replay } from "../scripts/campus-replay.mjs";

const fixtures = new URL("../examples/campus/", import.meta.url);
const json = async file => JSON.parse(await readFile(new URL(file, fixtures), "utf8"));
const sample = await json("presentation.json");

test("only the chosen course, assignment and tutorial contribute to the two drafts", async () => {
  const result = replay(sample);
  assert.deepEqual(result, await json("expected.json"));
  const [session, slides] = result.items;
  assert.equal(session.startAt, "2026-11-18T14:00:00+08:00");
  assert.equal(session.endAt, "2026-11-18T16:00:00+08:00");
  assert.equal(slides.dueAt, "2026-11-17T20:00:00+08:00");
  assert.match(slides.evidence, /第 18 行.*第 3 页.*T02.*W11.*组内消息/);
  assert.ok(!JSON.stringify(result).includes(sample.selection.studentKey));
});

test("an unrelated group message cannot create a personal deadline", () => {
  const data = structuredClone(sample);
  data.messages[0].group = "2";
  assert.equal(replay(data).items.length, 1);
});

test("missing or conflicting facts cannot produce an invented time", () => {
  const conflicts = [
    [data => data.groups.push({ ...data.groups.at(-1), group: "8" }), /本人分组存在多条/],
    [data => { data.selection.studentKey = "unknown"; }, /缺少本人分组/],
    [data => { data.selection.section = "T99"; }, /缺少个人课节/],
    [data => { data.presentations[0].week = 18; }, /缺少教学周历/],
    [data => { data.weeks[0].monday = "2026-11-17"; }, /有效的周一/],
    [data => { data.weeks[0].exception = true; }, /教学周存在例外/],
    [data => { data.messages[0].at = "25:00"; }, /组内截止时间/],
    [data => { data.presentations[0].ref = ""; }, /缺少来源位置/],
  ];
  for (const [change, reason] of conflicts) {
    const data = structuredClone(sample);
    change(data);
    assert.throws(() => replay(data), reason);
  }
});

test("day-before deadline crosses a year boundary without depending on the host timezone", () => {
  const data = structuredClone(sample);
  data.weeks[0].monday = "2026-12-28";
  data.tutorials[1].weekday = 5;
  const [session, slides] = replay(data).items;
  assert.equal(session.startAt, "2027-01-01T14:00:00+08:00");
  assert.equal(slides.dueAt, "2026-12-31T20:00:00+08:00");
});
