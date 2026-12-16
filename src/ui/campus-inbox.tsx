import { useState } from "react";
import { Check, ChevronRight, FolderOpen, Inbox, Plus, Trash2 } from "lucide-react";
import { describeTime, itemDay, type Item } from "../domain/planner";
import { courseKey, demoPlan, demoText, initialPlan, inspectDrafts, localFiles, readInOrder, reviseItem, suggest, teachingDay, type Plan } from "../domain/campus";
import { openLibrary } from "../import/campus-library";
import { readScreenshot } from "../import/reading";
import type { CampusEvent } from "../import/campus-message";
import { Dialog, type Save } from "./planner-editor";

const labels = ["课程与分组", "公告与群聊", "确认日程"];
const key = "xushi-campus-profiles-v1";
const statuses = {new: "新增", duplicate: "重复", possible: "疑似重复", changed: "安排有变化", revision: "要求或依据有变化"};
type Result = {groups: {value:string; ref:string}[]; weeks: {value:number; ref:string}[]; events: CampusEvent[]; warnings: string[]};
type PublicFile = {page:string; title:string; file:File};
function savePublicFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function readProfiles(): Plan[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(rows) ? rows.filter(p => p && Object.keys(initialPlan).every(k => typeof p[k] === "string")) : [];
  } catch { return []; }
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

