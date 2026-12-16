import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, CircleAlert, FileText, FolderOpen, ImagePlus, Inbox, Plus, X } from "lucide-react";
import { localFiles, type Plan } from "../domain/campus";
import { buildDemo, buildDisplayDemo, type DemoKind } from "../domain/campus-demo";
import { emptyFacts, materialDecision, personalTeam, readMaterial, resolveMaterials, slotLabel, type Facts, type Material, type Request } from "../domain/campus-resolve";
import { buildCampusChanges, CAMPUS_KEYS, clearChat, clearDraft, forgetProfile, loadChat, loadDraft, loadLedger, loadProfiles, rememberProfile, reviewDrafts, saveChat, saveDraft, saveLedger, serializeMaterials, session, setCampusLock, type ChoiceValue, type ReviewRow } from "../domain/campus-state";
import { describeTime, itemDay, type Item } from "../domain/planner";
import { openLibrary } from "../import/campus-library";
import { readScreenshot } from "../import/reading";
import { Dialog, type Save } from "./planner-editor";

const MATERIAL_LIMIT = 12;
const SUPPORTED = /\.(csv|xlsx|pdf|pptx|docx|txt|md)$/i;
const kindLabels: Record<string, string> = { new: "新增", duplicate: "已存在", possible: "疑似重复", changed: "安排有变化", revision: "要求或依据变化" };
const waitLabels: Record<string, string> = { hold: "修改中", unknown: "未标定稿", later: "稍后核实" };
type Props = { records: Item[]; save: Save; close: () => void; saved: (date: string, close: boolean) => void; cloud: boolean; today: string };
type InputFile = { file: File; title: string; ref: string };
type PublicFile = { title: string; page: string; file: File };

function unique<T>(items: T[]) { return Array.from(new Set(items)); }

function nextRefNumber(materials: Material[]) {
  return Math.max(0, ...materials.map(m => Number(m.ref.match(/^资料 (\d+)/)?.[1] || 0))) + 1;
}

function profileTeamFor(course: string, term: string, profiles: Plan[]) {
  const rows = profiles.filter(profile => profile.course && profile.term === term && profile.course.trim().toLowerCase() === course.trim().toLowerCase() && profile.team);
  const teams = unique(rows.map(profile => profile.team));
  return teams.length === 1 ? teams[0] : "";
}

function materialBadge(m: Material, decision: string) {
  if (decision === "withdrawn") return "已撤回";
  if (decision === "skip") return "已忽略";
  if (decision === "later") return "稍后核实";
  if (m.signals.status === "hold") return "修改中";
  if (m.signals.roster) return "分组表";
  if (m.signals.order || m.signals.presentation) return m.signals.status === "final" ? "已定稿" : (m.sheet ? "待确认定稿" : "已读取");
  if (m.signals.slots.length || m.signals.mondays.length) return "大纲 / 周历";
  if (m.signals.status === "final") return "已定稿";
  return "已读取";
}

function savePublicFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url; link.download = file.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function CampusSidebar({items, open, inbox}: {items: Item[]; open: (item: Item) => void; inbox: () => void}) {
  const sorted = items.filter(i => !i.done && i.category === "school" && itemDay(i))
    .sort((a,b) => (a.startAt || a.dueAt || a.date || "").localeCompare(b.startAt || b.dueAt || b.date || ""));
  const courses = [...new Set(sorted.map(i => i.group).filter(Boolean))];
  return <aside className="panel campus-side">
    <div className="section-heading"><div><Inbox size={20}/><h2>课程收件箱</h2></div></div>
    <p>核对分组和展示周，把公告与群内约定排进日历。</p>
    <button className="button primary" onClick={inbox}><Plus size={16}/>整理课程资料</button>
    <div className="campus-sub"><h3>本期安排</h3><small>{sorted.length} 项</small></div>
    {sorted.length === 0 && <p>本期还没有课程安排。可以从一份分组表或一条群消息开始。</p>}
    {sorted.slice(0,8).map(item => <button className="campus-soon" key={item.id} onClick={() => open(item)}>
      <span><small>{item.group || "学校"} · {describeTime(item)}</small><strong>{item.title}</strong></span><ChevronRight size={15}/>
    </button>)}
    {courses.length > 0 && <div className="campus-tags">{courses.map(c => <span key={c}>{c}</span>)}</div>}
  </aside>;
}

