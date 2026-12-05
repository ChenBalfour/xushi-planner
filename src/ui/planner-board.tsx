"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck, Inbox, Plus, Upload, X } from "lucide-react";
import { categories, dayShift, describeTime, itemDay, itemSchema, localClock, localDate, timestamp, weekOf, type Category, type Draft, type Item } from "../domain/planner";
import { ImportEditor, ItemDetails, ItemEditor, type Save } from "./planner-editor";

const localKey = "purple-study-board-v1";
const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const filters = ["school", "internship", "learning"] as const;
const dateName = (date: string) => Number(date.slice(5, 7)) + "月" + Number(date.slice(8)) + "日";
const weekName = (start: string) => dateName(start) + " – " + dateName(dayShift(start, 6));
const monthStart = (date: string) => date.slice(0, 7) + "-01";
const monthName = (date: string) => date.slice(0, 4) + " 年 " + Number(date.slice(5, 7)) + " 月";
type Editing = { initial: Draft; item?: Item };
type CloudData = { items: Item[]; revision: number };
type View = "week" | "month";

export type CloudClient = {
  ready: () => Promise<boolean>;
  onChange: (listener: (state: "offline" | "online" | "error", message?: string) => void) => void;
  getBoard: () => Promise<CloudData>;
  saveBoard: (revision: number, items: Item[]) => Promise<CloudData & { conflict: boolean }>;
  subscribe: (listener: () => void) => () => void;
};

function CloudGate({ state, message, retry }: { state: "connecting" | "error"; message?: string; retry: () => void }) {
  return <div className="cloud-login"><div className="gate-card">
    <span className="brand-signet" aria-hidden="true"/>
    <h1>叙时</h1>
    {state === "connecting"
      ? <p role="status">正在连接云端…</p>
      : <><p className="login-error" role="alert">{message || "云端连接失败。"}</p><button className="button primary" onClick={retry}>重试</button></>}
  </div></div>;
}

function ConflictDialog({ mine, remote, onKeepMine, onUseRemote, busy }: { mine: Item[]; remote: CloudData; onKeepMine: () => void; onUseRemote: () => void; busy: boolean }) {
  return <div className="modal-backdrop"><div className="conflict-modal" role="dialog" aria-modal="true" aria-labelledby="conflict-title">
    <h2 id="conflict-title">另一台设备刚改过</h2>
    <p>云端已经是第 {remote.revision} 版，你这边的修改还没保存。要保留你的版本，还是用最新版？</p>
    <p className="conflict-count">你的修改 {mine.length} 条 · 云端 {remote.items.length} 条</p>
    <div className="conflict-actions">
      <button className="button secondary" onClick={onUseRemote} disabled={busy}>用最新版</button>
      <button className="button primary" onClick={onKeepMine} disabled={busy}>{busy ? "保存中…" : "保留我的"}</button>
    </div>
  </div></div>;
}

function moveMonth(date: string, offset: number): string {
  const month = new Date(monthStart(date) + "T12:00:00Z");
  month.setUTCMonth(month.getUTCMonth() + offset);
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  return dayShift(month.toISOString().slice(0, 10), Math.min(Number(date.slice(8)), last) - 1);
}

