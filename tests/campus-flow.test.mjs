import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

const root = new URL("../", import.meta.url);
const html = await readFile(new URL("dist/demo/index.html", root), "utf8");
const bootstrap = html.match(/src="([^"]+)"/)[1];
const version = bootstrap.match(/assets\/([^/]+)\//)[1];
const baseDir = new URL("dist/demo/assets/" + version + "/", root);
const modules = new Map();
function moduleAt(file) {
  if (!modules.has(file)) modules.set(file, readFile(new URL(file, baseDir), "utf8").then(source => new SourceTextModule(source, { identifier: "https://xushi.test/assets/" + file })));
  return modules.get(file);
}
async function load(file) {
  const module = await moduleAt(file);
  await module.link(async specifier => moduleAt(specifier.split("/").pop()));
  await module.evaluate();
  return module.namespace;
}
const campus = await load("campus.mjs");
const resolve = await load("campus-resolve.mjs");
const state = await load("campus-state.mjs");
const demo = await load("campus-demo.mjs");
const { resolveMaterials, emptyFacts } = resolve;
const { buildDisplayDemo, buildExamDemo, buildUnknownOrderDemo } = demo;
const { reviewDrafts, buildCampusChanges, setCampusLock, scheduleKey, requirementKey, serializeMaterials, saveDraft, loadDraft, rememberProfile, loadProfiles, forgetProfile, saveChat, loadChat, saveLedger, loadLedger, CAMPUS_KEYS } = state;

function memoryStorage() {
  const data = new Map();
  return { data, getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
}
function slotT02(question) {
  return question.slots.find(slot => slot.section === "T02");
}
function withSlot(bundle) {
  const answers = { ...emptyFacts(), sent: bundle.sent };
  const first = resolveMaterials(bundle.materials, bundle.message, answers, bundle.folder, []);
  return { first, answers: { ...answers, slot: slotT02(first.question) } };
}

test("display demo asks only the section, then previews the linked schedule and fixed meeting", () => {
  const bundle = buildDisplayDemo(11);
  const { first, answers } = withSlot(bundle);
  assert.equal(first.question?.kind, "slot");
  assert.deepEqual(first.question.slots.map(slot => slot.section), ["T01", "T02"]);
  assert.equal(first.ready, false);
  assert.equal(first.waiting.length, 1);
  assert.equal(first.waiting[0].kind, "hold");
  assert.deepEqual(first.waiting[0].candidates, ["第 12 周"]);
  const resolved = resolveMaterials(bundle.materials, bundle.message, answers, bundle.folder, []);
  assert.equal(resolved.question, undefined);
  assert.equal(resolved.ready, true);
  assert.equal(resolved.deferred.length, 0);
  assert.deepEqual(resolved.result.drafts.map(draft => draft.title), ["小组展示 · 第 7 组（所在课节）", "小组展示 · 组内交稿", "小组会议"]);
  assert.equal(resolved.result.drafts[0].startAt, "2026-11-18T14:00:00+08:00");
  assert.equal(resolved.result.drafts[1].dueAt, "2026-11-17T20:00:00+08:00");
  assert.equal(resolved.result.drafts[2].startAt, "2026-11-16T19:00:00+08:00");
  assert.match(resolved.result.drafts[0].evidence, /示例分组表 第 18 行.*示例展示顺序 第 3 页 第 11 周.*示例校历 2026-09-07.*T02 班课节.*示例大纲 Tutorial T02/);
  assert.equal(resolved.plan.calendarRef, "示例校历 2026-09-07");
  assert.equal(resolved.plan.sectionRef, "示例大纲 Tutorial T02");
  assert.ok(resolved.result.drafts.every(draft => draft.startAt !== "2026-11-25T14:00:00+08:00"));
  assert.equal(resolved.waiting[0].kind, "hold");
  assert.equal(resolved.result.warnings.length, 0);
});

test("a complete exam notice previews without questions and keeps two same-course events apart", () => {
  const bundle = buildExamDemo();
  const out = resolveMaterials(bundle.materials, bundle.message, emptyFacts(), bundle.folder, []);
  assert.equal(out.question, undefined);
  assert.equal(out.result.drafts.length, 2);
  assert.deepEqual(out.result.drafts.map(draft => draft.title), ["考试", "作业截止"]);
  assert.notEqual(out.result.drafts[0].externalId, out.result.drafts[1].externalId);
  assert.equal(out.result.drafts[0].startAt, "2026-11-20T09:00:00+08:00");
  assert.equal(out.result.drafts[1].dueAt, "2026-11-17T23:59:00+08:00");
  assert.deepEqual(out.result.warnings, []);
  const again = resolveMaterials(bundle.materials, bundle.message, emptyFacts(), bundle.folder, []);
  assert.deepEqual(again.result.drafts.map(draft => draft.externalId), out.result.drafts.map(draft => draft.externalId));
});

test("two same-kind events in one document stay separate and keep identity when rescheduled", () => {
  const material = {
    title: "考试通知", ref: "示例通知", sheet: false, warnings: [], forTeam: "", groups: [], weeks: [],
    signals: { status: "final", courses: ["DEMO101"], slots: [], mondays: [], presentation: false },
    events: [
      { kind: "exam", date: "2026-11-20", start: "09:00", end: "11:00", title: "考试", ref: "第 2 行" },
      { kind: "exam", date: "2026-11-21", start: "14:00", end: "16:00", title: "考试", ref: "第 3 行" },
    ],
  };
  const folder = { course: "DEMO101", term: "2026 秋" };
  const first = resolveMaterials([material], "", emptyFacts(), folder, []);
  assert.equal(first.question, undefined);
  assert.equal(first.result.drafts.length, 2);
  assert.deepEqual(first.result.drafts.map(draft => draft.title), ["考试", "考试"]);
  assert.notEqual(first.result.drafts[0].externalId, first.result.drafts[1].externalId);
  const moved = structuredClone(material);
  moved.events[0].date = "2026-11-22";
  const second = resolveMaterials([moved], "", emptyFacts(), folder, []);
  assert.deepEqual(second.result.drafts.map(draft => draft.externalId), first.result.drafts.map(draft => draft.externalId));
  assert.equal(second.result.drafts[0].startAt, "2026-11-22T09:00:00+08:00");
});

test("an unknown schedule asks once; a draft is isolated until approved", () => {
  const bundle = buildUnknownOrderDemo();
  const base = { ...emptyFacts(), sent: bundle.sent };
  const first = resolveMaterials(bundle.materials, bundle.message, base, bundle.folder, []);
  assert.equal(first.question?.kind, "edition");
  assert.equal(first.question.source.ref, "未标版本排期表");
  assert.equal(first.orderHeld, true);
  assert.equal(first.ready, false);
  assert.equal(first.waiting.length, 0);
  assert.ok(!first.result.drafts.some(draft => draft.externalId.endsWith(":presentation")));
  const deferred = resolveMaterials(bundle.materials, bundle.message, { ...base, deferred: { [first.question.key]: true } }, bundle.folder, []);
  assert.equal(deferred.question, undefined);
  assert.equal(deferred.deferred[0].key, first.question.key);
  const later = resolveMaterials(bundle.materials, bundle.message, { ...base, state: { [first.question.source.ref]: "later" } }, bundle.folder, []);
  assert.equal(later.question, undefined);
  assert.equal(later.orderHeld, true);
  assert.equal(later.waiting.length, 1);
  assert.equal(later.waiting[0].kind, "later");
  assert.deepEqual(later.waiting[0].candidates, ["第 11 周"]);
  const approved = resolveMaterials(bundle.materials, bundle.message, { ...base, state: { [first.question.source.ref]: "approved" } }, bundle.folder, []);
  assert.equal(approved.orderHeld, false);
  assert.equal(approved.question?.kind, "slot");
});

test("the relative send-date question does not block already-derived presentation and slides", () => {
  const bundle = buildDisplayDemo(11);
  const { answers } = withSlot(bundle);
  const noSent = { ...answers };
  delete noSent.sent;
  const out = resolveMaterials(bundle.materials, bundle.message, noSent, bundle.folder, []);
  assert.equal(out.question?.kind, "sent");
  assert.equal(out.ready, true);
  assert.deepEqual(out.result.drafts.map(draft => draft.title), ["小组展示 · 第 7 组（所在课节）", "小组展示 · 组内交稿"]);
  const withSent = resolveMaterials(bundle.materials, bundle.message, { ...noSent, sent: bundle.sent }, bundle.folder, []);
  assert.equal(withSent.question, undefined);
  assert.deepEqual(withSent.result.drafts.map(draft => draft.title), ["小组展示 · 第 7 组（所在课节）", "小组展示 · 组内交稿", "小组会议"]);
});

test("a previously confirmed section, group and term week are reused without asking", () => {
  const bundle = buildDisplayDemo(11);
  const profile = { ...campus.initialPlan, term: bundle.folder.term, course: bundle.folder.course, assignment: "小组展示", section: "T02", weekday: "3", start: "14:00", end: "16:00", firstMonday: "2026-09-07", team: "7" };
  const answers = { ...emptyFacts(), sent: bundle.sent };
  const withoutRoster = bundle.materials.filter(material => material.title !== "展示分组表（已确认）");
  const out = resolveMaterials(withoutRoster, bundle.message, answers, bundle.folder, [profile]);
  assert.equal(out.question, undefined);
  assert.equal(out.ready, true);
  assert.equal(out.team, "7");
  assert.equal(out.slot?.section, "T02");
  assert.equal(out.result.drafts.length, 3);
});

test("a remembered task name keeps repeated runs from creating a second copy", () => {
  const bundle = buildDisplayDemo(11);
  const profile = { ...campus.initialPlan, term: bundle.folder.term, course: bundle.folder.course, assignment: "Pre", section: "T02", weekday: "3", start: "14:00", end: "16:00", firstMonday: "2026-09-07", team: "7" };
  const withoutRoster = bundle.materials.filter(material => material.title !== "展示分组表（已确认）");
  const out = resolveMaterials(withoutRoster, bundle.message, { ...emptyFacts(), sent: bundle.sent }, bundle.folder, [profile]);
  assert.equal(out.question, undefined);
  assert.equal(out.ready, true);
  assert.equal(out.plan.assignment, "Pre");
  assert.equal(out.team, "7");
  assert.equal(out.result.drafts[0].title, "Pre · 第 7 组（所在课节）");
  assert.ok(out.result.drafts[0].externalId.includes(":pre:presentation"));
});

test("review splits new, changed and existing rows and refuses to overwrite a locked time", () => {
  const w11 = buildDisplayDemo(11);
  const { answers } = withSlot(w11);
  const initial = resolveMaterials(w11.materials, w11.message, answers, w11.folder, []);
  const saved = initial.result.drafts.map((draft, index) => ({ ...draft, id: "saved-" + index, done: false }));
  const ledger = Object.fromEntries(saved.map(item => [item.externalId, { confirmed: scheduleKey(item), requirement: requirementKey(item), locked: false }]));
  const w12 = buildDisplayDemo(12);
  const late = resolveMaterials(w12.materials, w12.message, answers, w12.folder, []);
  const rows = reviewDrafts(late.result.drafts, saved, ledger, "2026-11-16");
  assert.deepEqual(rows.map(row => row.kind), ["changed", "changed", "duplicate"]);
  const presentation = rows[0];
  const slides = rows[1];
  assert.ok(presentation.options.some(option => option.value === "update"));
  assert.ok(slides.options.some(option => option.value === "keep"));
  assert.equal(presentation.handEdited, false);
  assert.equal(presentation.past, false);
  const lockedLedger = setCampusLock(ledger, saved[1], true);
  const lockedRows = reviewDrafts(late.result.drafts, saved, lockedLedger, "2026-11-16");
  assert.equal(lockedRows[1].locked, true);
  assert.deepEqual(lockedRows[1].options.map(option => option.value), ["skip", "keep", "unlock"]);
  const choices = { [saved[0].externalId]: "update", [saved[1].externalId]: "keep" };
  const change = buildCampusChanges(lockedRows, saved, choices, lockedLedger);
  assert.equal(change.selected, 2);
  const byId = id => change.items.find(item => item.externalId === id);
  assert.equal(byId(saved[0].externalId).startAt, "2026-11-25T14:00:00+08:00");
  assert.equal(byId(saved[1].externalId).dueAt, "2026-11-17T20:00:00+08:00");
  assert.equal(byId(saved[2].externalId).startAt, "2026-11-16T19:00:00+08:00");
  assert.equal(change.ledger[saved[1].externalId].locked, true);
  assert.equal(change.ledger[saved[0].externalId].locked, false);
  const unlock = buildCampusChanges(lockedRows, saved, { [saved[0].externalId]: "update", [saved[1].externalId]: "unlock" }, lockedLedger);
  assert.equal(unlock.items.find(item => item.externalId === saved[1].externalId).dueAt, "2026-11-24T20:00:00+08:00");
  assert.equal(unlock.ledger[saved[1].externalId].locked, false);
  const edited = saved.map((item, index) => index === 0 ? { ...item, startAt: "2026-11-19T14:00:00+08:00" } : item);
  const editedRows = reviewDrafts(initial.result.drafts, edited, ledger, "2026-11-16");
  assert.equal(editedRows[0].kind, "changed");
  assert.equal(editedRows[0].handEdited, true);
  assert.equal(reviewDrafts(initial.result.drafts, edited, ledger, "2026-12-16")[0].past, true);
  const revision = { ...initial.result.drafts[0], evidence: initial.result.drafts[0].evidence + " · 另交讲稿" };
  const revisionRows = reviewDrafts([revision], saved, ledger, "2026-11-16");
  assert.equal(revisionRows[0].kind, "revision");
  assert.ok(revisionRows[0].options.some(option => option.value === "update"));
  const noted = resolveMaterials(w11.materials, w11.message, { ...answers, note: "另交讲稿" }, w11.folder, []);
  const notedRows = reviewDrafts(noted.result.drafts, saved, ledger, "2026-11-16");
  assert.deepEqual(notedRows.map(row => row.kind), ["revision", "revision", "revision"]);
  const done = [ { ...saved[0], done: true }, saved[1], saved[2] ];
  const doneRow = reviewDrafts([late.result.drafts[0]], done, ledger, "2026-11-16")[0];
  const doneChange = buildCampusChanges([doneRow], done, { [saved[0].externalId]: "update" }, ledger);
  assert.equal(doneChange.items.find(item => item.externalId === saved[0].externalId).done, true);
});

test("the mode override can stop presentation derivation while keeping fixed events", () => {
  const bundle = buildDisplayDemo(11);
  const { answers } = withSlot(bundle);
  const out = resolveMaterials(bundle.materials, bundle.message, { ...answers, ignorePre: true }, bundle.folder, []);
  assert.equal(out.pre, false);
  assert.ok(!out.result.drafts.some(draft => draft.externalId.endsWith(":presentation")));
  assert.ok(!out.result.drafts.some(draft => draft.externalId.endsWith(":slides")));
  assert.deepEqual(out.result.drafts.map(draft => draft.title), ["小组会议"]);
});

test("local draft state keeps summaries and profiles, not raw files, chat or notes", () => {
  const storage = memoryStorage();
  const session = memoryStorage();
  const bundle = buildDisplayDemo(11);
  const { answers } = withSlot(bundle);
  const materials = serializeMaterials(bundle.materials);
  assert.ok(materials.every(material => !("file" in material)));
  saveDraft(CAMPUS_KEYS.draft, { materials, answers, folder: bundle.folder }, storage);
  const loaded = loadDraft(CAMPUS_KEYS.draft, storage);
  assert.equal(loaded.materials.length, 5);
  assert.equal(loaded.answers.slot.section, "T02");
  assert.equal(loaded.folder.course, "DEMO101");
  saveChat("pre 前一天", "2026-11-15", session);
  assert.deepEqual(loadChat(session), { chat: "pre 前一天", sent: "2026-11-15" });
  assert.equal(storage.getItem(CAMPUS_KEYS.chat), null);
  const plan = { ...campus.initialPlan, term: "2026 秋 · 示例", course: "DEMO101", assignment: "小组展示", section: "T02", weekday: "3", start: "14:00", end: "16:00", firstMonday: "2026-09-07", team: "7", note: "不要保存这段" };
  assert.equal(rememberProfile(plan, storage).length, 1);
  const raw = JSON.parse(storage.getItem(CAMPUS_KEYS.profiles));
  assert.equal(raw[0].note, "");
  assert.equal(raw[0].section, "T02");
  assert.equal(loadProfiles(storage).length, 1);
  assert.equal(forgetProfile(plan, storage).length, 0);
  const item = { externalId: "campus:demo:slides", title: "交稿", category: "school", type: "deadline", source: "campus", dueAt: "2026-11-17T20:00:00+08:00", id: "x", done: false };
  const ledger = setCampusLock({}, item, true);
  assert.equal(saveLedger(ledger, storage), true);
  assert.equal(loadLedger(storage)[item.externalId].locked, true);
});
