"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarPlus, CircleAlert, FileDown, FileText, ImagePlus, Sparkles, Upload, X } from "lucide-react";
import { categories, describeTime, draftProblem, getOverlapText, itemDay, kinds, localClock, readIcs, readJson, review, timestamp, type Category, type Draft, type Item } from "../domain/planner";
import { readNotes, readScreenshot } from "../import/reading";

export type Save = (items: Item[], message: string) => Promise<boolean>;

export function Dialog({ title, onClose, children, className, closeLabel = "关闭" }: { title: string; onClose: () => void; children: ReactNode; className?: string; closeLabel?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={"planner-dialog" + (className ? " " + className : "")} onCancel={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }} aria-label={title}>
    <div className="dialog-content"><header className="dialog-title"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label={closeLabel}><X size={20} /></button></header>{children}</div>
  </dialog>;
}

export function ItemDetails({ item, close, edit, locked, onToggleLock }: { item: Item; close: () => void; edit: () => void; locked?: boolean; onToggleLock?: () => void }) {
  return <Dialog title={item.title} onClose={close}>
    <dl className="item-details">
      <div><dt>时间</dt><dd>{describeTime(item)}</dd></div>
      <div><dt>归属</dt><dd>{categories[item.category]}</dd></div>
      {item.group && <div><dt>课程或项目</dt><dd>{item.group}</dd></div>}
      {item.evidence && <div><dt>依据</dt><dd>{item.evidence}</dd></div>}
      {locked && <div><dt>时间锁定</dt><dd>已锁定：校园改期不会自动覆盖，需要改期时先在收件箱解除锁定。</dd></div>}
    </dl>
    <footer className="dialog-actions">{onToggleLock && <button type="button" className="text-button" onClick={onToggleLock}>{locked ? "解除时间锁定" : "锁定时间"}</button>}<span className="spacer"/><button className="button secondary" onClick={edit}>编辑事项</button><button className="button primary" onClick={close}>完成</button></footer>
  </Dialog>;
}

const dateTime = (date: string, time: string) => date && time ? timestamp(date, time) : undefined;