function CalendarSketch() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const art = canvas.current?.getContext("2d");
    if (!art) return;
    art.setTransform(2, 0, 0, 2, 0, 0);
    art.clearRect(0, 0, 320, 128);
    art.lineCap = "round";
    art.lineJoin = "round";
    function stroke(color: string, width: number, shape: (pen: CanvasRenderingContext2D) => void) {
      if (!art) return;
      art.beginPath(); art.strokeStyle = color; art.lineWidth = width; shape(art); art.stroke();
    }
    stroke("#a47637", 1.05, pen => {
      pen.moveTo(15, 108); pen.bezierCurveTo(45, 94, 84, 87, 91, 103);
      pen.bezierCurveTo(103, 130, 200, 125, 256, 94); pen.bezierCurveTo(300, 71, 315, 55, 293, 53);
      pen.bezierCurveTo(270, 52, 248, 61, 235, 72);
    });
    stroke("#573c68", 1.55, pen => {
      pen.moveTo(102, 54); pen.bezierCurveTo(119, 46, 150, 42, 166, 54);
      pen.bezierCurveTo(185, 34, 213, 29, 238, 35); pen.lineTo(235, 90);
      pen.bezierCurveTo(205, 88, 182, 95, 167, 107); pen.bezierCurveTo(147, 98, 123, 98, 102, 104);
      pen.bezierCurveTo(100, 85, 102, 72, 102, 54); pen.moveTo(166, 54); pen.bezierCurveTo(165, 70, 165, 94, 167, 107);
      pen.moveTo(103, 57); pen.lineTo(95, 61); pen.lineTo(96, 110);
      pen.bezierCurveTo(121, 107, 144, 105, 167, 114); pen.bezierCurveTo(192, 101, 217, 96, 242, 98); pen.lineTo(243, 40);
    });
    stroke("#745985", 0.95, pen => {
      pen.moveTo(116, 66); pen.quadraticCurveTo(129, 61, 146, 65); pen.moveTo(114, 75); pen.quadraticCurveTo(135, 69, 151, 75);
      pen.moveTo(115, 83); pen.quadraticCurveTo(127, 79, 142, 81); pen.moveTo(184, 59); pen.quadraticCurveTo(201, 50, 225, 51);
      pen.moveTo(185, 69); pen.quadraticCurveTo(199, 62, 216, 61); pen.moveTo(184, 79); pen.quadraticCurveTo(201, 71, 223, 71);
    });
    stroke("#a47637", 1, pen => {
      pen.moveTo(259, 20); pen.bezierCurveTo(260, 11, 272, 9, 277, 16); pen.bezierCurveTo(284, 27, 266, 31, 259, 20);
      pen.moveTo(268, 7); pen.lineTo(266, 2); pen.moveTo(284, 15); pen.lineTo(290, 12);
      pen.moveTo(283, 29); pen.lineTo(289, 34); pen.moveTo(251, 18); pen.lineTo(247, 16);
      pen.moveTo(64, 58); pen.quadraticCurveTo(70, 51, 76, 56); pen.moveTo(68, 68); pen.lineTo(73, 67);
    });
  }, []);
  return <canvas ref={canvas} className="calendar-sketch" width={640} height={256} aria-hidden="true" />;
}

