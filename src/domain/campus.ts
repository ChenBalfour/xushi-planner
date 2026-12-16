import { dayShift, draftProblem, review, timestamp, type Draft, type Item } from "../domain/planner";
import { parseCampusMessage, validDay, type CampusEvent } from "../import/campus-message";

export const initialPlan = {
  term: "", course: "", assignment: "", section: "", team: "", week: "", firstMonday: "",
  weekday: "3", start: "", end: "", skipped: "", actualDay: "", note: "", groupRef: "", weekRef: "",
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

export function suggest(plan: Plan, message: string, sentOn: string, docs: CampusEvent[], present: boolean) {
  const chat = parseCampusMessage(message, sentOn, plan.team, plan.section);
  const warnings = [...chat.warnings], drafts: Draft[] = [];
  const course = plan.course.trim(), assignment = plan.assignment.trim();
  if (!plan.term.trim() || !course || !assignment) {
    return { drafts, warnings: ["请填写学期、课程和任务名称。"] };
  }
  const key = "campus:" + courseKey(plan);
  function add(id: string, title: string, refs: string[], fields: Partial<Draft> & Pick<Draft, "type">) {
    const draft: Draft = {
      category: "school", group: course, source: "campus", title,
      externalId: key + ":" + id, evidence: refs.filter(Boolean).join(" · "), ...fields,
    };
    const error = draftProblem(draft);
    if (error) warnings.push(title + "：" + error);
    else drafts.push(draft);
  }
  if (present) {
    const day = teachingDay(plan);
    if (!plan.team.trim() || !plan.section.trim()) warnings.push("请确认本次分组和课节班别。");
    else if (!day) warnings.push("请填写教学周、首周周一和有效的停课周，或直接确认实际展示日期。");
    else if (!plan.start || !plan.end || plan.start >= plan.end) warnings.push("请确认课节起止时间。");
    else {
      const refs = [
        plan.groupRef || "手动确认分组", plan.actualDay ? "已确认实际日期" : (plan.weekRef || "本人确认") + " 第 " + Number(plan.week) + " 周",
        plan.section + " 班课节", plan.note.trim(),
      ];
      add("presentation", assignment + " · 第 " + plan.team + " 组（所在课节）", refs, {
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

  const buckets = new Map<string, CampusEvent[]>();
  for (const source of [...docs, ...chat.events]) {
    const id = (source.ref.startsWith("群消息") ? "chat:" : "notice:") + source.kind;
    buckets.set(id, [...(buckets.get(id) || []), source]);
  }
  for (const [id, rows] of buckets) {
    const row = rows[0];
    if (rows.some(s => s.date !== row.date || s.start !== row.start || s.end !== row.end)) {
      warnings.push(row.title + "有多个时间，请分任务导入或先核对冲突。");
      continue;
    }
    const fields = row.kind === "deadline" ? { type: "deadline" as const, ...(row.start ? { dueAt: timestamp(row.date, row.start) } : { date: row.date }) }
      : { type: "event" as const, ...(row.start ? { startAt: timestamp(row.date, row.start), endAt: timestamp(row.date, row.end) } : { date: row.date }) };
    add(id, assignment + " · " + row.title, [row.ref, plan.note.trim()], fields);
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
