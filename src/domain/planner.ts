import ICAL from "ical.js";
import { z } from "zod";

export const zone = "Asia/Shanghai";
export const categories = { school: "学校", internship: "实习", learning: "自主学习" } as const;
export const kinds = { deadline: "截止事项", event: "时间安排", study_task: "学习任务" } as const;
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const instant = z.string().datetime({ offset: true });
export const draftSchema = z.object({
  title: z.string().trim().min(1).max(160),
  group: z.string().trim().max(100).optional(),
  category: z.enum(["school", "internship", "learning"]),
  type: z.enum(["deadline", "event", "study_task"]),
  date: z.string().regex(isoDay).optional(),
  startAt: instant.optional(), endAt: instant.optional(), dueAt: instant.optional(),
  durationMinutes: z.number().int().positive().max(1440).optional(),
  externalId: z.string().max(700).optional(),
  source: z.enum(["bb", "json", "ai", "image", "manual", "demo", "campus"]),
  evidence: z.string().max(240).optional(),
  needsReview: z.string().max(240).optional(),
});
export const itemSchema = draftSchema.extend({ id: z.string().uuid(), done: z.boolean() });
export type Draft = z.infer<typeof draftSchema>;
export type Item = z.infer<typeof itemSchema>;
export type Category = Draft["category"];
export type Decision = { item?: Item; kind: "duplicate" | "changed" | "possible" | "new"; overlaps: Item[] };

export function localDate(value: string | Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function localClock(value?: string): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}

