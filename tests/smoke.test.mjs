import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";
import worker from "../dist/server/index.js";

const root = new URL("../", import.meta.url);
const site = "https://xushi.example";
const demoPrefix = "/xushi-planner/";
const request = (path, init) => new Request(new URL(path, site), init);

async function readDemo(path) {
  assert.ok(path.startsWith(demoPrefix), "demo assets stay under the project URL");
  return readFile(new URL("dist/demo/" + path.slice(demoPrefix.length), root), "utf8");
}

async function linkModule(entry, readSource) {
  const resolved = new Map();
  async function getModule(path) {
    if (!resolved.has(path)) {
      resolved.set(path, readSource(path).then(source => new SourceTextModule(source, { identifier: path })));
    }
    return resolved.get(path);
  }
  const main = await getModule(entry);
  await main.link((specifier, owner) => getModule(new URL(specifier, site + owner.identifier).pathname));
  return main;
}

test("demo opens under a GitHub Pages project path", async () => {
  const html = await readDemo(demoPrefix + "index.html");
  assert.match(html, /name="planner-demo" content="yes"/);
  assert.doesNotMatch(html, /planner-cloud|OPENAI_API_KEY/);
  const script = html.match(/src="([^"]+)"/)[1];
  const bootstrap = new URL(script, site + demoPrefix);
  const entry = new URL("./entry.mjs", bootstrap).pathname;
  await linkModule(entry, readDemo);
});

test("calendar import keeps event identity and time in both builds", async () => {
  const html = await (await worker.fetch(request("/"), {})).text();
  const assetRoot = html.match(/href="(\/assets\/[^"]+\/)planner.css"/)[1];
  const readAsset = async url => {
    const response = await worker.fetch(request(url), {});
    assert.equal(response.status, 200);
    return response.text();
  };
  await linkModule(assetRoot + "entry.mjs", readAsset);
  const calendar = await linkModule(assetRoot + "planner.mjs", readAsset);
  await calendar.evaluate();
  const { readIcs, review } = calendar.namespace;
  function parse(start) {
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:trial-1", "DTSTART:" + start, "DTEND:20261207T070000Z", "SUMMARY:实习例会", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    return readIcs(ics, "2026-12-07")[0];
  }
  const first = parse("20261207T060000Z");
  const existing = [{ ...first, id: "saved", done: false }];
  assert.equal(review(first, existing).kind, "duplicate");
  assert.equal(review(parse("20261207T063000Z"), existing).kind, "changed");
});

test("private deployment isolates records and rejects outdated writes", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec(await readFile(new URL("deploy/sites/migrations/0000_boards.sql", root), "utf8"));
    const DB = {
      prepare(sql) {
        const statement = database.prepare(sql);
        return { bind: (...values) => ({
          first: () => statement.get(...values),
          run: () => ({ meta: statement.run(...values) }),
        }) };
      },
    };
    const api = (identity, init = {}) => worker.fetch(request("/api/board", {
      ...init, headers: identity ? { "oai-authenticated-user-id": identity } : {},
    }), { DB });
    assert.equal((await api()).status, 401);
    const row = { id: "3a99f245-a28f-4209-b55e-bf59c8cf17df", title: "自学测试", category: "learning", type: "study_task", source: "manual", done: false };
    for (const extra of [{studentId: "demo"}, {evidence: "x".repeat(241)}, {rawChat: "example"}, {source:"unexpected"}]) {
      const body = JSON.stringify({revision: 0, items: [{...row, ...extra}]});
      assert.equal((await api("owner-a", {method:"PUT", body})).status, 400);
    }
    assert.equal((await api("owner-a", { method: "PUT", body: JSON.stringify({ revision: 0, items: [row] }) })).status, 200);
    assert.equal((await api("owner-a", { method: "PUT", body: JSON.stringify({ revision: 0, items: [] }) })).status, 409);
    assert.deepEqual(await (await api("owner-b")).json(), { revision: 0, items: [] });
    assert.deepEqual(await (await api("owner-a")).json(), { revision: 1, items: [row] });
  } finally {
    database.close();
  }
});