function QuestionCard({question, onAnswer, onEdition, onDefer}: {
  question: Request; onAnswer: (patch: Partial<Facts>) => void;
  onEdition: (ref: string, state: "approved" | "later") => void; onDefer: (key: string) => void;
}) {
  const [custom, setCustom] = useState("");
  const [showSlotForm, setShowSlotForm] = useState(question.kind === "slot" && !question.slots?.length);
  const [slot, setSlot] = useState({ section: "", weekday: "3", start: "", end: "" });
  const [slotError, setSlotError] = useState("");
  const text = custom.trim();
  const teamOk = /^\d{1,2}$/.test(text) && Number(text) >= 1;
  const weekOk = /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 60;
  function submitSlot() {
    if (!slot.section.trim() || !slot.start || !slot.end || slot.start >= slot.end) { setSlotError("请填写班别和有效的起止时间。"); return; }
    onAnswer({ slot: { section: slot.section.trim().toUpperCase(), weekday: slot.weekday, start: slot.start, end: slot.end, ref: "手动填写课节" } });
  }
  return <section className="campus-question" data-question={question.kind} aria-live="polite">
    <div className="campus-question-head"><CircleAlert size={18}/><div><h3>{question.title}</h3><p>{question.why}</p></div></div>
    {question.kind === "course" && <>
      <div className="campus-options">{question.options?.map(option => <button type="button" className="campus-option" key={option} onClick={() => onAnswer({ course: option })}>{option}</button>)}</div>
      <div className="campus-custom"><label>其他课程代码<input value={custom} maxLength={30} onChange={e => setCustom(e.target.value)} placeholder="例如 DEMO101" /></label><button type="button" className="button secondary" disabled={!text} onClick={() => onAnswer({ course: text.toUpperCase() })}>采用</button></div>
    </>}
    {question.kind === "team" && <>
      {!!question.options?.length && <div className="campus-options">{question.options.map(option => <button type="button" className="campus-option" key={option} onClick={() => onAnswer({ team: option })}>第 {option} 组</button>)}</div>}
      <div className="campus-custom"><label>其他组号<input inputMode="numeric" value={custom} maxLength={2} onChange={e => setCustom(e.target.value)} placeholder="例如 7" /></label><button type="button" className="button secondary" disabled={!teamOk} onClick={() => onAnswer({ team: String(Number(text)) })}>采用</button></div>
    </>}
    {question.kind === "week" && <>
      {!!question.options?.length && <div className="campus-options">{question.options.map(option => <button type="button" className="campus-option" key={option} onClick={() => onAnswer({ week: option })}>第 {option} 周</button>)}</div>}
      <div className="campus-custom"><label>其他周次<input inputMode="numeric" value={custom} maxLength={2} onChange={e => setCustom(e.target.value)} placeholder="1–60" /></label><button type="button" className="button secondary" disabled={!weekOk} onClick={() => onAnswer({ week: String(Number(text)) })}>采用</button></div>
    </>}
    {question.kind === "slot" && <>
      {!!question.slots?.length && <div className="campus-options">{question.slots.map(option => <button type="button" className="campus-option campus-slot-option" key={slotLabel(option)} onClick={() => onAnswer({ slot: option })}><strong>{slotLabel(option)}</strong><small>{option.ref}</small></button>)}</div>}
      {!!question.slots?.length && !showSlotForm && <button type="button" className="text-button" onClick={() => setShowSlotForm(true)}>都不对，手动填写课节</button>}
      {showSlotForm && <div className="campus-slot-form">
        <label>班别<input aria-label="班别" value={slot.section} maxLength={8} onChange={e => setSlot({ ...slot, section: e.target.value })} placeholder="T02" /></label>
        <label>课节星期<select aria-label="课节星期" value={slot.weekday} onChange={e => setSlot({ ...slot, weekday: e.target.value })}>{["一","二","三","四","五","六","日"].map((day, index) => <option key={day} value={String(index + 1)}>周{day}</option>)}</select></label>
        <label>课节开始<input aria-label="课节开始" type="time" value={slot.start} onChange={e => setSlot({ ...slot, start: e.target.value })} /></label>
        <label>课节结束<input aria-label="课节结束" type="time" value={slot.end} onChange={e => setSlot({ ...slot, end: e.target.value })} /></label>
        {slotError && <p className="warning form-wide">{slotError}</p>}
        <button type="button" className="button secondary" onClick={submitSlot}>使用这个课节</button>
      </div>}
    </>}
    {question.kind === "date" && <div className="campus-custom"><label>实际展示日期<input type="date" onChange={e => { if (e.target.value) onAnswer({ actualDay: e.target.value }); }} /></label></div>}
    {question.kind === "sent" && <div className="campus-custom"><label>消息发送日期<input type="date" onChange={e => { if (e.target.value) onAnswer({ sent: e.target.value }); }} /></label></div>}
    {question.kind === "edition" && <>
      <div className="campus-options">
        <button type="button" className="campus-option" onClick={() => onEdition(question.source!.ref, "approved")}>老师已确认</button>
        <button type="button" className="campus-option" onClick={() => onEdition(question.source!.ref, "later")}>仍在修改</button>
        <button type="button" className="campus-option" onClick={() => onEdition(question.source!.ref, "later")}>不清楚，先搁置</button>
      </div>
      <p className="small-note">定稿前不会用这份表排期；也可以先「稍后再说」，继续处理其他确定的事项。</p>
    </>}
    <div className="campus-question-foot"><button type="button" className="text-button" onClick={() => onDefer(question.key)}>稍后再说</button></div>
  </section>;
}