function demoItems(week: string): Item[] {
  const at = (day: number, time: string) => timestamp(dayShift(week, day), time);
  const events: Omit<Item, "id" | "source" | "done">[] = [
    { title: "统计小测提交", category: "school", type: "deadline", dueAt: at(0, "23:59"), group: "应用统计" },
    { title: "项目周会", category: "internship", type: "event", startAt: at(1, "10:00"), endAt: at(1, "11:30"), group: "产品实习" },
    { title: "算法练习", category: "learning", type: "study_task", startAt: at(2, "14:00"), endAt: at(2, "15:30"), durationMinutes: 90, group: "数据结构" },
    { title: "课程报告提交", category: "school", type: "deadline", dueAt: at(3, "18:00"), group: "市场营销" },
    { title: "实习导师沟通", category: "internship", type: "event", startAt: at(4, "15:00"), endAt: at(4, "16:30"), group: "产品实习" },
    { title: "阅读产品案例", category: "learning", type: "study_task", durationMinutes: 45, group: "产品设计" },
    { title: "整理英语词汇笔记", category: "learning", type: "study_task", durationMinutes: 30, group: "英语表达" },
    { title: "复盘动态规划", category: "learning", type: "study_task", durationMinutes: 45, group: "数据结构" },
  ];
  return events.map((event, i) => ({ ...event, id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"), source: "demo", done: i === 7 }));
}

function CalendarGrid({ records, date: anchor, view, today, open, openWeek }: { records: Item[]; date: string; view: View; today: string; open: (item: Item) => void; openWeek: (date: string) => void }) {
  const monthly = view === "month";
  const first = monthly ? weekOf(monthStart(anchor)) : weekOf(anchor);
  const last = monthly ? dayShift(weekOf(dayShift(moveMonth(monthStart(anchor), 1), -1)), 6) : dayShift(first, 6);
  const days: string[] = [];
  for (let date = first; date <= last; date = dayShift(date, 1)) days.push(date);
  return <div className={monthly ? "month-agenda" : "week-agenda"} aria-label={monthly ? "本月事项" : "本周事项"}>
    {monthly && weekdays.map(day => <div className="month-weekday" key={day}>{day}</div>)}
    {days.map((date, i) => {
      const entries = records.filter(item => {
        if (item.done) return false;
        if (itemDay(item) === date) return true;
        if (item.type === "deadline" || !item.startAt || !item.endAt) return false;
        const end = localDate(item.endAt);
        return localDate(item.startAt) < date && (date < end || (date === end && localClock(item.endAt) !== "00:00"));
      }).sort((a, b) => (Date.parse(a.startAt ?? a.dueAt ?? "") || 0) - (Date.parse(b.startAt ?? b.dueAt ?? "") || 0));
      const dateClass = "agenda-day" + (date === today ? " agenda-today" : "") + (monthly && monthStart(date) !== monthStart(anchor) ? " outside-month" : "");
      return <section className={dateClass} key={date} aria-label={dateName(date) + " " + weekdays[i % 7]}>
        {monthly ? <button className="month-date" onClick={() => openWeek(date)} aria-label={"查看" + dateName(date) + "所在周"}>{Number(date.slice(8))}</button>
          : <div className="day-heading"><span>{weekdays[i]}</span><strong>{Number(date.slice(8))}</strong></div>}
        <div className="day-items">
          {(monthly ? entries.slice(0, 3) : entries).map(item => <button key={item.id} className={"day-item " + item.category} onClick={() => open(item)}><span className="event-dot" /><span>{item.title}</span></button>)}
          {monthly && entries.length > 3 && <button className="more-items" onClick={() => openWeek(date)}>另有 {entries.length - 3} 项</button>}
        </div>
      </section>;
    })}
  </div>;
}
function LearningList({ rows, open, onToggle, onAdd }: { rows: Item[]; open: (item: Item) => void; onToggle: (item: Item) => void; onAdd: () => void }) {
  const done = rows.filter(item => item.done).length;
  const unfinished = rows.length - done;
  const groups = [{ label: "待安排", list: rows.filter(item => !item.done && !item.startAt) }, { label: "已安排", list: rows.filter(item => !item.done && item.startAt) }, { label: "已完成", list: rows.filter(item => item.done) }];
  return <section className="panel learning-panel" id="learning">
    <div className="section-heading"><div><span className="section-icon"><BookOpen size={20} /></span><div><h2>自主学习</h2><p>{unfinished} 项进行中{done ? " · " + done + " 项完成" : ""}</p></div></div><button className="icon-button bordered" aria-label="添加学习任务" onClick={onAdd}><Plus size={20}/></button></div>
    <div className="learning-body">
      {rows.length === 0 && <div className="empty-learning"><Inbox size={30}/><p>还没有学习计划</p><button className="text-button" onClick={onAdd}>添加第一个任务</button></div>}
      {groups.filter(group => group.list.length).map(group => <div className="study-group" key={group.label}><h3>{group.label} <span>{group.list.length}</span></h3>
        {group.list.map(item => <div className={"study-row " + (item.done ? "finished" : "")} key={item.id}><button className="study-check" onClick={() => onToggle(item)} aria-label={(item.done ? "重新打开" : "完成") + item.title}>{item.done && <Check size={15}/>}</button><button className="study-item" onClick={() => open(item)}><strong>{item.title}</strong><span>{item.group ? item.group + " · " : ""}{item.startAt ? describeTime(item) : item.durationMinutes ? item.durationMinutes + " 分钟" : "待安排"}</span></button></div>)}
      </div>)}
    </div>
    {rows.length > 0 && <div className="progress-card"><div><span><CircleCheck size={17}/> 已完成</span><strong>{done} / {rows.length}</strong></div><progress value={done} max={rows.length} aria-label="学习进度" /></div>}
  </section>;
}

export default function PlannerBoard({ today, cloud, publicDemo = false, client }: { today: string; cloud: boolean; publicDemo?: boolean; client?: CloudClient }) {
  const [cloudState, setCloudState] = useState<"connecting" | "online" | "error">("connecting");
  const [cloudMessage, setCloudMessage] = useState("");
  const [conflict, setConflict] = useState<{ mine: Item[]; remote: CloudData }>();
  const [conflictBusy, setConflictBusy] = useState(false);
  const revisionRef = useRef(0);
  const [anchor, setAnchor] = useState(today);
  const [view, setView] = useState<View>("week");
  const [records, setRecords] = useState<Item[]>([]);
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [demo, setDemo] = useState(true);
  const [filter, setFilter] = useState<Category[]>([...filters]);
  const [tab, setTab] = useState("calendar");
  const [edit, setEdit] = useState<Editing>();
  const [detail, setDetail] = useState<Item>();
  const [importMode, setImportMode] = useState<"file" | "ai">();
  const [toast, setToast] = useState("");
  const showDemo = demo && records.length === 0;
  const displayed = showDemo ? demoItems(weekOf(today)) : records;
  const week = weekOf(anchor);
  const periodStart = view === "week" ? week : monthStart(anchor);
  const periodEnd = view === "week" ? dayShift(week, 6) : dayShift(moveMonth(periodStart, 1), -1);
  const period = displayed.filter(item => { const date = itemDay(item); return date && date >= periodStart && date <= periodEnd && !item.done; });
  const study = displayed.filter(item => item.type === "study_task");

  useEffect(() => {
    if (!cloud || !client) { setCloudState("online"); return; }
    let active = true;
    client.onChange((state, message) => {
      if (!active) return;
      setCloudState(state);
      setCloudMessage(message || "");
    });
    const timeout = new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 12000));
    void Promise.race([client.ready(), timeout]).then(ok => {
      if (!active) return;
      if (ok) { setCloudState("online"); setCloudMessage(""); }
      else { setCloudState("error"); setCloudMessage("匿名连接失败，请检查网络后重试。"); }
    });
    return () => { active = false; };
  }, [cloud, client]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (cloud) {
          if (!client || cloudState !== "online") return;
          const result = await client.getBoard();
          if (active) { setRecords(result.items); setRevision(result.revision); setDemo(!result.items.length && result.revision === 0); }
        } else {
          const raw = localStorage.getItem(localKey);
          if (raw && active) { setRecords(itemSchema.array().parse(JSON.parse(raw))); setDemo(false); }
        }
      } catch (error) { if (active) { setToast(error instanceof Error ? error.message : "看板读取失败。"); return; } }
      if (active) setReady(true);
    }
    void load();
    return () => { active = false; };
  }, [cloud, client, cloudState]);

  useEffect(() => { revisionRef.current = revision; }, [revision]);

  useEffect(() => {
    if (!cloud || cloudState !== "online" || !client) return;
    return client.subscribe(() => {
      void client.getBoard().then(result => {
        if (result.revision === revisionRef.current) return;
        setRecords(result.items);
        setRevision(result.revision);
        setDemo(!result.items.length && result.revision === 0);
      }).catch(() => {});
    });
  }, [cloud, client, cloudState]);

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 7000); return () => window.clearTimeout(timer); }, [toast]);

  const save: Save = async (next, message) => {
    if (!ready) { setToast("看板还未读取完成。"); return false; }
    try {
      if (cloud) {
        if (!client) throw new Error("云端客户端未就绪。");
        const result = await client.saveBoard(revision, next);
        if (result.conflict) {
          setConflict({ mine: next, remote: { items: result.items, revision: result.revision } });
          return false;
        }
        setRevision(result.revision);
      } else { localStorage.setItem(localKey, JSON.stringify(next)); }
      setRecords(next); setDemo(false); setToast(message); return true;
    } catch (error) { setToast(error instanceof Error ? error.message : "保存失败，请重试。"); return false; }
  };
  async function resolveConflict(keepMine: boolean) {
    if (!conflict || !client) return;
    setConflictBusy(true);
    try {
      if (keepMine) {
        const result = await client.saveBoard(conflict.remote.revision, conflict.mine);
        if (result.conflict) { setToast("又冲突了，请稍后再试。"); return; }
        setRecords(result.items); setRevision(result.revision); setToast("已用你的版本覆盖。");
      } else {
        setRecords(conflict.remote.items); setRevision(conflict.remote.revision); setToast("已载入最新版。");
      }
      setConflict(undefined);
    } catch (error) { setToast(error instanceof Error ? error.message : "保存失败，请重试。"); }
    finally { setConflictBusy(false); }
  }
  function open(item: Item) {
    const { id: _id, done: _done, ...draft } = item;
    setEdit({ initial: item.source === "demo" ? { ...draft, source: "manual" } : draft, item: item.source === "demo" ? undefined : item });
  }
  function add(type: Draft["type"]) {
    setEdit({ initial: { title: "", category: type === "study_task" ? "learning" : "internship", type, source: "manual", date: type === "event" ? anchor : undefined } });
  }
  function toggle(item: Item) {
    const message = item.done ? "任务已重新打开" : "已记录学习完成";
    if (item.source === "demo") void save([{ ...item, id: crypto.randomUUID(), done: !item.done, source: "manual" }], message);
    else void save(records.map(row => row.id === item.id ? { ...row, done: !row.done } : row), message);
  }
  const periodType = view === "week" ? "周" : "月";
  const periodLabel = view === "week" ? weekName(week) : monthName(anchor);
  function navigate(direction: number) {
    setAnchor(date => view === "week" ? dayShift(date, direction * 7) : moveMonth(date, direction));
  }
  if (cloud && cloudState !== "online") return <CloudGate state={cloudState === "error" ? "error" : "connecting"} message={cloudMessage} retry={() => window.location.reload()} />;
  return <div className="planner">
    <header className="topbar"><div className="top-inner"><a className="brand" href="./" aria-label="叙时首页"><span className="brand-signet" aria-hidden="true"/><strong>叙时</strong></a><div className="top-actions"><button className="text-button conversation" disabled={!ready} onClick={() => setImportMode("ai")}>截图与聊天</button><button className="button primary" disabled={!ready} onClick={() => setImportMode("file")}><Upload size={16}/>导入</button></div></div></header>
    <main className="dashboard">
      {publicDemo && <p className="preview-mode">公开试用 · 数据保存在当前浏览器</p>}
      <div className="hero"><div className="hero-text"><h1>我的日程</h1><div className="period-notes" aria-label="当前时段概览"><span>截止 <strong>{period.filter(item => item.category === "school" && item.type === "deadline").length}</strong></span><span>实习 <strong>{period.filter(item => item.category === "internship").length}</strong></span><span>学习待办 <strong>{study.filter(item => !item.done).length}</strong></span></div></div><CalendarSketch /></div>
      {showDemo && <div className="demo-note"><span>示例数据</span><button className="text-button" onClick={() => setDemo(false)}>隐藏示例</button></div>}
      <div className="mobile-tabs" role="group" aria-label="切换看板"><button className={tab === "calendar" ? "selected" : ""} onClick={() => setTab("calendar")}><CalendarDays size={18}/>日历</button><button className={tab === "learning" ? "selected" : ""} onClick={() => setTab("learning")}><BookOpen size={18}/>学习</button></div>
      <div className={"panels mobile-" + tab}>
        <section className="panel calendar-panel" id="calendar">
          <div className="section-heading calendar-heading"><h2>{periodLabel}</h2><div className="week-nav"><button className="icon-button bordered" aria-label={"上一" + periodType} onClick={() => navigate(-1)}><ChevronLeft size={17}/></button><button className="button secondary current-week" onClick={() => setAnchor(today)}>{"本" + periodType}</button><button className="icon-button bordered" aria-label={"下一" + periodType} onClick={() => navigate(1)}><ChevronRight size={17}/></button></div></div>
          <div className="calendar-tools"><div className="view-switch" role="group" aria-label="日历视图"><button aria-pressed={view === "week"} onClick={() => setView("week")}>周视图</button><button aria-pressed={view === "month"} onClick={() => setView("month")}>月视图</button></div><button className="button secondary add-event" onClick={() => add("event")} disabled={!ready}><Plus size={16}/>添加事项</button></div>
          <div className="calendar-filters"><div>{filters.map(category => <button className={"filter-pill " + category + (filter.includes(category) ? " active" : "")} aria-pressed={filter.includes(category)} key={category} onClick={() => setFilter(previous => previous.includes(category) ? previous.filter(value => value !== category) : [...previous, category])}><span/>{category === "learning" ? "学习" : categories[category]}</button>)}</div></div>
          <CalendarGrid records={displayed.filter(item => filter.includes(item.category))} date={anchor} view={view} today={today} open={setDetail} openWeek={date => { setAnchor(date); setView("week"); }}/>
        </section>
        <LearningList rows={study} open={open} onToggle={toggle} onAdd={() => add("study_task")}/>
      </div>
    </main>
    {detail && <ItemDetails item={detail} close={() => setDetail(undefined)} edit={() => { setDetail(undefined); open(detail); }}/>}
    {edit && <ItemEditor initial={edit.initial} item={edit.item} records={records} save={save} close={() => setEdit(undefined)}/>}
    {importMode && <ImportEditor records={records} save={save} close={() => setImportMode(undefined)} initiallyAi={importMode === "ai"} cloud={cloud}/>}
    {conflict && <ConflictDialog mine={conflict.mine} remote={conflict.remote} busy={conflictBusy} onKeepMine={() => void resolveConflict(true)} onUseRemote={() => void resolveConflict(false)} />}
    {toast && <div className="toast" role="status">{toast}<button className="icon-button" aria-label="关闭状态提示" onClick={() => setToast("")}><X size={18}/></button></div>}
  </div>;
}