test("the demo importer recognizes a campus replay, a repeat and a revised teaching week", async () => {
  const { replay } = await import("../scripts/campus-replay.mjs");
  const data = JSON.parse(await readFile(new URL("examples/campus/presentation.json", root), "utf8"));
  const html = await readDemo(demoPrefix + "index.html");
  const script = html.match(/src="([^"]+)"/)[1];
  const entry = new URL("./planner.mjs", new URL(script, site + demoPrefix)).pathname;
  const planner = await linkModule(entry, readDemo);
  await planner.evaluate();
  const { readJson, review, draftProblem } = planner.namespace;
  function preview(existing) {
    const { drafts, issues } = readJson(JSON.stringify(replay(data)));
    assert.deepEqual(issues, []);
    assert.equal(drafts.length, 2);
    assert.deepEqual(drafts.map(draftProblem), ["", ""]);
    return drafts.map(draft => ({ draft, decision: review(draft, existing) }));
  }
  const first = preview([]);
  assert.deepEqual(first.map(row => row.decision.kind), ["new", "new"]);
  const saved = first.map(({ draft }) => ({ ...draft, id: crypto.randomUUID(), done: false }));
  assert.deepEqual(preview(saved).map(row => row.decision.kind), ["duplicate", "duplicate"]);
  data.presentations[0].week = 12;
  const expected = JSON.parse(await readFile(new URL("examples/campus/revised.json", root), "utf8"));
  assert.deepEqual(replay(data), expected);
  const revised = preview(saved);
  assert.deepEqual(revised.map(row => row.decision.kind), ["changed", "changed"]);
  assert.deepEqual(revised.map(row => row.decision.item.id), saved.map(item => item.id));
  assert.equal(revised[0].draft.startAt, "2026-11-25T14:00:00+08:00");
  assert.equal(revised[1].draft.dueAt, "2026-11-24T20:00:00+08:00");
});

test("campus preview resolves group times and does not silently discard requirement changes", async () => {
  const html = await readDemo(demoPrefix + "index.html");
  const script = new URL(html.match(/src="([^"]+)"/)[1], site + demoPrefix);
  const module = await linkModule(new URL("./campus.mjs", script).pathname, readDemo);
  await module.evaluate();
  const { demoPlan, demoText, suggest, teachingDay, inspectDrafts, reviseItem, readInOrder } = module.namespace;
  const run = (patch={}, text=demoText) => suggest({...demoPlan,...patch},text,"2026-11-15",[],true);
  const { drafts, warnings } = run();
  assert.deepEqual(warnings, []);
  assert.equal(drafts[0].startAt, "2026-11-18T14:00:00+08:00");
  assert.equal(drafts[1].dueAt, "2026-11-17T20:00:00+08:00");
  assert.equal(drafts[2].startAt, "2026-11-16T19:00:00+08:00");
  const saved = drafts.map(d => ({...d,id:crypto.randomUUID(),done:false}));
  const order = [];
  let team = "";
  await readInOrder(["schedule","roster"], async (file,i) => {
    order.push([file,i,team]);
    if (file === "roster") team = "7";
    return !team;
  }, () => !!team);
  assert.deepEqual(order,[["schedule",0,""],["roster",1,""],["schedule",0,"7"]]);
  assert.equal(run({}, "第8组 Pre前一晚8点交PPT").drafts.length,1);
  assert.equal(run({}, "第7组 Pre前一晚8点交PPT").drafts.length,2);
  assert.equal(run({}, "T03 明天 19:00-20:00 组会").drafts.length,1);
  const changes = patch => inspectDrafts(run(patch).drafts, saved).map(row=>row.kind);
  assert.deepEqual(changes({}), ["duplicate","duplicate","duplicate"]);
  assert.deepEqual(changes({week:"12"}), ["changed","changed","duplicate"]);
  const regroup = run({team:"8",week:"12",groupRef:"新分组"}).drafts[0];
  const original = {...saved[0],done:true};
  const revised = reviseItem(original,regroup,"update");
  assert.equal(revised.title, "小组展示 · 第 8 组（所在课节）");
  assert.equal(revised.done,true);
  assert.equal(revised.id,original.id);
  assert.equal(inspectDrafts([regroup],[revised])[0].kind,"duplicate");
  assert.equal(reviseItem(original,regroup,"keep").startAt,original.startAt);
  assert.equal(reviseItem(original,regroup,"keepTitle").title,original.title);
  assert.deepEqual(changes({note:"另交讲稿"}), ["revision","revision","revision"]);
  assert.equal(teachingDay({...demoPlan,skipped:"2026-10-05"}), "2026-11-25");
  assert.equal(teachingDay({...demoPlan,actualDay:"2026-11-21"}), "2026-11-21");
  assert.equal(run({week:""}).drafts.length, 1);
  assert.equal(run({team:""}).drafts.length, 1);
  assert.equal(run({section:""}).drafts.length, 1);
  assert.equal(run({}, "Pre 前一天20:00交稿\n展示前两天20:00交材料").drafts.length, 1);
});

