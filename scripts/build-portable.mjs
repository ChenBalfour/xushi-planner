import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const cache = join(root, ".sites-runtime", "portable-build");
const require = createRequire(import.meta.url);

const releases = {
  "babel.cjs": "https://cdn.jsdelivr.net/npm/@babel/standalone@7.28.6/babel.min.js",
  "react.mjs": "https://esm.sh/react@19.2.0/es2022/react.mjs",
  "jsx-runtime.mjs": "https://esm.sh/react@19.2.0/es2022/jsx-runtime.mjs",
  "react-dom.mjs": "https://esm.sh/react-dom@19.2.0/es2022/client.bundle.mjs",
  "lucide.mjs": "https://esm.sh/lucide-react@0.577.0/es2022/lucide-react.mjs",
  "zod.mjs": "https://esm.sh/zod@3.25.76/es2022/zod.bundle.mjs",
  "ical.mjs": "https://cdn.jsdelivr.net/npm/ical.js@2.2.1/dist/ical.js",
  "tesseract.mjs": "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.js",
};

const routes = {
  react: "react.mjs",
  "react/jsx-runtime": "jsx-runtime.mjs",
  "lucide-react": "lucide.mjs",
  "ical.js": "ical.mjs",
  zod: "zod.mjs",
  "tesseract.js": "tesseract.mjs",
  "../domain/planner": "planner.mjs",
  "../import/reading": "reading.mjs",
  "./planner-editor": "planner-editor.mjs",
};

async function download(name, url) {
  const path = join(cache, name);
  try { return await readFile(path, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const value = await response.text();
      if (value.length < 250 || value.startsWith("<!DOCTYPE")) throw new Error("未取得 JavaScript 文件");
      await writeFile(path, value);
      return value;
    } catch (error) {
      if (attempt === 1) throw new Error(name + " 下载失败：" + error.message, { cause: error });
    }
  }
}