type Props = { records: Item[]; save: Save; close: () => void; saved: (date: string) => void; cloud: boolean };
export function CampusInbox({records, save, close, saved, cloud}: Props) {
  const [step, setStep] = useState(0);
  const [profiles, setProfiles] = useState<Plan[]>(() => cloud ? [] : readProfiles());
  const [plan, setPlan] = useState<Plan>({...initialPlan});
  const [presentation, setPresentation] = useState(true);
  const [student, setStudent] = useState("");
  const [name, setName] = useState("");
  const [chat, setChat] = useState("");
  const [sent, setSent] = useState("");
  const [docs, setDocs] = useState<CampusEvent[]>([]);
  const [feedback, setFeedback] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [choices,setChoices] = useState<Record<string, string>>({});
  const [info, setInfo] = useState("");
  const [fileCount, setFileCount] = useState(0);
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof openLibrary>>>();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [publicFiles,setPublicFiles] = useState<PublicFile[]>([]);
  const local = localFiles();
  async function syncPublic(attachments: boolean) {
    if (!local || busy) return;
    setBusy(true); setInfo("正在读取研究生院公开通知…");
    try {
      const res = await fetch("/xushi-local/notices", {method:"POST", credentials:"omit",
        headers:{"X-Xushi-Request":"1", "X-Attachments":attachments?"1":"0"}});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "暂时无法更新公告。");
      if (!data.files?.length) throw new Error("未取得公告，请直接查看研究生院官网。");
      setPublicFiles(data.files.map((row: {title:string; page:string; data:string; suffix:string},i:number) => {
        const bytes = Uint8Array.from(atob(row.data), c => c.charCodeAt(0));
        const label = row.title.replace(/[\\/:*?"<>|]/g,"-").slice(0,90);
        const name = "GS-" + (i+1) + "-" + label + (label.toLowerCase().endsWith(row.suffix) ? "" : row.suffix);
        return {title:row.title,page:row.page,file:new File([bytes],name,{type:"application/octet-stream"})};
      }));
      setInfo(data.issues.length ? "部分材料未取得，请在官网核对。" : "已读取公开资料，选择与自己有关的材料后再预览。");
    } catch (err) {
      setInfo(err instanceof Error ? err.message : "无法更新通知，请查看官网。");
    } finally { setBusy(false); }
  }
  function patch(value: Partial<Plan>) {
    setPlan(p => ({...p, ...value}));
  }
  function loadCourse(p: Plan, demo=false) {
    if (demo || library?.course !== p.course || library?.term !== p.term) setLibrary(undefined);
    setSelectedFiles([]); setPublicFiles([]); setPlan({...p}); setChat(demo ? demoText : ""); setSent(demo ? "2026-11-15" : "");
    setDocs([]); setFeedback([]); setFileCount(0); setStudent(""); setName(""); setInfo(""); setPresentation(true);
    setStep(0); setChoices({});
  }
  async function openFolder(files: File[]) {
    if (!local || busy || !files.length) return;
    setBusy(true);
    try {
      const folder = await openLibrary(files);
      if (folder.term !== plan.term.trim() || folder.course !== plan.course.trim()) {
        loadCourse({...initialPlan, term: folder.term, course: folder.course});
      } else {
        setDocs([]); setFeedback([]); setFileCount(0);
        if (plan.groupRef || plan.weekRef) {
          patch({team:plan.groupRef?"":plan.team, groupRef:"", week:"", weekRef:"", actualDay:""});
        }
        setInfo("");
      }
      setSelectedFiles([]);
      setLibrary(folder);
    } catch (e) { setInfo(e instanceof Error ? e.message : "无法读取同步清单。"); }
    finally { setBusy(false); }
  }
  function remember(remove=false) {
    if (!plan.term.trim() || !plan.course.trim() || !plan.assignment.trim()) return setInfo("先填写学期、课程和任务。");
    const list = profiles.filter(p => courseKey(p) !== courseKey(plan));
    if (!remove) list.unshift({...plan, note:""});
    try {
      localStorage.setItem(key, JSON.stringify(list)); setProfiles(list);
      setInfo(remove ? "本机已移除该任务配置。" : "已记住本机配置。姓名、学号、原文和群消息未保存。");
    } catch { setInfo("此浏览器不能保存配置。"); }
  }
  function field(label: string, key: keyof Plan, placeholder="", type="text", max=40) {
    return <label>{label}<input type={type} value={plan[key]} maxLength={max} placeholder={placeholder} onChange={e => {
      const value = e.target.value;
      if (key === "course" || key === "term") {setLibrary(undefined);setSelectedFiles([]);}
      if (["course","term","assignment"].includes(key) && plan[key] && (plan.team || plan.week || plan.actualDay || docs.length || feedback.length)) {
        setDocs([]); setFeedback([]); setFileCount(0);
        patch({team:"", week:"", groupRef:"", weekRef:"", actualDay:""});
      }
      if (key === "team" || key === "section") patch({team:"", groupRef:"", weekRef:"", week:"", actualDay:""});
      if (key === "week" || key === "firstMonday") patch({weekRef:"", actualDay:""});
      patch({[key]:value});
    }}/></label>;
  }
  function changeIdentity(update: () => void) {
    if (feedback.length) {
      setFeedback([]); setDocs([]); setFileCount(0);
      setInfo("匹配信息已变更，请重新选择材料。");
    }
    if (plan.groupRef) patch({team:"", groupRef:"", week:"", weekRef:"", actualDay:""});
    update();
  }
  async function readFiles(input: File[], source="") {
    if (!local || !input.length || busy) return;
    if (input.length > 12) { setInfo("一次最多读取 12 份文件。"); return; }
    setInfo("");
    setBusy(true);
    const next = {...plan}, notes: string[] = [], nextEvents = [...docs];
    const sheets = (f:File) => Number(/\.(csv|xlsx)$/i.test(f.name));
    const files = [...input].sort((a,b) => sheets(b)-sheets(a));
    const groups = new Set<string>(), weeks = new Set<string>();
    if (plan.team) groups.add(plan.team);
    if (plan.week) weeks.add(plan.week);
    await readInOrder(files, async (file,i) => {
      const label = source || library?.entries.find(row=>row.file === file)?.ref || "材料 " + (fileCount+i+1);
      try {
        if (file.size > 12*1024*1024) throw new Error("超过 12 MB。");
        const response = await fetch("/xushi-local/extract", {method:"POST", body:file, headers:{
          "Content-Type":"application/octet-stream", "X-Xushi-Request":"1",
          "X-Student":sheets(file) ? encodeURIComponent(student.trim()) : "",
          "X-Name":sheets(file) ? encodeURIComponent(name.trim()) : "",
          "X-Group":encodeURIComponent(next.team), "X-Suffix":file.name.slice(file.name.lastIndexOf(".")).toLowerCase(),
        }});
        const out: Result & {error?:string} = await response.json();
        if (!response.ok) throw new Error(out.error || "无法识别。");
        for (const g of out.groups) {
          groups.add(g.value); next.team = g.value; next.groupRef = label + " " + g.ref;
        }
        for (const w of out.weeks) {
          weeks.add(String(w.value)); next.week = String(w.value); next.weekRef = label + " " + w.ref;
        }
        nextEvents.push(...out.events.map(row => ({...row,ref:label + " " + row.ref})));
        notes[i] = label + " · " + (library?.entries.find(row=>row.file === file)?.title || file.name) + "　" + [
          ...out.groups.map(g => "第 " + g.value + " 组（" + g.ref + "）"),
          ...out.weeks.map(w => "第 " + w.value + " 周（" + w.ref + "）"),
          ...out.events.map(v => v.title+" "+v.date), ...out.warnings,
        ].join(" / ");
        return !!sheets(file) && !next.team && !out.weeks.length;
      } catch (error) {
        notes[i] = label + " · " + file.name + "　" + (error instanceof Error ? error.message : "读取失败。");
        return false;
      }
    }, () => groups.size === 1);
    if (groups.size > 1) {
      next.team = ""; next.groupRef = ""; next.week = ""; next.weekRef = ""; next.actualDay = "";
      notes.push("组号冲突，请核对本人组号并重新读取展示安排。");
    }
    if (weeks.size > 1) {
      next.week = ""; next.weekRef = ""; next.actualDay = "";
      notes.push("有多条展示周，请回到课程与分组确认。");
    }
    setFileCount(fileCount+files.length); setDocs(nextEvents); setFeedback([...feedback,...notes]);
    setPlan(next); setBusy(false);
  }
  async function screenshot(file?: File) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8_000_000) return setInfo("请选择 8 MB 内的 PNG、JPG 或 WebP。");
    setBusy(true);setInfo("正在本机识别图片，请稍候。");
    try {
      const text = await readScreenshot(file, () => {});
      setChat(s => [s,text].filter(Boolean).join("\n").slice(0,5000));
      setInfo("请校正识别结果，尤其是日期和时间。");
    } catch { setInfo("未能识别，请粘贴消息文字。"); }
    finally { setBusy(false); }
  }
  const result = suggest(plan,chat,sent,docs,presentation);
  const rows = inspectDrafts(result.drafts, records);
  const selected = rows.filter(r => choices[r.draft.externalId!] && r.kind !== "duplicate");
  function move(i: number) { setStep(i); setInfo(""); setChoices({}); }
  async function commit() {
    if (!selected.length || busy) return;
    setBusy(true);
    const copy = [...records];
    for (const {draft,item} of selected) {
      const choice = choices[draft.externalId!];
      if (item && choice !== "new") {
        const index = copy.findIndex(x => x.id === item.id);
        if (index < 0) { setBusy(false); setInfo("原安排有变化，请重新预览。"); return; }
        copy[index] = reviseItem(item, draft, choice);
      } else copy.push({...draft,id:crypto.randomUUID(),done:false});
    }
    const ok = await save(copy, "已确认 " + selected.length + " 项校园安排");
    setBusy(false);
    if (ok) saved(selected.map(r => itemDay(r.draft)!).sort()[0]);
    else {setChoices({}); setInfo("暂未写入。请重新核对并选择，当前资料已保留。");}
  }
  const day = teachingDay(plan);
  return <Dialog title="课程收件箱" close={() => {if (!busy) close();}}>
    <nav className="campus-steps">{labels.map((label,i) => <button key={label} disabled={busy} aria-current={step===i?"step":undefined} onClick={() => move(i)}><span>{i+1}</span>{label}</button>)}</nav>
    {!step && <>
      <div className="campus-lead"><p>每次整理一门课的一个任务。</p><button className="text-button" onClick={() => loadCourse(demoPlan,true)}>填入虚构示例</button></div>
      {local && <div className="campus-folder">
        <label className="text-button"><FolderOpen size={16}/>打开已同步的课程文件夹
          <input hidden type="file" multiple disabled={busy} ref={el=>{el?.setAttribute("webkitdirectory", "");}}
            onChange={e=>{void openFolder(Array.from(e.target.files||[]));e.target.value="";}}/>
        </label>
        {library ? <div className="small-note" role="status">{library.course} · 已校验 {library.entries.length} 份资料 · {new Date(library.checked).toLocaleString("zh-CN")}
          {library.warnings.slice(0,4).map((msg,i)=><p key={i}>{msg}</p>)}
          <p>填写任务名称和课节后，在下一步勾选所需材料。</p></div>
          : <p className="small-note">选择含同步清单的单门课程目录。切换课程会重置本轮填写的内容。</p>}
      </div>}
      {profiles.length>0 && <div className="campus-tags">{profiles.map(p => <button key={courseKey(p)} onClick={()=>loadCourse(p)}>{p.term} · {p.course} / {p.assignment}</button>)}</div>}
      <div className="form-fields">
        {field("学期","term","2026 秋")}{field("课程","course","NLP")}
        {field("任务名称","assignment","期末展示 / 期中考试")}
        <label>安排类型<select value={presentation?"pre":"notice"} onChange={e=>setPresentation(e.target.value==="pre")}><option value="pre">小组展示与相关安排</option><option value="notice">考试、会议或截止事项</option></select></label>
        {presentation && <>
          {field("课节班别","section","T02")}{field("我的组号","team","可从名单识别","text",12)}
          {field("展示周次","week","例如 11","number")}{field("教学第 1 周的周一","firstMonday","","date")}
          <label>课节星期<select value={plan.weekday} onChange={e=>patch({weekday:e.target.value,actualDay:""})}>{[..."一二三四五六日"].map((d,i)=><option key={d} value={i+1}>周{d}</option>)}</select></label>
          <label>实际日期覆盖（可选）<input type="date" value={plan.actualDay} onChange={e=>patch({actualDay:e.target.value})}/></label>
          {field("课节开始","start","","time")}{field("课节结束","end","","time")}
          <label className="form-wide">不计入教学周的周一（可选）<input placeholder="2026-10-05，多个日期用逗号分隔" maxLength={160} value={plan.skipped} onChange={e=>patch({skipped:e.target.value})}/></label>
        </>}
      </div>
      {presentation && <p className="campus-tip">{day ? (plan.actualDay?"按确认日期 ":"按周历推算 ")+day+" · 仅表示所在课节" : "调课时直接填写实际日期。组号和周次可以在下一步从材料读取。"}</p>}
      {!cloud && <div className="inline-actions"><button className="text-button" onClick={()=>remember()}>在本机记住配置</button>
        {profiles.some(p=>courseKey(p)===courseKey(plan))&&<button className="text-button danger" onClick={()=>remember(true)}><Trash2 size={15}/>忘记配置</button>}</div>}
    </>}
    {step===1 && <fieldset className="campus-inputs" disabled={busy}>
      {local ? <>
        <div className="form-fields">{presentation && <><label>学号（仅匹配名单）<input autoComplete="off" value={student} maxLength={50} onChange={e=>changeIdentity(()=>setStudent(e.target.value))}/></label><label>姓名（无学号时）<input autoComplete="off" maxLength={60} value={name} onChange={e=>changeIdentity(()=>setName(e.target.value))}/></label></>}</div>
        {library && <section className="campus-public">
          <strong>已同步的课程资料 · {library.course}</strong>
          <p className="small-note">只勾选与本次任务有关的材料。需要识别分组时先在上方填写学号。</p>
          <div className="campus-pick">{library.entries.map(({file,title,ref,date,page})=>
            <div key={ref}>
              <label><input type="checkbox" checked={selectedFiles.includes(file)}
                onChange={e=>setSelectedFiles(e.target.checked?[...selectedFiles,file]:selectedFiles.filter(x=>x!==file))}/>
                <span>{title}<small>{ref} · {file.name.split(".").pop()?.toUpperCase()} {date}</small></span>
              </label>
              {page && <a href={page} target="_blank" rel="noreferrer">来源 ↗</a>}
            </div>)}</div>
          <button className="button secondary" disabled={!selectedFiles.length || selectedFiles.length>12}
            onClick={()=>{void readFiles(selectedFiles);setSelectedFiles([]);}}>解析选中资料 {selectedFiles.length} / 12</button>
        </section>}
        <details className="campus-public">
          <summary>从研究生院官网读取公开通知</summary>
          <p className="small-note">直接连接学校网站，仅获取公开内容。附件按需读取，本次合计不超过 20 MB。</p>
          <div className="inline-actions">
            <button className="text-button" onClick={()=>syncPublic(false)}>读取最近两篇正文</button>
            <button className="text-button" onClick={()=>syncPublic(true)}>读取最新一篇及附件</button>
            <a href="https://gs.cuhk.edu.cn/taxonomy/term/160" target="_blank" rel="noreferrer">通知栏目 ↗</a>
          </div>
          {publicFiles.map(({file,page,title},i)=>{
            const ref = "研究生院通知 " + (page.match(/article\/([0-9]+)/)?.[1] || "") + " · 资料 " + (i+1);
            return <article key={i}>
              <strong>{title}</strong>
              <div className="inline-actions"><small>{Math.ceil(file.size/1024)} KB</small>
                <a href={page} target="_blank" rel="noreferrer">原文 ↗</a>
                <button className="text-button" onClick={()=>savePublicFile(file)}>下载</button>
                {/\.(csv|xlsx|txt|md|pdf|pptx|docx)$/i.test(file.name) &&
                  <button className="text-button" onClick={()=>readFiles([file],ref)}>用作本次材料</button>}
              </div>
            </article>;
          })}
        </details>
        <label className="dropzone"><FolderOpen size={20}/><strong>选择课程文件</strong><span>表格、PDF、Word、PPT、TXT 或 Markdown · 每份 12 MB 内</span>
          <input type="file" multiple accept=".xlsx,.csv,.pdf,.docx,.pptx,.txt,.md" onChange={e=>{void readFiles(Array.from(e.target.files||[]));e.target.value="";}}/></label>
        <p className="small-note">仅由本机解析。名单和展示表可同时选，分批时先选名单。仅读取明确的条款，请对照原件检查。</p>
        {feedback.length>0 && <div className="campus-files">{feedback.map((line,i)=><p key={i}>{line}</p>)}
          <button className="text-button" onClick={()=>{setFeedback([]);setDocs([]);setFileCount(0);patch({...(plan.groupRef?{team:"",groupRef:""}:{}),...(plan.weekRef?{week:"",weekRef:""}:{})});}}>清除本轮材料</button>
        </div>}
      </> : <p className="campus-tip">网页版支持手填和本机截图识别。读取 Excel、PDF、Word 和 PPT 请使用本地文件版。</p>}
      <div className="form-fields">
        <label className="form-wide">消息发送日期（使用“明天”“下周”时填写）<input type="date" value={sent} onChange={e=>setSent(e.target.value)}/></label>
        <label className="form-wide">群消息或通知（一行一件事）<textarea rows={4} maxLength={5000} placeholder={"Pre 前一天晚上八点交 PPT\n明晚 19:00-20:00 组会\n2026-11-18 14:00-16:00 期末考试"} value={chat} onChange={e=>setChat(e.target.value)}/></label>
        <label className="form-wide">识别截图（浏览器本地处理）<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{void screenshot(e.target.files?.[0]);e.target.value="";}}/></label>
        <label className="form-wide">日程补充要求（可选，仅填可同步的简短说明）<input value={plan.note} placeholder="例如 新增一份讲稿" maxLength={60} onChange={e=>patch({note:e.target.value})}/></label>
      </div>
    </fieldset>}
    {step===2 && <section className="review-list">
      <p className="small-note">{plan.course} · {plan.assignment}　{cloud?"确认后日程及所示依据会同步到私有看板。":"确认后只写入当前浏览器。"}</p>
      {result.warnings.map((w,i)=><p className="warning" key={i}>{w}</p>)}
      {!rows.length && <p className="campus-tip">暂无可入历的安排，请补充资料或核对时间。</p>}
      {rows.map(({draft,item,kind,overlaps})=><article key={draft.externalId} className="review-row">
        <div className="review-heading"><strong>{draft.title}</strong><span className="badge school">{statuses[kind]}</span></div>
        {item && kind!=="duplicate" && <p className="small-note">已有「{item.title}」 · {describeTime(item)} {item.evidence}</p>}
        <p>{itemDay(draft)?.slice(0,4)} 年 · {describeTime(draft)}</p>
        <p className="small-note">{draft.evidence}</p>
        {overlaps.length>0 && <p className="warning">和 {overlaps.map(x=>x.title).join("、")} 时间重叠</p>}
        {kind!=="duplicate" && <select aria-label={draft.title+"的处理方式"} value={choices[draft.externalId!]||""} onChange={e=>setChoices({...choices,[draft.externalId!]:e.target.value})}>
          <option value="">暂时跳过</option>
          {(!item || kind==="possible") && <option value="new">{overlaps.length ? "确认重叠并新增":"新增到日历"}</option>}
          {item && <option value="update">{overlaps.length ? "确认重叠并更新":"按新安排更新，保留完成状态"}</option>}
          {item && item.title!==draft.title && <option value="keepTitle">更新安排，沿用我的标题和完成状态</option>}
          {item && kind==="changed" && <option value="keep">保留原时间，只更新依据</option>}
        </select>}
      </article>)}
    </section>}
    {(info || busy) && <p className="campus-tip" role="status">{info||"处理中…"}</p>}
    <footer className="dialog-actions">{step>0&&<button disabled={busy} className="button secondary" onClick={()=>move(step-1)}>上一步</button>}<span className="spacer"/>
      {step<2?<button disabled={busy} className="button primary" onClick={()=>move(step+1)}>{step?"预览日程":"添加资料"}<ChevronRight size={16}/></button>
        :<button disabled={busy || !selected.length} className="button primary" onClick={commit}><Check size={16}/>确认保存 {selected.length} 项</button>}
    </footer>
  </Dialog>;
}