export function CampusInbox({ records, save, close, saved, cloud, today }: Props) {
  const local = localFiles();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [answers, setAnswers] = useState<Facts>(emptyFacts);
  const [folder, setFolder] = useState<{ course: string; term: string }>();
  const [demo, setDemo] = useState<{ kind: DemoKind; week: number } | null>(null);
  const [student, setStudent] = useState("");
  const [name, setName] = useState("");
  const [chat, setChat] = useState("");
  const [info, setInfo] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Record<string, ChoiceValue>>({});
  const [ledger, setLedger] = useState(() => loadLedger());
  const [profiles, setProfiles] = useState<Plan[]>(() => cloud ? [] : loadProfiles());
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof openLibrary>>>();
  const [pickedRefs, setPickedRefs] = useState<string[]>([]);
  const [publicFiles, setPublicFiles] = useState<PublicFile[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const demoSnap = loadDraft(CAMPUS_KEYS.demo, session());
    const snap = demoSnap || loadDraft(CAMPUS_KEYS.draft);
    const savedChat = loadChat();
    if (snap) {
      setMaterials(snap.materials as Material[]);
      setAnswers(snap.answers);
      setFolder(snap.folder);
      if (snap.demo) {
        const [kind, weekText] = snap.demo.split(":");
        if (kind === "display" || kind === "exam" || kind === "unknown") setDemo({ kind, week: Number(weekText) || 11 });
      }
      setInfo("已恢复上次未完成的整理；原始文件未保留，需要重读时请重新添加。");
    }
    if (savedChat.chat) setChat(savedChat.chat);
    if (!snap?.answers.sent && savedChat.sent) setAnswers(prev => ({ ...prev, sent: savedChat.sent }));
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const snapshot = { materials: serializeMaterials(materials), answers, folder, demo: demo ? demo.kind + ":" + demo.week : undefined };
    if (demo) saveDraft(CAMPUS_KEYS.demo, snapshot, session());
    else { saveDraft(CAMPUS_KEYS.draft, snapshot); clearDraft(CAMPUS_KEYS.demo, session()); }
    saveChat(chat, answers.sent || "", session());
  }, [hydrated, materials, answers, folder, demo, chat]);

  const resolution = useMemo(() => resolveMaterials(materials, chat, answers, folder, cloud ? [] : profiles), [materials, chat, answers, folder, profiles, cloud]);
  const rows = useMemo(() => reviewDrafts(resolution.result.drafts, records, ledger, today), [resolution.result.drafts, records, ledger, today]);
  const plan = resolution.plan;
  const selectedRows = rows.filter(row => {
    const key = row.draft.externalId;
    const choice = key ? choices[key] : undefined;
    return !!key && !!choice && choice !== "skip" && row.options.some(option => option.value === choice);
  });
  const selectedCount = selectedRows.length;
  const actionableRows = rows.filter(row => row.kind !== "duplicate");
  const existingRows = rows.filter(row => row.kind === "duplicate");
  const activeKinds = new Set<string>([resolution.question?.kind, ...resolution.deferred.map(q => q.kind)].filter(Boolean) as string[]);
  const pendingPre = resolution.orderHeld || ["edition", "team", "week", "date", "slot"].some(kind => activeKinds.has(kind));
  const seenWarnings = new Set<string>();
  const visibleWarnings = resolution.result.warnings.filter(message => {
    if (seenWarnings.has(message)) return false;
    seenWarnings.add(message);
    if (pendingPre && /^(请确认本次分组和课节班别|请填写教学周|请确认课节起止时间|组内相对截止需要先确定展示日期)/.test(message)) return false;
    if (activeKinds.has("sent") && message.includes("请补消息发送日期")) return false;
    return true;
  });
  const profilesMatch = profiles.some(profile => profile.course === plan.course && profile.term === plan.term && profile.assignment === plan.assignment);
  const factChips = [
    plan.course && plan.course !== "未命名课程" ? plan.course : "",
    plan.term, plan.assignment,
    plan.team ? "第 " + plan.team + " 组" : "",
    plan.slot ? slotLabel(plan.slot) : "",
    plan.actualDay ? "展示 " + plan.actualDay : plan.week ? "第 " + plan.week + " 周" : "",
    !plan.actualDay && plan.firstMonday ? "首周 " + plan.firstMonday : "",
  ].filter(Boolean);
  const hasInput = materials.length > 0 || chat.trim().length > 0;
  const restored = !demo && materials.some(material => !material.file);
  const waitHeading = resolution.deferred.length && resolution.waiting.length ? "待处理" : resolution.deferred.length ? "稍后再答" : "等待定稿";

  function answerQuestion(patch: Partial<Facts>) {
    setAnswers(prev => ({ ...prev, ...patch }));
    setInfo("");
  }
  function deferQuestion(key: string) {
    setAnswers(prev => ({ ...prev, deferred: { ...prev.deferred, [key]: true } }));
    setInfo("这个问题先放在等待区；其他确定的事项可以继续处理。");
  }
  function resumeQuestion(key: string) {
    setAnswers(prev => { const deferred = { ...prev.deferred }; delete deferred[key]; return { ...prev, deferred }; });
    setInfo("");
  }
  function decideMaterial(ref: string, state: "approved" | "skip" | "later" | undefined) {
    setAnswers(prev => {
      const nextState = { ...prev.state };
      if (state) nextState[ref] = state; else delete nextState[ref];
      const deferred = { ...prev.deferred };
      delete deferred["edition:" + ref];
      return { ...prev, state: nextState, deferred };
    });
    setInfo(state === "approved" ? "已按定稿采用这份资料。" : state === "skip" ? "已忽略这份资料。" : state === "later" ? "这份资料留在等待区。" : "已恢复待确认状态。");
  }
  function editionDecision(ref: string, state: "approved" | "later") {
    decideMaterial(ref, state);
  }
  function restoreMaterial(ref: string) { decideMaterial(ref, undefined); }
  function toggleRowLock(row: ReviewRow) {
    const item = row.item;
    if (!item?.externalId) return;
    const next = setCampusLock(ledger, item, !row.locked);
    setLedger(next); saveLedger(next);
    setChoices(prev => { const copy = { ...prev }; delete copy[item.externalId!]; return copy; });
    setInfo(row.locked ? "已解除时间锁定。" : "已锁定当前时间；改期不会自动覆盖，需要先解除。");
  }
  function choose(key: string, value: string) {
    setChoices(prev => { const next = { ...prev }; if (value) next[key] = value as ChoiceValue; else delete next[key]; return next; });
  }
  function setOverride(key: "term" | "course" | "task" | "team" | "week" | "firstMonday" | "actualDay", value: string) {
    setAnswers(prev => { const next = { ...prev }; if (value === "") delete next[key]; else next[key] = value; return next; });
    setInfo("");
  }
  function clearOverrides() {
    setAnswers(prev => ({ state: prev.state, deferred: prev.deferred, ...(prev.sent ? { sent: prev.sent } : {}), ...(prev.note ? { note: prev.note } : {}) }));
    setChoices({});
    setInfo("已清除手动修正，恢复按资料自动推导；补充要求和发送日期保留。");
  }
  function forgetCurrentProfile() {
    setProfiles(forgetProfile(plan));
    setInfo("已忘记本机保存的课节与组号。");
  }
  function setSent(value: string) {
    setAnswers(prev => { const next = { ...prev }; if (value) next.sent = value; else delete next.sent; return next; });
    setInfo("");
  }
  function setNote(value: string) {
    setAnswers(prev => { const next = { ...prev }; if (value) next.note = value; else delete next.note; return next; });
    setInfo("");
  }

  function loadDemo(kind: DemoKind, week = 11) {
    if (busy) return;
    const bundle = buildDemo(kind, week);
    setMaterials(bundle.materials);
    setAnswers({ ...emptyFacts(), sent: bundle.sent });
    setFolder(bundle.folder);
    setDemo({ kind, week });
    setChat(bundle.message);
    setStudent(""); setName(""); setChoices({}); setLibrary(undefined); setPickedRefs([]); setPublicFiles([]); setIssues([]);
    setInfo(kind === "display" ? "已填入虚构资料：先选课节，再确认展示与交稿。" : kind === "unknown" ? "已填入未标定稿的排期表：先确认是否定稿，再决定是否采用。" : "已填入完整考试通知：无需提问，直接预览。");
  }
  function rescheduleDemo() {
    if (busy || demo?.kind !== "display") return;
    const bundle = buildDisplayDemo(12);
    const keepSlot = answers.slot;
    setMaterials(bundle.materials);
    setFolder(bundle.folder);
    setDemo({ kind: "display", week: 12 });
    setChat(bundle.message);
    setAnswers({ ...emptyFacts(), sent: bundle.sent, ...(keepSlot ? { slot: keepSlot } : {}) });
    setChoices({}); setLibrary(undefined); setPickedRefs([]); setIssues([]);
    setInfo("已把示例展示改到第 12 周。已保存的展示和组内交稿会一起重算，固定组会保持不变。");
  }
  function clearAll() {
    if (busy) return;
    setMaterials([]); setAnswers(emptyFacts()); setFolder(undefined); setDemo(null); setChat("");
    setStudent(""); setName(""); setChoices({}); setLibrary(undefined); setPickedRefs([]); setPublicFiles([]); setIssues([]);
    setInfo("已清空本轮资料；日历和本机记忆不受影响。");
    clearDraft(CAMPUS_KEYS.draft); clearDraft(CAMPUS_KEYS.demo, session()); clearChat();
  }

  async function readInputs(inputs: InputFile[], base: Material[], opts: { team?: string; chat?: string }) {
    if (busy || !inputs.length) return;
    if (inputs.length + base.length > MATERIAL_LIMIT) { setIssues(["本轮资料合计最多 " + MATERIAL_LIMIT + " 份，请先移除不需要的资料。"]); return; }
    setBusy(true); setIssues([]); setInfo("正在读取资料…");
    const problems: string[] = [];
    const chatText = opts.chat ?? chat;
    const initialTeam = (opts.team ?? answers.team ?? personalTeam(chatText)).trim();
    try {
      const first: { input: InputFile; material: Material }[] = [];
      for (const input of inputs) {
        try { first.push({ input, material: await readMaterial(input.file, input.title, input.ref, student, name, initialTeam) }); }
        catch (error) { problems.push(input.title + "：" + (error instanceof Error ? error.message : "读取失败")); }
      }
      const groups = unique(first.flatMap(pair => pair.material.groups.map(group => group.value)));
      const supplied = personalTeam(chatText);
      let team = initialTeam;
      if (supplied && (!groups.length || groups.every(value => value === supplied))) team = supplied;
      else if (groups.length === 1) team = groups[0];
      const result: Material[] = [];
      for (const pair of first) {
        let material = pair.material;
        if (team && (material.signals.order || material.signals.presentation) && (material.forTeam !== team || !material.weeks.length)) {
          try { material = await readMaterial(pair.input.file, pair.input.title, pair.input.ref, student, name, team); } catch { /* keep the first pass */ }
        }
        result.push(material);
      }
      setMaterials([...base, ...result]);
      setIssues(problems);
      setInfo(result.length ? "已读取 " + result.length + " 份资料" + (problems.length ? "，" + problems.length + " 份未读取" : "") + "。" : "没有读取到资料，请检查文件。");
    } finally { setBusy(false); }
  }

  async function addFiles(files: File[]) {
    if (!local || busy || !files.length) return;
    const supported = files.filter(file => SUPPORTED.test(file.name));
    if (!supported.length) { setIssues(["支持的资料类型：CSV、XLSX、PDF、DOCX、PPTX、TXT、Markdown。"]); return; }
    const wasDemo = Boolean(demo);
    const baseMaterials = wasDemo ? [] : materials;
    if (baseMaterials.length + supported.length > MATERIAL_LIMIT) { setIssues(["本轮资料合计最多 " + MATERIAL_LIMIT + " 份，请先移除不需要的资料。"]); return; }
    const baseChat = wasDemo ? "" : chat;
    if (wasDemo) { setMaterials([]); setAnswers(emptyFacts()); setFolder(undefined); setChat(""); setDemo(null); setPublicFiles([]); }
    setDemo(null); setLibrary(undefined); setPickedRefs([]);
    const start = nextRefNumber(baseMaterials);
    const inputs = supported.map((file, index) => ({ file, title: file.name, ref: "资料 " + (start + index) }));
    await readInputs(inputs, baseMaterials, { team: wasDemo ? "" : (answers.team?.trim() || personalTeam(baseChat) || (folder ? profileTeamFor(folder.course, folder.term, profiles) : "")), chat: baseChat });
  }

  async function openFolder(files: File[]) {
    if (!local || busy || !files.length) return;
    setBusy(true); setIssues([]); setInfo("正在核对课程文件夹…");
    let lib: Awaited<ReturnType<typeof openLibrary>>;
    try { lib = await openLibrary(files); }
    catch (error) { setBusy(false); setInfo(error instanceof Error ? error.message : "无法读取同步清单。"); return; }
    setBusy(false);
    const wasDemo = Boolean(demo);
    const baseChat = wasDemo ? "" : chat;
    setMaterials([]); setChoices({}); setLibrary(undefined); setPickedRefs([]); setPublicFiles([]); setDemo(null);
    setFolder({ course: lib.course, term: lib.term });
    if (wasDemo) { setChat(""); setAnswers(emptyFacts()); }
    else setAnswers(prev => ({ state: {}, deferred: {}, ...(prev.sent ? { sent: prev.sent } : {}) }));
    if (lib.entries.length > MATERIAL_LIMIT) { setLibrary(lib); setInfo("课程文件夹有 " + lib.entries.length + " 份资料；请先选本次要读取的，最多 12 份。"); return; }
    if (!lib.entries.length) { setInfo("课程文件夹里没有可读取的资料。"); return; }
    await readInputs(lib.entries.map(entry => ({ file: entry.file, title: entry.title, ref: entry.ref })), [], { team: personalTeam(baseChat) || profileTeamFor(lib.course, lib.term, profiles), chat: baseChat });
  }

  async function readPicked() {
    if (!library || busy) return;
    const entries = library.entries.filter(entry => pickedRefs.includes(entry.ref));
    if (!entries.length) return;
    if (entries.length > MATERIAL_LIMIT) { setInfo("一次最多读取 12 份资料。"); return; }
    setLibrary(undefined); setPickedRefs([]);
    await readInputs(entries.map(entry => ({ file: entry.file, title: entry.title, ref: entry.ref })), [], { team: personalTeam(chat) || profileTeamFor(library.course, library.term, profiles), chat });
  }

  async function syncPublic(attachments: boolean) {
    if (!local || busy) return;
    setBusy(true); setIssues([]); setInfo("正在读取研究生院公开通知…");
    try {
      const response = await fetch("/xushi-local/notices", { method: "POST", credentials: "omit", headers: { "X-Xushi-Request": "1", "X-Attachments": attachments ? "1" : "0" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "暂时无法更新公告。");
      if (!data.files?.length) throw new Error("未取得公告，请直接查看研究生院官网。");
      const rows = data.files.map((row: { title: string; page: string; data: string; suffix: string }, index: number) => {
        const bytes = Uint8Array.from(atob(row.data), char => char.charCodeAt(0));
        const label = row.title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 90);
        const name = "GS-" + (index + 1) + "-" + label + (label.toLowerCase().endsWith(row.suffix) ? "" : row.suffix);
        return { title: row.title, page: row.page, file: new File([bytes], name, { type: "application/octet-stream" }) };
      });
      setPublicFiles(rows);
      setInfo(data.issues.length ? "部分材料未取得，请在官网核对。" : "已读取公开资料；选择需要的材料后再整理。");
    } catch (error) { setInfo(error instanceof Error ? error.message : "无法更新通知，请查看官网。"); }
    finally { setBusy(false); }
  }

  async function addPublicFile(entry: PublicFile, index: number) {
    if (!local || busy) return;
    const id = entry.page.match(/article\/([0-9]+)/)?.[1] || String(index + 1);
    const ref = "研究生院通知 " + id;
    if (materials.some(material => material.ref === ref)) { setInfo("这份通知已经在本轮资料里。"); return; }
    const wasDemo = Boolean(demo);
    const baseMaterials = wasDemo ? [] : materials;
    if (baseMaterials.length >= MATERIAL_LIMIT) { setIssues(["本轮资料最多 " + MATERIAL_LIMIT + " 份，请先移除不需要的资料。"]); return; }
    const baseChat = wasDemo ? "" : chat;
    if (wasDemo) { setMaterials([]); setAnswers(emptyFacts()); setFolder(undefined); setChat(""); setDemo(null); setPublicFiles([]); }
    setDemo(null); setLibrary(undefined); setPickedRefs([]);
    await readInputs([{ file: entry.file, title: entry.title, ref }], baseMaterials, { team: wasDemo ? "" : (answers.team?.trim() || personalTeam(baseChat) || (folder ? profileTeamFor(folder.course, folder.term, profiles) : "")), chat: baseChat });
  }

  async function screenshot(file?: File) {
    if (!file || busy) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8_000_000) { setInfo("请选择 8 MB 内的 PNG、JPG 或 WebP。"); return; }
    setBusy(true); setIssues([]); setInfo("正在本机识别图片，请稍候…");
    try {
      const text = await readScreenshot(file, () => {});
      setChat(prev => [prev, text].filter(Boolean).join("\n").slice(0, 5000));
      setInfo("请校正识别结果，尤其是日期和时间。");
    } catch { setInfo("未能识别，请粘贴消息文字。"); }
    finally { setBusy(false); }
  }

  async function commit() {
    if (busy || !selectedCount) return;
    const change = buildCampusChanges(rows, records, choices, ledger);
    if (!change.selected) { setInfo("请先选择要加入日历的事项。"); return; }
    setBusy(true);
    const ok = await save(change.items, "已确认 " + change.selected + " 项校园安排");
    if (!ok) { setBusy(false); setInfo("暂未写入。请重新核对并选择，当前资料已保留。"); return; }
    setLedger(change.ledger); saveLedger(change.ledger);
    if (!cloud && !demo && plan.course !== "未命名课程" && plan.assignment) setProfiles(rememberProfile(plan));
    const dates = selectedRows.map(row => itemDay(row.draft)).filter((date): date is string => Boolean(date)).sort();
    const anchor = dates[0] || today;
    setChoices({});
    const stillPending = Boolean(resolution.question || resolution.deferred.length || resolution.waiting.length || resolution.orderHeld);
    setInfo("已保存 " + change.selected + " 项。" + (stillPending ? "仍有待确认或等待定稿的事项。" : ""));
    setBusy(false);
    saved(anchor, !demo && !stillPending);
  }

  function renderRow(row: ReviewRow) {
    const key = row.draft.externalId || "";
    const item = row.item;
    const existing = row.kind === "duplicate";
    const sameTime = Boolean(item && describeTime(item) === describeTime(row.draft));
    return <article key={key} className={"review-row campus-row " + (existing ? "is-existing" : "")} data-kind={row.kind}>
      <div className="review-heading campus-row-head">
        <div className="campus-row-title"><span className={"campus-chip kind-" + row.kind}>{kindLabels[row.kind]}</span>{row.linked && <span className="campus-chip neutral">{row.linked === "presentation" ? "展示" : "组内交稿"}</span>}<strong>{row.draft.title}</strong></div>
        <div className="campus-row-flags">
          {row.locked && <span className="campus-chip locked">已锁定</span>}
          {row.handEdited && <span className="campus-chip edited">已手改</span>}
          {row.done && <span className="campus-chip neutral">已完成</span>}
          {row.past && <span className="campus-chip past">已过去</span>}
          {item && <button type="button" className="text-button campus-lock" onClick={() => toggleRowLock(row)} disabled={busy}>{row.locked ? "解除锁定" : "锁定时间"}</button>}
        </div>
      </div>
      {item && item.title !== row.draft.title && <p className="small-note">日历里已有一项「{item.title}」。</p>}
      {item && !existing ? <p className="campus-compare"><span>上次</span><strong>{describeTime(item)}</strong><span>本次</span><strong>{describeTime(row.draft)}</strong>{sameTime && <em>时间未变</em>}</p> : <p className="campus-time">{describeTime(row.draft)}</p>}
      {row.draft.evidence && <p className="small-note">依据：{row.draft.evidence}</p>}
      {item?.evidence && item.evidence !== row.draft.evidence && <p className="small-note">原依据：{item.evidence}</p>}
      {row.overlaps.length > 0 && <p className="warning"><CircleAlert size={15}/>和 {row.overlaps.map(other => other.title).join("、")} 时间重叠</p>}
      {row.locked && <p className="small-note">已锁定当前时间；要跟随新安排需先解除锁定，否则可选择保留原时间。</p>}
      {row.handEdited && <p className="small-note">你在日历中改过这项的时间；选择更新会覆盖手改时间，选择保留原时间可保住。</p>}
      {row.done && <p className="small-note">这项已完成；更新会保留完成状态。</p>}
      {row.past && <p className="small-note">原时间已经过去；如仍要更新，请确认是否还需要这条安排。</p>}
      {!existing && row.options.length > 0 && <select aria-label={row.draft.title + "的处理方式"} value={choices[key] || ""} disabled={busy} onChange={e => choose(key, e.target.value)}>
        {row.options.map(option => <option key={option.value} value={option.value === "skip" ? "" : option.value}>{option.label}</option>)}
      </select>}
    </article>;
  }

  return <Dialog title="课程收件箱" close={() => { if (!busy) close(); }} className="campus-dialog" closeLabel="关闭收件箱">
    <div className="campus-lead"><p>先放资料。课程、班别和日期从材料里找；只有答案会改变安排时才问。</p><span className="campus-stamp">本机资料不离开本机</span></div>
    {demo?.kind === "display" && <div className="campus-demo-bar">
      <span>虚构示例 · 改期对照</span>
      <button type="button" className="text-button" disabled={busy || demo.week === 12} onClick={rescheduleDemo}>示例：把展示改到第 12 周</button>
      <button type="button" className="text-button" disabled={busy || demo.week === 11} onClick={() => loadDemo("display")}>重载第 11 周示例</button>
    </div>}
    <section className="campus-panel">
      <div className="campus-panel-head"><h3>本轮资料</h3><span>{materials.length} / {MATERIAL_LIMIT}</span></div>
      <div className="campus-add">
        {local && <label className="button secondary upload-label"><Plus size={16}/>添加课程文件<input type="file" multiple accept=".xlsx,.csv,.pdf,.docx,.pptx,.txt,.md" disabled={busy} onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ""; void addFiles(files); }} /></label>}
        {local && <label className="text-button campus-folder-label"><FolderOpen size={16}/>打开已同步课程文件夹<input hidden type="file" multiple disabled={busy} ref={el => { el?.setAttribute("webkitdirectory", ""); }} onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ""; void openFolder(files); }} /></label>}
        <button type="button" className="text-button" disabled={busy} onClick={() => loadDemo("display")}>虚构示例：展示与交稿</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => loadDemo("exam")}>虚构示例：考试通知</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => loadDemo("unknown")}>虚构示例：未定稿排期</button>
      </div>
      {!local && <p className="small-note">网页版可用虚构示例和手填；读取文件夹、Excel、PDF 或同步课程请使用本机文件版。</p>}
      {local && <div className="form-fields campus-identity"><label>学号（仅匹配名单）<input autoComplete="off" value={student} maxLength={50} onChange={e => setStudent(e.target.value)} /></label><label>姓名（无学号时）<input autoComplete="off" value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label></div>}
      {local && <p className="small-note">学号、姓名和原件只在本机匹配，不写入日程、不同步。打开课程文件夹或添加名单前先填写身份；改了身份请移除资料后重读。</p>}
      {local && <details className="campus-public">
        <summary>从研究生院官网读取公开通知</summary>
        <p className="small-note">由本机直连学校网站，只读取公开通知；附件合计最多 8 份、20 MB。先看原文，再选择是否用作本次材料。</p>
        <div className="inline-actions campus-public-actions">
          <button type="button" className="text-button" disabled={busy} onClick={() => void syncPublic(false)}>读取最近两篇正文</button>
          <button type="button" className="text-button" disabled={busy} onClick={() => void syncPublic(true)}>读取最新一篇及附件</button>
          <a href="https://gs.cuhk.edu.cn/taxonomy/term/160" target="_blank" rel="noreferrer">通知栏目 ↗</a>
        </div>
        {publicFiles.map((entry, index) => <article key={index}>
          <strong>{entry.title}</strong>
          <div className="inline-actions">
            <small>{Math.ceil(entry.file.size / 1024)} KB</small>
            <a href={entry.page} target="_blank" rel="noreferrer">原文 ↗</a>
            <button type="button" className="text-button" onClick={() => savePublicFile(entry.file)}>下载</button>
            {SUPPORTED.test(entry.file.name) ? <button type="button" className="text-button" disabled={busy} onClick={() => void addPublicFile(entry, index)}>用作本次材料</button> : <small>附件格式需手动核对</small>}
          </div>
        </article>)}
      </details>}
      {library && library.entries.length > MATERIAL_LIMIT && <div className="campus-pick">
        <p className="small-note">{library.course} · 共 {library.entries.length} 份资料，先选本次要读取的（最多 12 份）。</p>
        {library.entries.map(entry => <label key={entry.ref}><input type="checkbox" checked={pickedRefs.includes(entry.ref)} onChange={e => setPickedRefs(prev => e.target.checked ? [...prev, entry.ref] : prev.filter(ref => ref !== entry.ref))} /><span>{entry.title}<small>{entry.ref}</small></span></label>)}
        <button type="button" className="button secondary" disabled={!pickedRefs.length || pickedRefs.length > MATERIAL_LIMIT || busy} onClick={() => void readPicked()}>读取选中的 {pickedRefs.length} 份</button>
      </div>}
      {materials.length > 0 && <ul className="campus-materials">
        {materials.map(material => {
          const decision = materialDecision(material, answers);
          return <li key={material.ref}>
            <span className="campus-material-icon"><FileText size={15}/></span>
            <div className="campus-material-main"><strong>{material.title}</strong><small>{material.ref}{material.file ? "" : " · 摘要"}</small></div>
            <span className={"campus-chip " + decision}>{materialBadge(material, decision)}</span>
            <button type="button" className="icon-button" aria-label={"移除 " + material.title} disabled={busy} onClick={() => { if (!busy) { setMaterials(prev => prev.filter(m => m.ref !== material.ref)); setInfo("已移除资料。"); } }}><X size={15}/></button>
            {material.warnings.length > 0 && <p className="campus-material-warn">{material.warnings.slice(0, 2).join("；")}</p>}
          </li>;
        })}
      </ul>}
      {restored && <p className="small-note">已恢复上次资料摘要；原始文件没有保留，需要重新读取时请重新添加。</p>}
      {issues.length > 0 && <div className="campus-issues">{issues.map((issue, index) => <p className="warning" key={index}><CircleAlert size={16}/>{issue}</p>)}</div>}
      {!hasInput && !busy && <p className="campus-empty">从课程文件、同步文件夹或虚构示例开始；只有一条群消息也可以直接贴到下面。</p>}
    </section>
    <section className="campus-panel">
      <div className="campus-panel-head"><h3>群消息或通知</h3><span>可选 · 原文只留在本次会话</span></div>
      <div className="form-fields">
        <label>消息发送日期<input type="date" value={answers.sent || ""} disabled={busy} onChange={e => setSent(e.target.value)} /></label>
        <label>识别截图（本机处理）<span className="campus-file-row"><ImagePlus size={15}/><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; void screenshot(file); }} /></span></label>
        <label className="form-wide">消息内容（一行一件事）<textarea rows={3} maxLength={5000} value={chat} disabled={busy} placeholder={"Pre 前一天晚上八点交 PPT\n明晚 19:00-20:00 组会"} onChange={e => { setChat(e.target.value); setInfo(""); }} /></label>
        <label className="form-wide">补充要求（可选，仅填可同步的简短说明）<input value={answers.note ?? ""} maxLength={60} disabled={busy} placeholder="例如 另交一份讲稿" onChange={e => setNote(e.target.value)} /></label>
      </div>
      <p className="small-note">「明天」「下周」等相对日期按原始发送日计算；没有发送日期时会先问，不按今天猜。</p>
    </section>
    {hasInput && <div className="campus-facts" aria-label="当前整理"><span>当前整理</span>{factChips.length ? factChips.map(chip => <strong key={chip}>{chip}</strong>) : <small>等待更多资料</small>}</div>}
    {resolution.question && <QuestionCard key={resolution.question.key} question={resolution.question} onAnswer={answerQuestion} onEdition={editionDecision} onDefer={deferQuestion} />}
    {visibleWarnings.length > 0 && <div className="campus-warnings">{visibleWarnings.map((message, index) => <p className="warning" key={index}><CircleAlert size={16}/>{message}</p>)}</div>}
    {hasInput && !busy && !rows.length && !resolution.question && !resolution.waiting.length && !resolution.deferred.length && !resolution.ignored.length && <p className="campus-empty campus-noresult">还没有可加入日历的安排。可以补充资料、查看下方材料，或在「补充或修正信息」里调整。</p>}
    {(actionableRows.length > 0 || existingRows.length > 0) && <section className="review-list campus-review">
      {actionableRows.length > 0 && <>
        <h3>可加入日历 <span>{actionableRows.length} 项</span></h3>
        <p className="small-note">默认不写入；逐条选择处理方式。已锁定、手改、已完成或已过去的事项会单独标记。</p>
        {actionableRows.map(renderRow)}
      </>}
      {existingRows.length > 0 && <div className="campus-existing">
        <h3>已在日历中 <span>{existingRows.length} 项</span></h3>
        <p className="small-note">这些安排已经存在；可以锁定时间，避免后续改期自动覆盖。</p>
        {existingRows.map(renderRow)}
      </div>}
    </section>}
    {(resolution.deferred.length > 0 || resolution.waiting.length > 0) && <section className="campus-panel campus-waiting">
      <div className="campus-panel-head"><h3>{waitHeading}</h3><span>{resolution.deferred.length + resolution.waiting.length} 项</span></div>
      <p className="small-note">这些事项先不进入日历，不影响上方已经确定的内容。核实后再处理。</p>
      {resolution.deferred.map(question => <article key={question.key} className="campus-wait-card">
        <div className="campus-wait-head"><span className="campus-chip neutral">待回答</span><strong>{question.title}</strong></div>
        <p className="small-note">{question.why}</p>
        <div className="inline-actions"><button type="button" className="text-button" disabled={busy} onClick={() => resumeQuestion(question.key)}>继续回答</button></div>
      </article>)}
      {resolution.waiting.map(entry => <article key={entry.ref} className="campus-wait-card">
        <div className="campus-wait-head"><span className={"campus-chip wait-" + entry.kind}>{waitLabels[entry.kind] || "待确认"}</span><strong>{entry.title}</strong></div>
        <p className="small-note">{entry.detail}</p>
        {entry.candidates.length > 0 && <p className="small-note">材料中的候选：{entry.candidates.join("、")}</p>}
        <div className="inline-actions">
          <button type="button" className="text-button" disabled={busy} onClick={() => decideMaterial(entry.ref, "approved")}>核实为定稿并采用</button>
          {entry.kind === "later" && <button type="button" className="text-button" disabled={busy} onClick={() => decideMaterial(entry.ref, undefined)}>继续核实</button>}
          <button type="button" className="text-button danger" disabled={busy} onClick={() => decideMaterial(entry.ref, "skip")}>忽略</button>
        </div>
      </article>)}
    </section>}
    {resolution.ignored.length > 0 && <details className="campus-ignored">
      <summary>已排除 {resolution.ignored.length} 份资料（其他课程、已撤回或已忽略）</summary>
      {resolution.ignored.map(entry => <div key={entry.ref} className="campus-ignored-row"><span><strong>{entry.title}</strong><small>{entry.detail}</small></span>{entry.kind === "ignored" && <button type="button" className="text-button" disabled={busy} onClick={() => restoreMaterial(entry.ref)}>恢复</button>}</div>)}
    </details>}
    <details className="campus-manual">
      <summary>补充或修正信息（可选）</summary>
      <p className="small-note">留空时按资料自动推导；填写后优先使用。这里不保存学号、姓名、消息原文或原件。</p>
      <div className="form-fields">
        <label>学期<input value={answers.term ?? ""} placeholder={plan.term} maxLength={40} onChange={e => setOverride("term", e.target.value)} /></label>
        <label>课程<input value={answers.course ?? ""} placeholder={plan.course} maxLength={40} onChange={e => setOverride("course", e.target.value)} /></label>
        <label>任务名<input value={answers.task ?? ""} placeholder={plan.assignment} maxLength={60} onChange={e => setOverride("task", e.target.value)} /></label>
        <label>组号<input value={answers.team ?? ""} placeholder={plan.team ? "当前：第 " + plan.team + " 组" : "自动"} maxLength={12} onChange={e => setOverride("team", e.target.value)} /></label>
        <label>展示周次<input type="number" min={1} max={60} value={answers.week ?? ""} placeholder={plan.week ? "当前：" + plan.week : "自动"} onChange={e => setOverride("week", e.target.value)} /></label>
        <label>首周周一<input type="date" value={answers.firstMonday ?? ""} onChange={e => setOverride("firstMonday", e.target.value)} /></label>
        <label>实际日期<input type="date" value={answers.actualDay ?? ""} onChange={e => setOverride("actualDay", e.target.value)} /></label>
        <label>整理方式<select value={answers.ignorePre ? "notice" : "auto"} onChange={e => setAnswers(prev => { const next = { ...prev }; if (e.target.value === "notice") next.ignorePre = true; else delete next.ignorePre; return next; })}><option value="auto">自动判断（含展示推算）</option><option value="notice">只整理考试、会议和截止事项</option></select></label>
      </div>
      <div className="inline-actions campus-manual-actions">
        <button type="button" className="text-button" disabled={busy} onClick={clearOverrides}>清除手动修正</button>
        {local && profilesMatch && <button type="button" className="text-button" disabled={busy} onClick={forgetCurrentProfile}>忘记本机保存的课节与组号</button>}
      </div>
    </details>
    <footer className="dialog-actions campus-actions">
      <button type="button" className="text-button danger" disabled={busy} onClick={clearAll}>清空收件箱</button>
      <span className="spacer"/>
      {(info || busy) && <span className="campus-status" role="status">{info || "处理中…"}</span>}
      <button type="button" className="button secondary" disabled={busy} onClick={close}>关闭</button>
      <button type="button" className="button primary" disabled={busy || !selectedCount} onClick={() => void commit()}><Check size={16}/>确认保存 {selectedCount} 项</button>
    </footer>
  </Dialog>;
}
