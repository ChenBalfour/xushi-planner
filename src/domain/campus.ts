import { dayShift, draftProblem, review, timestamp, type Draft, type Item } from "../domain/planner";
import { parseCampusMessage, validDay, type CampusEvent, type ChatFacts } from "../import/campus-message";

export const initialPlan = {
  term: "", course: "", assignment: "", section: "", team: "", week: "", firstMonday: "",
  weekday: "3", start: "", end: "", skipped: "", actualDay: "", note: "", groupRef: "", weekRef: "", calendarRef: "", sectionRef: "",
};
export type Plan = typeof initialPlan;
export const demoPlan: Plan = {
  ...initialPlan, term: "2026 秋", course: "DEMO101", assignment: "小组展示", section: "T02",
  team: "7", week: "11", firstMonday: "2026-09-07", start: "14:00", end: "16:00",
  groupRef: "示例分组表 · 第 18 行", weekRef: "示例展示顺序 · 第 3 页",
};
export const demoText = "Pre 前一天晚上八点交 PPT\n明晚 19:00-20:00 组会";
export const localFiles = () => document.querySelector('meta[name="xushi-local"]')?.getAttribute("content") === "yes"
  && location.hostname === "127.0.0.1";
export const courseKey = (p: Plan) => [p.term, p.course, p.assignment]
  .map(s => s.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ")).map(encodeURIComponent).join(":");

export function teachingDay(plan: Plan): string {
  if (plan.actualDay) return validDay(plan.actualDay) ? plan.actualDay : "";
  const n = Number(plan.week), weekday = Number(plan.weekday);
  if (!Number.isInteger(n) || n < 1 || n > 60 || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) return "";
  if (!validDay(plan.firstMonday) || new Date(plan.firstMonday + "T00:00:00Z").getUTCDay() !== 1) return "";
  const skip = new Set(plan.skipped.split(/[,，、\s]/).filter(Boolean));
  if ([...skip].some(d => !validDay(d) || d <= plan.firstMonday || new Date(d + "T00:00:00Z").getUTCDay() !== 1)) return "";
  let monday = plan.firstMonday;
  for (let current = 1; current < n;) {
    monday = dayShift(monday, 7);
    if (!skip.has(monday)) current++;
  }
  return dayShift(monday, weekday - 1);
}

const normalizeText = (value = "") => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

// Events keep a stable identity across reschedules and repeats. The date and time are
// deliberately absent: changing them must update the same item, not create another one.
function shortHash(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function eventId(source: CampusEvent, seq: Map<string, number>) {
  const origin = source.ref.startsWith("群消息") ? "chat" : "notice";
  const base = origin + ":" + source.kind + ":" + shortHash(normalizeText(source.ref) + "|" + normalizeText(source.title));
  const count = seq.get(base) ?? 0;
  seq.set(base, count + 1);
  return count ? base + ":" + count : base;
}

export function suggest(plan: Plan, message: string, sentOn: string, docs: CampusEvent[], present: boolean) {
  return suggestFromFacts(plan, parseCampusMessage(message, sentOn, plan.team, plan.section), docs, present);
}

export function suggestFromFacts(plan: Plan, chat: ChatFacts, docs: CampusEvent[], present: boolean) {
  const warnings = [...chat.warnings], drafts: Draft[] = [];
  const course = plan.course.trim(), assignment = plan.assignment.trim();
  if (!plan.term.trim() || !course || !assignment) {
    return { drafts, warnings: ["请填写学期、课程和任务名称。"] };
  }
  const key = "campus:" + courseKey(plan);
  function add(id: string, title: string, refs: string[], fields: Partial<Draft> & Pick<Draft, "type">) {
    const draft: Draft = {
      category: "school", group: course, source: "campus", title,
      externalId: key + ":" + id, evidence: refs.filter(Boolean).join(" · ").slice(0, 240), ...fields,
    };
    const error = draftProblem(draft);
    if (error) warnings.push(title + "：" + error);
    else drafts.push(draft);
  }
  if (present) {
    const day = teachingDay(plan);
    const team = plan.team.trim(), section = plan.section.trim();
    if (!team || !section) warnings.push("请确认本次分组和课节班别。");
    else if (!day) warnings.push("请填写教学周、首周周一和有效的停课周，或直接确认实际展示日期。");
    else if (!plan.start || !plan.end || plan.start >= plan.end) warnings.push("请确认课节起止时间。");
    else {
      const refs = [
        plan.groupRef || "手动确认分组", plan.actualDay ? "已确认实际日期" : (plan.weekRef || "本人确认") + " 第 " + Number(plan.week) + " 周",
        plan.calendarRef, section + " 班课节", plan.sectionRef, plan.note.trim(),
      ];
      add("presentation", assignment + " · 第 " + team + " 组（所在课节）", refs, {
        type: "event", startAt: timestamp(day, plan.start), endAt: timestamp(day, plan.end),
      });
      if (chat.relative) {
        const {daysBefore, cutoff, ref} = chat.relative;
        add("slides", assignment + " · 组内交稿", [...refs, ref + " 提前 " + daysBefore + " 天"], {
          type: "deadline", dueAt: timestamp(dayShift(day, -daysBefore), cutoff),
        });
      }
    }
  } else if (chat.relative) warnings.push("组内相对截止需要先确定展示日期。");

  const seq = new Map<string, number>();
  for (const source of [...docs, ...chat.events]) {
    const fields = source.kind === "deadline" ? { type: "deadline" as const, ...(source.start ? { dueAt: timestamp(source.date, source.start) } : { date: source.date }) }
      : { type: "event" as const, ...(source.start ? { startAt: timestamp(source.date, source.start), endAt: timestamp(source.date, source.end) } : { date: source.date }) };
    add(eventId(source, seq), source.title, [source.ref, plan.note.trim()], fields);
  }
  return {drafts, warnings};
}

// A schedule sheet can precede the roster in a multi-file selection.
// Retry only unresolved sheets once, after a group has actually been found.
export async function readInOrder<T>(files:T[], read:(file:T, index:number)=>Promise<boolean>, hasTeam:()=>boolean) {
  const deferred: number[] = [];
  for (const [i,file] of files.entries()) {
    if (await read(file,i)) deferred.push(i);
  }
  if (hasTeam()) for (const i of deferred) await read(files[i],i);
}

export function reviseItem(item: Item, draft: Draft, choice: string): Item {
  if (choice === "keep") return {...item, evidence: draft.evidence};
  return {...draft, id: item.id, done: item.done, title: choice === "keepTitle" ? item.title : draft.title};
}

export function inspectDrafts(drafts: Draft[], records: Item[]) {
  const staged = [...records];
  return drafts.map(draft => {
    const decision = review(draft, staged);
    const item = decision.item;
    const kind = decision.kind === "duplicate" && item?.externalId === draft.externalId &&
      item?.source === "campus" && draft.evidence !== item.evidence ? "revision" : decision.kind;
    if (decision.kind === "new") staged.push({...draft, id: draft.externalId!, done: false});
    return {draft, ...decision, kind};
  });
}