function Fields({ draft, update }: { draft: Draft; update: (draft: Draft) => void }) {
  const date = itemDay(draft) ?? "";
  const start = draft.type === "deadline" ? localClock(draft.dueAt) : localClock(draft.startAt);
  const end = localClock(draft.endAt);
  const endDate = draft.endAt ? itemDay({ ...draft, startAt: draft.endAt }) ?? date : date;
  const set = (change: Partial<Draft>) => update({ ...draft, ...change });
  const setTime = (day: string, from: string, to: string, endDay = day) => {
    const value = dateTime(day, from);
    set({ date: value ? undefined : day || undefined, startAt: draft.type === "deadline" ? undefined : value,
      endAt: draft.type === "deadline" ? undefined : dateTime(endDay, to), dueAt: draft.type === "deadline" ? value : undefined, needsReview: undefined });
  };
  return <div className="form-fields">
    <label className="form-wide">标题<input value={draft.title} onChange={e => set({ title: e.target.value })} maxLength={160} placeholder="例如：实习项目例会" /></label>
    <label>归属<select value={draft.category} onChange={e => set({ category: e.target.value as Category })}>{Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>类型<select value={draft.type} onChange={e => {
      const type = e.target.value as Draft["type"];
      set({ type, category: type === "study_task" ? "learning" : draft.category, date: date || undefined, startAt: undefined, endAt: undefined, dueAt: undefined, needsReview: undefined });
    }}>{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="form-wide">课程或项目<input value={draft.group ?? ""} onChange={e => set({ group: e.target.value || undefined })} placeholder="选填" maxLength={100} /></label>
    <label>日期<input type="date" value={date} onChange={e => setTime(e.target.value, start, end, endDate === date ? e.target.value : endDate)} /></label>
    <label>{draft.type === "deadline" ? "截止时间" : "开始时间"}<input type="time" value={start} disabled={!date} onChange={e => setTime(date, e.target.value, end, endDate)} /></label>
    {draft.type !== "deadline" && <><label>结束时间<input type="time" value={end} disabled={!date} onChange={e => setTime(date, start, e.target.value, endDate)} /></label><label>结束日期<input type="date" value={endDate} disabled={!date || !end} onChange={e => setTime(date, start, end, e.target.value || date)} /></label></>}
    {draft.type === "study_task" && <label>预计用时（分钟）<input type="number" min={1} max={1440} value={draft.durationMinutes ?? ""} onChange={e => { const duration = e.target.valueAsNumber; set({ durationMinutes: Number.isNaN(duration) ? undefined : duration }); }} /></label>}
    {draft.needsReview && <div className="form-wide warning"><CircleAlert size={17} />{draft.needsReview}<button className="text-button" onClick={() => set({ needsReview: undefined })}>确认现有信息</button></div>}
  </div>;
}

export function ItemEditor({ item, initial, records, save, close }: { item?: Item; initial: Draft; records: Item[]; save: Save; close: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [saving, pending] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [remove, setRemove] = useState(false);
  const check = review(draft, records, item?.id);
  const problem = draftProblem(draft);
  const warning = check.overlaps.length > 0 || check.kind !== "new";
  const update = (next: Draft) => { setDraft(next); confirm(false); };
  async function persist() {
    pending(true);
    const after = item ? records.map(record => record.id === item.id ? { ...draft, id: item.id, done: item.done } : record)
      : [...records, { ...draft, id: crypto.randomUUID(), done: false }];
    const ok = await save(after, item ? "安排已更新" : "安排已添加");
    pending(false); if (ok) close();
  }
  return <Dialog title={item ? "编辑安排" : initial.type === "study_task" ? "添加学习任务" : "添加安排"} onClose={close}>
    <Fields draft={draft} update={update} />
    {warning && draft.title && <div className="check-note"><CheckDetails draft={draft} decision={check}/><label className="check-label"><input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />仍然保存此安排</label></div>}
    <footer className="dialog-actions">
      {item && <button className="text-button danger" onClick={() => setRemove(true)} disabled={saving}>删除</button>}
      <span className="spacer" />
      <button className="button secondary" onClick={close}>取消</button>
      <button className="button primary" onClick={persist} disabled={!!problem || (warning && !confirmed) || saving}><CalendarPlus size={17} />保存安排</button>
    </footer>
    {remove && item && <div className="warning delete-confirm"><span>删除「{item.title}」？</span><button className="text-button" onClick={() => setRemove(false)}>取消</button><button className="text-button danger" disabled={saving} onClick={async () => { pending(true); const ok = await save(records.filter(row => row.id !== item.id), "安排已删除"); if (ok) close(); pending(false); }}>确认删除</button></div>}
  </Dialog>;
}

function CheckDetails({ draft, decision }: { draft: Draft; decision: ReturnType<typeof review> }) {
  return <div className="check-info">
    {decision.item && decision.kind === "duplicate" && <p>已存在同一事项 · {describeTime(decision.item)}</p>}
    {decision.item && (decision.kind === "possible" || decision.kind === "changed") && <p>{decision.kind === "changed" ? "来源事项有更新" : "可能是同一事项"} · 原 {describeTime(decision.item)}，新 {describeTime(draft)}</p>}
    {decision.overlaps.map(other => <p key={other.id}>与「{other.title}」撞期 · {getOverlapText(draft, other)}</p>)}
  </div>;
}

type ImportRow = { id: string; draft: Draft; choice?: "new" | "update" | "skip"; keepOverlap?: boolean };
const makeRows = (drafts: Draft[]): ImportRow[] => drafts.map(draft => ({ draft, id: crypto.randomUUID() }));
const example = '{\n  "version": 1,\n  "timezone": "Asia/Shanghai",\n  "items": [{"type": "study_task", "category": "learning", "title": "练习动态规划", "durationMinutes": 45}]\n}';

export function ImportEditor({ records, close, save, initiallyAi, cloud }: { records: Item[]; close: () => void; save: Save; initiallyAi: boolean; cloud: boolean }) {
  const [mode, setMode] = useState(initiallyAi ? "ai" : "file");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState("");
  const [image, setImage] = useState<File>();
  const [progress, setProgress] = useState<number>();
  const [available, setAvailable] = useState(false);
  const [online, setOnline] = useState(false);
  const [openRow, setOpenRow] = useState<string>();
  const files = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!cloud) return;
    void fetch("/api/extract").then(r => r.ok ? r.json() : null).then((r: { available?: boolean } | null) => setAvailable(Boolean(r?.available))).catch(() => {});
  }, [cloud]);

  const batch = useMemo(() => {
    let items = [...records];
    let selected = 0;
    const checks = rows.map(row => {
      const problem = draftProblem(row.draft);
      const decision = review(row.draft, items);
      const choice = row.choice ?? (decision.kind === "new" ? "new" : "skip");
      const valid = !problem && (!decision.overlaps.length || row.keepOverlap);
      if (choice !== "skip" && valid) {
        const target = choice === "update" ? decision.item : undefined;
        if (choice === "new" || target) {
          const item: Item = { ...row.draft, externalId: choice === "new" && decision.item?.externalId === row.draft.externalId && row.draft.externalId ? undefined : row.draft.externalId ?? target?.externalId, id: target?.id ?? row.id, done: target?.done ?? false };
          items = target ? items.map(other => other.id === target.id ? item : other) : [...items, item];
          selected++;
        }
      }
      return { row, problem, decision, choice, valid };
    });
    return { items, selected, checks };
  }, [rows, records]);

  function accept(content: string, name: string) {
    setNotice(""); setIssues([]);
    try {
      const isIcs = name.toLowerCase().endsWith(".ics") || content.trimStart().startsWith("BEGIN:VCALENDAR");
      const parsed = isIcs ? { drafts: readIcs(content), issues: [] } : readJson(content);
      setRows(previous => [...previous, ...makeRows(parsed.drafts)]); setIssues(parsed.issues);
      setNotice(`读取了 ${parsed.drafts.length} 项${name ? ` · ${name}` : ""}。`);
    } catch (error) { setIssues([error instanceof Error ? error.message : "文件读取失败。"]); }
  }
  async function importFile(file: File) {
    if (file.size > 5_000_000) { setIssues(["请选择 5 MB 以内的 ICS 或 JSON。"]); return; }
    try { accept(await file.text(), file.name); } catch { setIssues(["文件读取失败，请重新选择。"]); }
  }
  function selectImage(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8_000_000) { setIssues(["请选择 8 MB 以内的 PNG、JPEG 或 WebP。"]); return; }
    setImage(file); setIssues([]);
  }
  async function extract() {
    setBusy(true); setIssues([]); setProgress(undefined); setNotice("");
    try {
      if (online) {
        const imageData = image ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(image);
        }) : undefined;
        const response = await fetch("/api/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, image: imageData,
          drafts: rows.filter(row => row.draft.source === "ai" || row.draft.source === "image").map(row => row.draft) }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "识别失败，请重试。");
        setRows(previous => [...previous.filter(row => row.draft.source !== "ai" && row.draft.source !== "image"), ...makeRows(result.items)]);
        setNotice(result.reply);
      } else {
        const text = image ? await readScreenshot(image, setProgress) : message;
        const drafts = readNotes(text, image ? "image" : "ai");
        if (image && message.trim()) drafts.push(...readNotes(message, "ai"));
        if (!drafts.length) {
          if (image && text.trim()) setMessage(text.slice(0, 5000));
          throw new Error("没有找到明确的事项。请补写标题和日期，或添加一条手动草稿。");
        }
        setRows(previous => [...previous, ...makeRows(drafts)]);
        setNotice(`${image ? "已在浏览器识别截图" : "已提取文字中的安排"}，请核对 ${drafts.length} 条草稿。`);
      }
      setMessage(""); setImage(undefined);
    } catch (error) {
      setIssues([error instanceof Error ? error.message : "识别失败，请尝试更清晰的截图或直接输入文字。"]);
    } finally { setBusy(false); setProgress(undefined); }
  }
  function change(row: ImportRow, patch: Partial<ImportRow>) { setRows(previous => previous.map(other => other.id === row.id ? { ...other, ...patch } : other)); }
  async function commit() {
    setBusy(true);
    const ok = await save(batch.items, `已保存 ${batch.selected} 项${rows.length > batch.selected ? `，跳过 ${rows.length - batch.selected} 项` : ""}`);
    setBusy(false); if (ok) close();
  }
  return <Dialog title="导入安排" onClose={close}>
    <div className="dialog-tabs"><button className={mode === "file" ? "selected" : ""} onClick={() => setMode("file")}><FileText size={17} /> ICS / JSON</button><button className={mode === "ai" ? "selected" : ""} onClick={() => setMode("ai")}><Sparkles size={17} /> 截图与聊天</button></div>
    {mode === "file" ? <div className="input-section">
      <input ref={files} type="file" hidden accept=".ics,.json,text/calendar,application/json" onChange={e => { const file = e.target.files?.[0]; if (file) void importFile(file); e.target.value = ""; }} />
      <button className="dropzone" onClick={() => files.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) void importFile(file); }}><Upload size={24} /><strong>选择或拖入文件</strong><span>支持 Blackboard 的 .ics 文件与 JSON</span></button>
      <details className="json-details"><summary>粘贴 JSON</summary><textarea rows={4} placeholder={example} value={json} onChange={e => setJson(e.target.value)} /><div className="inline-actions"><a className="button secondary" href={`data:application/json;charset=utf-8,${encodeURIComponent(example)}`} download="日程导入示例.json"><FileDown size={17} />示例</a><button className="button secondary" disabled={!json.trim()} onClick={() => accept(json, "")}>读取 JSON</button></div></details>
    </div> : <div className="input-section ai-section" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) selectImage(file); }} onPaste={e => { const file = Array.from(e.clipboardData.files).find(file => file.type.startsWith("image/")); if (file) { e.preventDefault(); selectImage(file); } }}>
      <label>你想加入什么？<textarea rows={3} value={message} maxLength={5000} onChange={e => setMessage(e.target.value)} placeholder="例如：下周想练两次算法，每次 45 分钟。" /></label>
      {image && <div className="image-name"><ImagePlus size={17} />{image.name}<button className="icon-button" aria-label="移除截图" onClick={() => setImage(undefined)}><X size={16}/></button></div>}
      <div className="inline-actions"><label className="button secondary upload-label"><ImagePlus size={17}/>添加截图<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; if (file) selectImage(file); e.target.value = ""; }} /></label><button className="button primary" disabled={busy || (!image && !message.trim())} onClick={extract}><Sparkles size={17}/>{busy ? (progress === undefined ? "正在识别…" : `正在识别 ${progress}%`) : "生成草稿"}</button></div>
      <label className="cloud-opt">{available && <span><input type="checkbox" checked={online} onChange={e => setOnline(e.target.checked)} /> 本次允许将输入和草稿发给云端识别</span>}</label>
        <p className="small-note">{online ? "文字、图片和已有草稿会发送给 AI 识别。核对后再保存。" : "截图可拖入或粘贴。当前截图在浏览器内识别，草稿可手动修正。"}</p>
    </div>}
    {notice && <p className="small-note" role="status">{notice}</p>}
    {issues.map((issue, i) => <p className="warning" key={i} role="alert"><CircleAlert size={17}/>{issue}</p>)}
    {rows.length > 0 && <section className="review-list"><h3>导入预览 <span>{rows.length} 项</span></h3>{batch.checks.map(({ row, problem, decision, choice }) => <article key={row.id} className="review-row">
      <div className="review-heading"><div><span className={`badge ${row.draft.category}`}>{categories[row.draft.category]}</span><strong>{row.draft.title}</strong></div><button className="text-button" onClick={() => setOpenRow(openRow === row.id ? undefined : row.id)}>{openRow === row.id ? "收起" : "编辑"}</button></div>
      <p className="small-note">{describeTime(row.draft)}{row.draft.evidence && ` · 原文 ${row.draft.evidence}`}</p>
      {problem && <p className="warning">{problem}</p>}<CheckDetails draft={row.draft} decision={decision} />
      {openRow === row.id && <Fields draft={row.draft} update={draft => change(row, { draft, keepOverlap: false })} />}
      <div className="review-actions"><select aria-label={`${row.draft.title}的导入方式`} value={choice} onChange={e => change(row, { choice: e.target.value as ImportRow["choice"] })}><option value="skip">跳过</option>{decision.item && decision.kind !== "duplicate" && <option value="update">更新已有事项</option>}{decision.kind !== "duplicate" && <option value="new">新增</option>}</select>
      {decision.overlaps.length > 0 && choice !== "skip" && <label className="check-label"><input type="checkbox" checked={row.keepOverlap ?? false} onChange={e => change(row, { keepOverlap: e.target.checked })}/>确认保留重叠</label>}</div>
    </article>)}</section>}
    <footer className="dialog-actions"><span className="spacer"/><button className="button secondary" onClick={close}>关闭</button><button className="button primary" disabled={!batch.selected || busy} onClick={commit}>确认保存 {batch.selected} 项</button></footer>
  </Dialog>;
}
