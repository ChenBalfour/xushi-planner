export async function openLibrary(input: File[]): Promise<{course:string;term:string;checked:string;entries:{file:File;title:string;ref:string;date:string;page:string}[];warnings:string[]}> {
  const warn = (m: string) => warnings.push(m);
  const warnings: string[] = [];
  const fail = (m: string): never => { throw new Error(m); };
  const MAX_MANIFEST = 2 * 1024 * 1024, MAX_ITEMS = 100, MAX_TOTAL = 80 * 1024 * 1024, MAX_FILE = 12 * 1024 * 1024;
  const EXT = /\.(txt|md|csv|xlsx|pdf|pptx|docx)$/i, TOKEN = /^[A-Za-z0-9_-]{1,64}$/, HEX = /^[0-9a-f]{64}$/;
  const top = input.filter(f => !f.webkitRelativePath || f.webkitRelativePath.split('/').length === 2);
  const manifests = top.filter(f => /^sync-\d+\.json$/.test(f.name));
  if (!manifests.length) fail('未找到同步清单文件 sync-<数字>.json，请选择课程文件夹。');
  const latest = manifests.reduce((a, b) => {
    const na = BigInt(a.name.slice(5, -5)), nb = BigInt(b.name.slice(5, -5));
    return nb > na ? b : a;
  });
  if (latest.size > MAX_MANIFEST) fail('同步清单超过 2MB 限制。');
  let raw: any;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await latest.arrayBuffer())); }
  catch { fail('同步清单不是有效的 UTF-8 JSON。'); }
  if (!raw || typeof raw !== 'object') fail('同步清单格式无效。');
  const { term, course, checked_at, issues, files } = raw;
  if (typeof term !== 'string' || !TOKEN.test(term)) fail('清单中的学期标识无效。');
  if (typeof course !== 'string' || !TOKEN.test(course)) fail('清单中的课程标识无效。');
  if (typeof checked_at !== 'string' || !Number.isFinite(Date.parse(checked_at)) || checked_at.length > 64) fail('清单中的同步时间无效。');
  if (!Array.isArray(files)) fail('清单中的文件列表无效。');
  if (files.length > MAX_ITEMS) fail('清单文件数量超过 100 个限制。');
  if (Array.isArray(issues) && issues.length) warn('上次同步未完整，请检查本机同步结果。');
  let skipped = 0;
  const byName = new Map<string, File>();
  for (const f of top) if (!byName.has(f.name)) byName.set(f.name, f);
  const entries: {file:File;title:string;ref:string;date:string;page:string}[] = [];
  let total = 0;
  const safePage = (p: unknown): string => {
    if (typeof p !== 'string' || !p) return '';
    try {
      const u = new URL(p);
      if (u.protocol !== 'https:' || u.port || u.username || u.password || u.search || u.hash) return '';
      const h = u.hostname.toLowerCase();
      if (h !== 'cuhk.edu.cn' && !h.endsWith('.cuhk.edu.cn')) return '';
      return u.href;
    } catch { return ''; }
  };
  for (let i = 0; i < files.length; i++) {
    const it = files[i];
    if (!it || typeof it !== 'object') { warn(`第 ${i + 1} 项格式无效，已跳过。`); continue; }
    if ((it.stale !== false && it.stale !== undefined) || it.status === 'unverified') { skipped++; continue; }
    const { download, sha256, title, page, published } = it;
    if (typeof download !== 'string' || typeof sha256 !== 'string' || !HEX.test(sha256)) { warn(`第 ${i + 1} 项校验信息无效，已跳过。`); continue; }
    const base = download.split('/').pop() || '';
    if (!base || !base.startsWith(sha256 + ".") || base.split(".").length !== 2 || base !== download || base.includes('..') || base.includes('\\') || !EXT.test(base)) { warn(`第 ${i + 1} 项文件名不安全或类型不支持，已跳过。`); continue; }
    const file = byName.get(base);
    if (!file) { warn(`第 ${i + 1} 项本地文件缺失，已跳过。`); continue; }
    if (!file.size || file.size > MAX_FILE) { warn(`第 ${i + 1} 项文件超过 12MiB，已跳过。`); continue; }
    if (total + file.size > MAX_TOTAL) { warn(`第 ${i + 1} 项超出总大小 80MiB 限制，已跳过。`); continue; }
    total += file.size;
    let digest: string;
    try {
      const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      digest = Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    } catch { warn(`第 ${i + 1} 项读取失败，已跳过。`); continue; }
    if (digest !== sha256) { warn(`第 ${i + 1} 项 SHA-256 校验失败，已跳过。`); continue; }
    const t = typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : base;
    const d = typeof published === 'string' && /^\d{4}-\d{2}-\d{2}/.test(published) ? published.slice(0, 10) : '';
    // Same bytes can appear in two distinct source entries. Keep independent selections.
    const copy = new File([file], file.name, {type:file.type, lastModified:file.lastModified});
    entries.push({ file: copy, title: t, ref: '资料 ' + (i + 1) + ' · ' + digest.slice(0, 8), date: d, page: safePage(page) });
  }
  if (skipped) warn("有 " + skipped + " 项本次未能核实，保留原件并跳过。");
  return { course, term, checked: checked_at, entries, warnings };
}