function rewriteImports(source) {
  let result = source.replace(/(["'])(\/react@[^"'\r\n]+)\1/g, (_match, _quote, path) =>
    JSON.stringify(path.includes("jsx-runtime") ? "/assets/jsx-runtime.mjs" : "/assets/react.mjs"));
  for (const [specifier, asset] of Object.entries(routes)) {
    result = result.replaceAll(JSON.stringify(specifier), JSON.stringify("/assets/" + asset))
      .replaceAll("'" + specifier + "'", JSON.stringify("/assets/" + asset));
  }
  return result;
}

const files = {
  "planner.mjs": "src/domain/planner.ts",
  "reading.mjs": "src/import/reading.ts",
  "planner-editor.mjs": "src/ui/planner-editor.tsx",
  "planner-board.mjs": "src/ui/planner-board.tsx",
};

await mkdir(cache, { recursive: true });
const dependencies = await Promise.all(Object.entries(releases).map(async ([name, url]) => [name, await download(name, url)]));
const babel = require(join(cache, "babel.cjs"));
const assets = {};
for (const [name, source] of dependencies) if (name !== "babel.cjs") assets[name] = rewriteImports(source);
for (const [name, path] of Object.entries(files)) {
  const input = await readFile(join(root, path), "utf8");
  const result = babel.transform(input, { filename: path, presets: ["typescript", ["react", { runtime: "automatic" }]], comments: false });
  assets[name] = rewriteImports(result.code);
}
assets["planner.css"] = await readFile(join(root, "src/ui/styles.css"), "utf8");
assets["bootstrap.js"] = 'import("/assets/entry.mjs").catch(error => { const root = document.getElementById("root"); root.dataset.error = error.message; root.textContent = "看板加载失败，请刷新重试。"; console.error(error); });';
assets["entry.mjs"] = [
  'import React from "/assets/react.mjs";',
  'import { createRoot } from "/assets/react-dom.mjs";',
  'import PlannerBoard from "/assets/planner-board.mjs";',
  'import { localDate } from "/assets/planner.mjs";',
  'const cloud = document.querySelector(\'meta[name="planner-cloud"]\')?.content === "yes";',
  'const publicDemo = document.querySelector(\'meta[name="planner-demo"]\')?.content === "yes";',
  'const root = document.getElementById("root");',
  'const report = error => { console.error(error); root.dataset.error = error.message; root.textContent = "看板加载失败，请刷新重试。"; };',
  'try { createRoot(root, { onUncaughtError: report }).render(React.createElement(PlannerBoard, { today: localDate(), cloud, publicDemo })); } catch (error) { report(error); }',
].join("\n");

const dist = join(root, "dist");
const version = createHash("sha256").update(JSON.stringify(assets)).digest("hex").slice(0, 12);

if (process.argv.includes("--cloud")) {
  const envText = await readFile(join(root, ".env.local"), "utf8").catch(() => "");
  const values = Object.fromEntries(envText.split(/\r?\n/)
    .filter(line => line.includes("=") && !line.trim().startsWith("#"))
    .map(line => { const at = line.indexOf("="); return [line.slice(0, at).trim(), line.slice(at + 1).trim()]; }));
  if (!values.VITE_CLOUDBASE_ENV_ID || !values.VITE_PUBLISHABLE_KEY) {
    throw new Error("私有构建需要 .env.local 里的 VITE_CLOUDBASE_ENV_ID 和 VITE_PUBLISHABLE_KEY");
  }
  const configLiteral = JSON.stringify({
    env: values.VITE_CLOUDBASE_ENV_ID,
    region: values.VITE_CLOUDBASE_REGION || "ap-shanghai",
    accessKey: values.VITE_PUBLISHABLE_KEY,
  });
  assets["entry.mjs"] = [
    'import React from "/assets/react.mjs";',
    'import { createRoot } from "/assets/react-dom.mjs";',
    'import PlannerBoard from "/assets/planner-board.mjs";',
    'import { localDate } from "/assets/planner.mjs";',
    'const sdk = globalThis.cloudbase;',
    'if (!sdk) throw new Error("CloudBase SDK 未加载");',
    'const config = ' + configLiteral + ';',
    'const app = sdk.init({ env: config.env, region: config.region, accessKey: config.accessKey });',
    'const auth = app.auth;',
    'const db = app.rdb();',
    'const owner = "xushi-shared";',
    'const unwrap = (value, key) => value && typeof value === "object" && key in value ? value[key] : value;',
    'let connecting = null;',
    'async function ensureSession() {',
    '  if (connecting) return connecting;',
    '  connecting = (async () => { const { data } = await auth.getSession(); if (data?.session) return true; const { error } = await auth.signInAnonymously(); if (error) throw new Error(error.message); return true; })();',
    '  try { return await connecting; } finally { connecting = null; }',
    '}',
    'const client = {',
    '  ready: async () => { try { return await ensureSession(); } catch { return false; } },',
    '  onChange: () => {},',
    '  getBoard: async () => { await ensureSession(); const { data, error } = await db.rpc("get_board", { p_owner: owner }); if (error) throw new Error(error.message); return unwrap(data, "get_board"); },',
    '  saveBoard: async (revision, items) => { await ensureSession(); const { data, error } = await db.rpc("save_board", { p_owner: owner, p_revision: revision, p_items: items }); if (error) throw new Error(error.message); return unwrap(data, "save_board"); },',
    '  subscribe: listener => { const timer = setInterval(() => listener(), 8000); return () => clearInterval(timer); },',
    '};',
    'const root = document.getElementById("root");',
    'const report = error => { console.error(error); root.dataset.error = error.message; root.textContent = "看板加载失败，请刷新重试。"; };',
    'try { createRoot(root, { onUncaughtError: report }).render(React.createElement(PlannerBoard, { today: localDate(), cloud: true, client })); } catch (error) { report(error); }',
  ].join("\n");
  const cloudDir = join(dist, "cloud");
  const assetDirectory = join(cloudDir, "assets", version);
  const prefix = "./assets/" + version + "/";
  await mkdir(assetDirectory, { recursive: true });
  await Promise.all(Object.entries(assets).map(([name, content]) =>
    writeFile(join(assetDirectory, name), content.replaceAll("/assets/", "./"))));
  const html = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="planner-cloud" content="yes"><title>叙时</title>',
    '<link rel="stylesheet" href="' + prefix + 'planner.css"></head>',
    '<body><div id="root"><p role="status">正在加载看板…</p></div>',
    '<script src="https://static.cloudbase.net/cloudbase-js-sdk/latest/cloudbase.full.js"></script>',
    '<script type="module" src="' + prefix + 'bootstrap.js"></script></body></html>',
  ].join("\n");
  await writeFile(join(cloudDir, "index.html"), html);
  console.log("Built private CloudBase build in dist/cloud.");
} else if (process.argv.includes("--demo")) {
  const demo = join(dist, "demo");
  const assetDirectory = join(demo, "assets", version);
  const prefix = "./assets/" + version + "/";
  await mkdir(assetDirectory, { recursive: true });
  await Promise.all(Object.entries(assets).map(([name, content]) =>
    writeFile(join(assetDirectory, name), content.replaceAll("/assets/", "./"))));
  const html = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="planner-demo" content="yes"><title>叙时</title>',
    '<link rel="stylesheet" href="' + prefix + 'planner.css"></head>',
    '<body><div id="root"><p role="status">正在加载看板…</p></div>',
    '<script type="module" src="' + prefix + 'bootstrap.js"></script></body></html>',
  ].join("\n");
  await writeFile(join(demo, "index.html"), html);
  await writeFile(join(demo, ".nojekyll"), "");
  console.log("Built public demo in dist/demo.");
} else {
  await mkdir(join(dist, "server"), { recursive: true });
  await mkdir(join(dist, ".openai"), { recursive: true });
  const worker = await readFile(join(root, "src/server/worker.mjs"), "utf8");
  const prefix = "/assets/" + version + "/";
  const versionedAssets = Object.fromEntries(Object.entries(assets).map(([name, value]) => [name, value.replaceAll("/assets/", prefix)]));
  await writeFile(join(dist, "server/index.js"), worker.replace("__PLANNER_ASSET_PREFIX__", () => JSON.stringify(prefix))
    .replace("__PLANNER_ASSETS__", () => JSON.stringify(versionedAssets)));
  await cp(join(root, ".openai/hosting.json"), join(dist, ".openai/hosting.json"));
  await cp(join(root, "deploy/sites/migrations"), join(dist, ".openai/drizzle"), { recursive: true });
  console.log("Built server and browser assets in dist.");
}