export function dayShift(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function weekOf(date: string): string {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return dayShift(date, -((weekday + 6) % 7));
}

export function timestamp(date: string, time: string): string {
  return `${date}T${time}:00+08:00`;
}

export function itemDay(draft: Draft): string | undefined {
  const value = draft.dueAt ?? draft.startAt;
  return value ? localDate(value) : draft.date;
}

function realDay(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function draftProblem(draft: Draft): string {
  if (!draftSchema.safeParse(draft).success) return "请检查标题和时间格式。";
  if (draft.date && !realDay(draft.date)) return "请选择有效日期。";
  for (const value of [draft.startAt, draft.endAt, draft.dueAt]) {
    if (value && !realDay(value.slice(0, 10))) return "请选择有效日期。";
  }
  if (draft.type === "deadline" && !draft.dueAt && !draft.date) return "请确认截止日期。";
  if (draft.startAt || draft.endAt) {
    if (!draft.startAt || !draft.endAt) return "请确认开始和结束时间。";
    if (Date.parse(draft.endAt) <= Date.parse(draft.startAt)) return "结束时间需晚于开始时间。";
  } else if (draft.type === "event" && !draft.date) {
    return "请确认安排时间。";
  }
  return draft.needsReview ?? "";
}

export function describeTime(draft: Draft): string {
  const date = itemDay(draft);
  if (!date) return draft.durationMinutes ? `${draft.durationMinutes} 分钟 · 待安排` : "待安排";
  const dateLabel = `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  if (draft.dueAt) return `${dateLabel} ${localClock(draft.dueAt)} 截止`;
  if (draft.startAt && draft.endAt) {
    const endDay = localDate(draft.endAt);
    const endLabel = endDay === date ? "" : `${Number(endDay.slice(5, 7))}月${Number(endDay.slice(8))}日 `;
    return `${dateLabel} ${localClock(draft.startAt)}–${endLabel}${localClock(draft.endAt)}`;
  }
  return `${dateLabel} · ${draft.type === "deadline" ? "截止" : "日期已定"}`;
}

const normalize = (value = "") => value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu, "");
const timeKey = (draft: Draft) => [draft.date, ...[draft.startAt, draft.endAt, draft.dueAt].map(value => value ? Date.parse(value) : "")].join("|");
const contentKey = (draft: Draft) => [normalize(draft.title), normalize(draft.group), draft.type, draft.category, timeKey(draft), draft.durationMinutes].join("|");

function intervalsOverlap(a: Draft, b: Draft): boolean {
  if (a.type === "deadline" || b.type === "deadline" || !a.startAt || !a.endAt || !b.startAt || !b.endAt) return false;
  return Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(b.startAt) < Date.parse(a.endAt);
}

export function review(draft: Draft, items: Item[], ownId?: string): Decision {
  const others = items.filter(item => item.id !== ownId);
  const match = draft.externalId && others.find(item => item.externalId === draft.externalId);
  const identical = others.find(item => contentKey(item) === contentKey(draft)
    && (!draft.externalId || !item.externalId || draft.externalId === item.externalId));
  const similar = draft.type === "study_task" ? undefined : others.find(item =>
    draft.category === item.category && draft.type === item.type && normalize(draft.title) === normalize(item.title)
    && (!draft.group || !item.group || normalize(draft.group) === normalize(item.group))
    && (!draft.externalId || !item.externalId));
  const item = match || identical || similar;
  const overlaps = others.filter(other => other.id !== item?.id && intervalsOverlap(draft, other));
  if (match) return { item: match, kind: contentKey(match) === contentKey(draft) ? "duplicate" : "changed", overlaps };
  if (identical) return { item: identical, kind: "duplicate", overlaps };
  if (similar) return { item: similar, kind: "possible", overlaps };
  return { kind: "new", overlaps };
}

export function readJson(text: string): { drafts: Draft[]; issues: string[] } {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
  const envelope = z.object({ version: z.literal(1), items: z.array(z.record(z.unknown())).min(1).max(1000) });
  const parsed = envelope.safeParse(value);
  if (!parsed.success) throw new Error("请选择版本为 1 且包含 items 列表的 JSON。");
  const drafts: Draft[] = [];
  const issues: string[] = [];
  parsed.data.items.forEach(({ source: _source, date, dueDate, ...item }, index) => {
    const result = draftSchema.safeParse({ ...item, source: "json", date: date ?? dueDate });
    if (result.success) drafts.push(result.data);
    else issues.push(`第 ${index + 1} 项：${result.error.issues[0]?.path.join(".") || "字段"}格式有误。`);
  });
  return { drafts, issues };
}

function icalStamp(value: ICAL.Time): string {
  if (!value.zone || value.zone.tzid === "floating") {
    return `${value.toString()}+08:00`;
  }
  return value.toJSDate().toISOString();
}

export function readIcs(text: string, today = localDate()): Draft[] {
  const calendar = new ICAL.Component(ICAL.parse(text.replace(/^\uFEFF/, "")));
  if (calendar.name !== "vcalendar") throw new Error("文件缺少 VCALENDAR 日历内容。");
  for (const timezone of calendar.getAllSubcomponents("vtimezone")) {
    ICAL.TimezoneService.register(new ICAL.Timezone({ component: timezone }));
  }
  const components = calendar.getAllSubcomponents("vevent");
  const instances = new Map<string, Draft>();
  const overrides = new Map<string, ICAL.Component[]>();
  for (const component of components) {
    const event = new ICAL.Event(component);
    if (!component.hasProperty("recurrence-id")) continue;
    overrides.set(event.uid, [...(overrides.get(event.uid) ?? []), component]);
  }
  function add(event: ICAL.Event, start: ICAL.Time, end: ICAL.Time, original?: ICAL.Time) {
    if (String(event.component.getFirstPropertyValue("status")).toUpperCase() === "CANCELLED") return;
    const date = start.isDate ? start.toString() : undefined;
    const course = event.component.getFirstPropertyValue("categories");
    const title = String(event.summary || "未命名 BB 事项").trim().slice(0, 160);
    const deadline = /截止|到期|due\b|deadline/i.test(title) || (!start.isDate && start.compare(end) === 0 && !event.component.hasProperty("dtend"));
    const externalId = event.uid ? `bb:${event.uid}${original ? `:${original.toString()}` : ""}` : undefined;
    const draft: Draft = {
      title, category: "school", type: deadline ? "deadline" : "event", source: "bb", externalId, date,
      group: typeof course === "string" ? course.slice(0, 100) : undefined,
    };
    if (!date && deadline) draft.dueAt = icalStamp(start);
    if (!date && !deadline) {
      draft.startAt = icalStamp(start);
      if (end.compare(start) > 0) draft.endAt = icalStamp(end);
    }
    instances.set(externalId ?? `missing-uid-${instances.size}`, draft);
  }
  const recurrenceStart = dayShift(today, -60);
  const recurrenceEnd = dayShift(today, 365);
  for (const component of components) {
    if (component.hasProperty("recurrence-id") || !component.hasProperty("dtstart")) continue;
    const event = new ICAL.Event(component);
    if (!event.isRecurring()) { add(event, event.startDate, event.endDate); continue; }
    for (const exception of overrides.get(event.uid) ?? []) event.relateException(exception);
    const iterator = event.iterator();
    for (let index = 0; index < 10000; index++) {
      const occurrence = iterator.next();
      if (!occurrence || occurrence.toString().slice(0, 10) > recurrenceEnd) break;
      if (occurrence.toString().slice(0, 10) < recurrenceStart) continue;
      const detail = event.getOccurrenceDetails(occurrence);
      add(detail.item, detail.startDate, detail.endDate, occurrence);
      if (instances.size > 2000) throw new Error("日历事项太多，请按较小日期范围导出。");
    }
  }
  for (const component of components) {
    if (!component.hasProperty("recurrence-id") || !component.hasProperty("dtstart")) continue;
    const event = new ICAL.Event(component);
    if (!instances.has(`bb:${event.uid}:${event.recurrenceId.toString()}`)) add(event, event.startDate, event.endDate, event.recurrenceId);
  }
  if (!instances.size) throw new Error("这份 ICS 里暂未找到可导入的日历事项。");
  if (instances.size > 2000) throw new Error("日历事项太多，请按较小日期范围导出。");
  return [...instances.values()];
}

export function getOverlapText(first: Draft, second: Draft): string {
  if (!first.startAt || !first.endAt || !second.startAt || !second.endAt) return "";
  const start = new Date(Math.max(Date.parse(first.startAt), Date.parse(second.startAt))).toISOString();
  const end = new Date(Math.min(Date.parse(first.endAt), Date.parse(second.endAt))).toISOString();
  return describeTime({ ...first, startAt: start, endAt: end, dueAt: undefined });
}
