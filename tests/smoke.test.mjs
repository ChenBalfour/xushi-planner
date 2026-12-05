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
    assert.equal((await api("owner-a", { method: "PUT", body: JSON.stringify({ revision: 0, items: [row] }) })).status, 200);
    assert.equal((await api("owner-a", { method: "PUT", body: JSON.stringify({ revision: 0, items: [] }) })).status, 409);
    assert.deepEqual(await (await api("owner-b")).json(), { revision: 0, items: [] });
    assert.deepEqual(await (await api("owner-a")).json(), { revision: 1, items: [row] });
  } finally {
    database.close();
  }
});

test("private CloudBase build uses anonymous session, shared board and revision guard", async () => {
  const html = await readFile(new URL("dist/cloud/index.html", root), "utf8");
  assert.match(html, /name="planner-cloud" content="yes"/);
  assert.match(html, /cloudbase-js-sdk\/latest\/cloudbase\.full\.js/);
  const version = html.match(/href="\.\/assets\/([^/]+)\/planner\.css"/)[1];
  const entry = await readFile(new URL("dist/cloud/assets/" + version + "/entry.mjs", root), "utf8");
  assert.match(entry, /signInAnonymously/);
  assert.match(entry, /xushi-shared/);
  assert.match(entry, /getSession/);
  assert.match(entry, /rpc\("get_board"/);
  assert.match(entry, /rpc\("save_board"/);
  assert.match(entry, /setInterval/);
  const board = await readFile(new URL("dist/cloud/assets/" + version + "/planner-board.mjs", root), "utf8");
  assert.match(board, /conflict/);
  assert.doesNotMatch(board, /退出登录/);
  assert.doesNotMatch(board, /fetch\("\/api\/board"/);
  // 就绪成功必须把 connecting 切到 online，且有超时兜底，否则页面永远转圈。
  assert.match(board, /Promise\.race\(\[client\.ready\(\), timeout\]\)/);
  assert.match(board, /if \(ok\)\s*\{\s*setCloudState\("online"\)/);
});