test("campus messages depend on their original send date, never today", async () => {
  const html = await readDemo(demoPrefix + "index.html");
  const script = new URL(html.match(/src="([^"]+)"/)[1], site + demoPrefix);
  const module = await linkModule(new URL("./campus-message.mjs", script).pathname, readDemo);
  await module.evaluate();
  const { parseCampusMessage: parse } = module.namespace;
  assert.equal(parse("明天晚上七点到八点组会","").events.length,0);
  assert.equal(parse("明天晚上七点到八点组会","2026-12-31").events[0].date,"2027-01-01");
  assert.equal(parse("下周三 14:00-15:00 组会","2026-11-15").events[0].date,"2026-11-18");
  assert.equal(parse("明天下午三点交初稿","2026-12-31").events[0].start,"15:00");
  assert.equal(parse("pre前一晚8点交PPT","").relative.cutoff,"20:00");
  assert.equal(parse("2026年11月18日 14:00-16:00 期末考试","").events[0].kind,"exam");
  assert.equal(parse("明天组会取消","2026-12-31").events.length,0);
  assert.equal(parse("明天晚上七点组会？","2026-12-31").events.length,0);
  assert.equal(parse("2026-02-29 19:00-20:00 组会","").events.length,0);
});

test('course library accepts only current, verified local materials', async () => {
  const html = await readDemo(demoPrefix + "index.html");
  const script = new URL(html.match(/src="([^"]+)"/)[1], site + demoPrefix);
  const mod = await linkModule(new URL("./campus-library.mjs", script).pathname, readDemo);
  await mod.evaluate();
  const {openLibrary} = mod.namespace;
  const enc = new TextEncoder();
  const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const mk = (name, body) => new File([body], name, {type: 'text/plain'});
  const h1 = await sha('one'), h2 = await sha('two'), h3 = await sha('three');
  const manifest = (files) => JSON.stringify({term: '2026fall', course: 'DEMO',
    checked_at: '2026-12-14T00:00:00Z', issues: [], files});
  const f1 = {download: h1 + '.txt', sha256: h1, title: 'Demo', page: 'https://gs.cuhk.edu.cn/file?key=example', stale: false};
  const f2 = {download: h2 + '.txt', sha256: h2, title: 'Stale', page: 'https://example.org/s', stale: true};
  const f3 = {download: h3 + '.txt', sha256: h3, title: 'Bad', page: 'https://example.org/b', stale: false};
  const files = [
    mk(h1 + '.txt', 'one'), mk(h2 + '.txt', 'two'), mk(h3 + '.txt', 'tampered'),
    mk('sync-1760000000000000001.json', manifest([f2])),
    mk('sync-1760000000000000002.json', manifest([f1, f2, f3, {...f1,download:'../'+f1.download}])),
    mk('sync-1760000000000000000.json', manifest([f2])),
  ];
  const lib = await openLibrary(files);
  assert.equal(lib.course, 'DEMO');
  assert.equal(lib.entries.length, 1);
  assert.equal(lib.entries[0].file.name, h1 + '.txt');
  assert.ok(lib.entries[0].ref.endsWith(h1.slice(0,8)));
  assert.equal(lib.entries[0].page, '');
  assert.ok(lib.warnings.length >= 3);
  await assert.rejects(openLibrary([mk('arbitrary/path.json', manifest([f1]))]));
});
