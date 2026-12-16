import { courseKey, initialPlan, suggestFromFacts, teachingDay, type Plan } from "../domain/campus";
import { needsSentDate, parseCampusMessage, validDay, type CampusEvent, type ChatFacts } from "../import/campus-message";
import type { Draft } from "../domain/planner";

export type Edition = "unknown" | "hold" | "withdrawn" | "final";
export type Slot = Pick<Plan, "section" | "weekday" | "start" | "end"> & { ref: string };
export type Signals = {
  status: Edition; courses: string[]; slots: Slot[]; mondays: string[];
  presentation: boolean; roster?: boolean; order?: boolean;
};
export type Material = {
  file?: File; filename?: string; title: string; ref: string; sheet: boolean;
  signals: Signals; groups: { value: string; ref: string }[]; weeks: { value: number; ref: string }[];
  events: CampusEvent[]; warnings: string[]; forTeam: string;
};
export type DecisionState = "approved" | "skip" | "later";
export type Facts = {
  state: Record<string, DecisionState>; deferred: Record<string, boolean>;
  term?: string; course?: string; task?: string;
  team?: string; week?: string; firstMonday?: string; actualDay?: string;
  slot?: Slot; sent?: string; note?: string; ignorePre?: boolean;
};
export const emptyFacts = (): Facts => ({ state: {}, deferred: {} });
export type RequestKind = "course" | "edition" | "team" | "week" | "date" | "slot" | "sent";
export type Request = {
  key: string; kind: RequestKind; title: string; why: string;
  source?: { ref: string; title: string }; options?: string[]; slots?: Slot[];
};
export type WaitingKind = "hold" | "unknown" | "later" | "withdrawn" | "ignored" | "other-course";
export type WaitingItem = { ref: string; title: string; kind: WaitingKind; detail: string; candidates: string[] };
export type Resolution = {
  plan: Plan; chat: ChatFacts; question?: Request; deferred: Request[];
  pre: boolean; orderHeld: boolean; ready: boolean;
  result: { drafts: Draft[]; warnings: string[] };
  waiting: WaitingItem[]; ignored: WaitingItem[]; teams: string[];
  team?: string; slot?: Slot; day: string; week?: string;
};

const unique = <T,>(items: T[]) => Array.from(new Set(items));
const norm = (value = "") => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const normCourse = (value = "") => value.toUpperCase().replace(/\s+/g, "");
const RESERVED_COURSES = new Set(["WEEK", "TERM", "ROOM", "PAGE", "YEAR", "FALL", "TIME", "SPRING", "SUMMER", "GROUP", "TEAM", "TUTORIAL", "LAB", "TUT"]);
const coursePattern = /(?<![a-z0-9])([A-Z]{2,4}) ?(\d{3,4})(?![a-z0-9])/gi;
export const slotLabel = (slot: Slot) => slot.section + " · 周" + "一二三四五六日"[Number(slot.weekday) - 1] + " " + slot.start + "–" + slot.end;

function shortHash(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function courseCodes(text: string) {
  const found: string[] = [];
  for (const match of (text || "").matchAll(coursePattern)) {
    const code = normCourse(match[1]) + match[2];
    if (!RESERVED_COURSES.has(normCourse(match[1])) && !found.includes(code)) found.push(code);
  }
  return found;
}

export function personalTeam(text: string) {
  const matches = Array.from((text || "").matchAll(/我(?:是|在|属于|分到|被分到)?\s*第?\s*([1-9]\d?|[一二三四五六七八九])\s*组/g));
  const ids = unique(matches.map(match => /^\d+$/.test(match[1]) ? match[1] : String("零一二三四五六七八九".indexOf(match[1]))));
  return ids.length === 1 ? ids[0] : "";
}

export function materialDecision(m: Material, answers: Facts): "withdrawn" | "approved" | "skip" | "later" | "hold" | "unknown" | "use" {
  if (m.signals.status === "withdrawn") return "withdrawn";
  const chosen = answers.state[m.ref];
  if (chosen) return chosen;
  if (m.signals.status === "hold") return "hold";
  // Only schedule tables need an explicit final marker before they drive dates.
  // A roster or course outline without that marker can still be read and used.
  if (m.sheet && (m.signals.order || m.signals.presentation) && m.signals.status !== "final") return "unknown";
  return "use";
}

const materialLabel = (m: Material, answers: Facts) => m.ref + (answers.state[m.ref] === "approved" ? " 本人核实" : "");
const appliesTo = (m: Material, course: string) => !course || !m.signals.courses.length || m.signals.courses.some(value => normCourse(value) === normCourse(course));

function candidateLabels(m: Material) {
  const labels: string[] = [];
  if (m.weeks.length) labels.push(...m.weeks.map(w => "第 " + w.value + " 周"));
  if (m.groups.length) labels.push(...m.groups.map(g => "第 " + g.value + " 组"));
  if (m.signals.mondays.length) labels.push(...m.signals.mondays.map(day => "首周周一 " + day));
  return unique(labels).slice(0, 5);
}

function waitingItem(m: Material, decision: string, hasFinalSource: boolean): WaitingItem {
  const candidates = candidateLabels(m);
  if (decision === "hold") return {
    ref: m.ref, title: m.title, kind: "hold", candidates,
    detail: hasFinalSource ? "已有可用定稿，这份仍在修改的表暂不采用。" : "材料标明还在修改，暂不采用；核实为定稿后才会用来排期。",
  };
  if (decision === "unknown") return {
    ref: m.ref, title: m.title, kind: "unknown", candidates,
    detail: hasFinalSource ? "已有可用定稿，这份未标定稿的表暂不采用。" : "没有版本标记，先不采用；确认是否定稿后再排期。",
  };
  return { ref: m.ref, title: m.title, kind: "later", candidates, detail: "你选择了稍后核实，暂不采用。" };
}

export async function readMaterial(file: File, title: string, ref: string, student = "", name = "", team = ""): Promise<Material> {
  if (!file.size || file.size > 12 * 1024 * 1024) throw new Error("文件为空或超过 12 MB");
  const sheet = /\.(csv|xlsx)$/i.test(file.name);
  const response = await fetch("/xushi-local/extract", {
    method: "POST", body: file,
    headers: {
      "Content-Type": "application/octet-stream", "X-Xushi-Request": "1",
      "X-Student": sheet ? encodeURIComponent(student.trim()) : "",
      "X-Name": sheet ? encodeURIComponent(name.trim()) : "",
      "X-Group": encodeURIComponent(team.trim()),
      "X-Material": encodeURIComponent(title.slice(0, 180)),
      "X-Suffix": file.name.slice(file.name.lastIndexOf(".")).toLowerCase(),
    },
  });
  const out = await response.json();
  if (!response.ok || !out.signals) throw new Error(out.error || "无法读取资料，请重启本机服务。");
  return { ...out, file, filename: file.name, title, ref, sheet, forTeam: team.trim() };
}

export function resolveMaterials(
  materials: Material[], chatText: string, answers: Facts,
  folder: { course: string; term: string } | undefined, profiles: Plan[],
): Resolution {
  const chatTrim = (chatText || "").slice(0, 5000);
  const dec = (m: Material) => materialDecision(m, answers);
  const allPending = materials.filter(m => ["unknown", "hold", "later"].includes(dec(m)));
  const allActive = materials.filter(m => ["use", "approved"].includes(dec(m)));
  const roughChat = parseCampusMessage(chatTrim, answers.sent?.trim() || "", "", "");
  const hasSchedule = materials.some(m => ["use", "approved", "unknown", "hold", "later"].includes(dec(m))
    && (m.signals.presentation || m.signals.order || m.weeks.length > 0));
  const chatPre = /(?:pre(?:sentation)?|展示|答辩|汇报)/i.test(chatTrim) && /(?:交|提交|PPT|材料|初稿)/i.test(chatTrim);
  const pre = !answers.ignorePre && !!(roughChat.relative || hasSchedule || chatPre);

  const folderCourse = folder?.course?.trim() || "";
  const courseOptions = unique([
    ...(folderCourse ? [normCourse(folderCourse)] : []),
    ...allActive.flatMap(m => m.signals.courses.map(normCourse)),
    ...courseCodes(chatTrim),
  ]);
  const requestedCourse = answers.course?.trim() || folderCourse;
  const course = requestedCourse
    ? (courseOptions.find(option => normCourse(option) === normCourse(requestedCourse)) || requestedCourse)
    : (courseOptions.length === 1 ? courseOptions[0] : "");
  const multiCourse = !course && courseOptions.length > 1;
  const termBase = answers.term?.trim() || folder?.term?.trim() || "";

  if (multiCourse) {
    const question: Request = {
      key: "course:" + courseOptions.join("|"), kind: "course",
      title: "这次整理哪门课？", why: "资料里出现了多个课程代码；选定后只使用这门课的材料。",
      options: courseOptions,
    };
    const deferred = answers.deferred[question.key] ? [question] : [];
    return {
      plan: { ...initialPlan, term: termBase, course: "", assignment: "", weekday: "" }, chat: roughChat,
      question: deferred.length ? undefined : question, deferred, pre, orderHeld: false, ready: false,
      result: { drafts: [], warnings: [] },
      waiting: allPending.map(m => waitingItem(m, dec(m), false)), ignored: [], teams: [], day: "",
    };
  }

  const scope = allActive.filter(m => appliesTo(m, course));
  const pendingRelevant = allPending.filter(m => appliesTo(m, course));
  const label = (m: Material) => materialLabel(m, answers);
  const known = course ? profiles.filter(profile => normCourse(profile.course) === normCourse(course)
    && (!termBase || !profile.term || profile.term === termBase)) : [];
  const profileAssignments = unique(known.map(profile => profile.assignment.trim()).filter(Boolean));
  const rememberedTask = pre && !answers.task?.trim() && profileAssignments.length === 1 ? profileAssignments[0] : "";
  const groups = scope.flatMap(m => m.groups.map(group => ({ value: group.value, ref: label(m) + " " + group.ref })));
  const teams = unique(groups.map(group => group.value).filter(Boolean));
  const supplied = personalTeam(chatTrim);
  const assignmentHint = answers.task?.trim() || rememberedTask || (pre ? "小组展示" : "");
  const profileTeams = unique(known.filter(profile => profile.team && (!assignmentHint || profile.assignment === assignmentHint)).map(profile => profile.team));
  const profileTeam = profileTeams.length === 1 ? profileTeams[0] : "";
  const team = answers.team?.trim() || (supplied && (!teams.length || teams.every(value => value === supplied))
    ? supplied : (!supplied && teams.length === 1 ? teams[0] : (!supplied && !teams.length ? profileTeam : "")));

  const materialSlots = scope.flatMap(m => m.signals.slots.map(slot => ({ ...slot, ref: label(m) + " " + slot.ref })));
  const profileSlots = known.flatMap(profile => profile.section && profile.start && profile.end && profile.start < profile.end
    ? [{ section: profile.section, weekday: profile.weekday, start: profile.start, end: profile.end, ref: "本机已保存的课节" }] : []);
  const candidates = Array.from(new Map([...materialSlots, ...profileSlots].map(slot => [slotLabel(slot), slot])).values());
  const matchedProfile = profileSlots.find(profileSlot => materialSlots.some(slot => slotLabel(slot) === slotLabel(profileSlot)));
  const preferredSlot = matchedProfile ? (materialSlots.find(slot => slotLabel(slot) === slotLabel(matchedProfile)) || matchedProfile) : undefined;
  const slot = answers.slot?.section ? answers.slot : preferredSlot || (candidates.length === 1 ? candidates[0] : undefined);

  const weekRows = scope.flatMap(m => (m.forTeam === team || !m.forTeam)
    ? m.weeks.map(week => ({ value: String(week.value), ref: label(m) + " " + week.ref })) : []);
  const weekOptions = unique(weekRows.map(row => row.value));
  const week = answers.week?.trim() || (weekOptions.length === 1 ? weekOptions[0] : "");

  const materialMondays = unique(scope.flatMap(m => m.signals.mondays));
  const profileMondays = unique(known.map(profile => profile.firstMonday).filter(Boolean));
  const rawFirstMonday = answers.firstMonday?.trim()
    || (materialMondays.length === 1 ? materialMondays[0] : (materialMondays.length === 0 && profileMondays.length === 1 ? profileMondays[0] : ""));
  const firstMonday = validDay(rawFirstMonday) && new Date(rawFirstMonday + "T00:00:00Z").getUTCDay() === 1 ? rawFirstMonday : "";
  const actualDay = answers.actualDay && validDay(answers.actualDay) ? answers.actualDay : "";
  const mondayMaterial = firstMonday ? scope.find(m => m.signals.mondays.includes(firstMonday)) : undefined;
  const calendarRef = !firstMonday || actualDay ? ""
    : answers.firstMonday?.trim() ? "本人确认首周 " + firstMonday
    : mondayMaterial ? materialLabel(mondayMaterial, answers) + " " + firstMonday
    : "本机已保存的周历 " + firstMonday;

  const activeOrder = scope.some(m => m.signals.order || m.signals.presentation || m.weeks.length > 0);
  const pendingOrder = pendingRelevant.find(m => m.signals.order || m.signals.presentation);
  const unknownOrder = pendingRelevant.find(m => dec(m) === "unknown" && (m.signals.order || m.signals.presentation));
  const orderHeld = pre && !activeOrder && !!pendingOrder;

  const chat = parseCampusMessage(chatTrim, answers.sent?.trim() || "", team, slot?.section || "");
  const docs = scope.flatMap(m => m.events.map(event => ({ ...event, ref: label(m) + " " + event.ref })));

  const questions: Request[] = [];
  const ask = (question: Request) => { if (!questions.some(item => item.key === question.key)) questions.push(question); };
  if (pre && !activeOrder && unknownOrder) {
    ask({
      key: "edition:" + unknownOrder.ref, kind: "edition",
      title: "这份展示安排已经定稿了吗？",
      why: unknownOrder.title + " 没有版本标记。确认后才会用它推算展示和交稿时间。",
      source: { ref: unknownOrder.ref, title: unknownOrder.title },
    });
  }
  if (pre && !orderHeld && !team) {
    const options = unique([...teams, ...(supplied ? [supplied] : [])]);
    ask({
      key: "team:" + shortHash(options.join("|")), kind: "team",
      title: teams.length ? "分组信息不一致，你实际在哪一组？" : "你在第几组？",
      why: teams.length ? "资料里的组号不一致；确认后只采用对应的展示周。" : "展示顺序按小组安排。填组号后，我会查对应的展示周。",
      options,
    });
  }
  if (pre && !orderHeld && team && !actualDay && weekOptions.length > 1 && !week) {
    ask({
      key: "week:" + team + ":" + shortHash(weekOptions.join("|")), kind: "week",
      title: "第 " + team + " 组有两个以上展示周，哪周有效？",
      why: weekRows.map(row => row.ref + " · 第 " + row.value + " 周").join("，"),
      options: weekOptions,
    });
  }
  if (pre && !orderHeld && team && !actualDay && (!week || !firstMonday)) {
    ask({
      key: "date:" + team + ":" + week + ":" + firstMonday, kind: "date",
      title: "这次展示的实际日期是哪天？",
      why: week ? "已查到第 " + week + " 周，但缺少唯一的开学周历。知道日期就可以直接填。" : "现有材料没给出可确认的展示周。可以补资料，或直接告诉我日期。",
    });
  }
  if (pre && !orderHeld && team && !slot) {
    ask({
      key: "slot:" + team + ":" + shortHash(candidates.map(slotLabel).join("|")), kind: "slot",
      title: candidates.length ? "你上哪一节课？" : "展示所在课节是什么时间？",
      why: candidates.length ? "同一份课表有多个班别，选你的那一个。" : "只需要当次课的起止时间。",
      slots: candidates,
    });
  }
  if (!answers.sent?.trim() && needsSentDate(chatTrim)) {
    ask({
      key: "sent:" + shortHash(chatTrim), kind: "sent",
      title: "这条消息是哪天发的？", why: "相对日期要按发送日计算，不能按今天推算。",
    });
  }
  const deferred = questions.filter(question => answers.deferred[question.key]);
  const question = questions.find(question => !answers.deferred[question.key]);

  const eventTitles = unique([...docs, ...chat.events].map(event => event.title));
  const assignment = answers.task?.trim() || rememberedTask || (pre ? "小组展示" : (eventTitles.length === 1 ? eventTitles[0] : "课程安排"));
  const displayCourse = course || "未命名课程";
  const earliest = docs[0]?.date || chat.events[0]?.date || actualDay || firstMonday || "";
  const term = termBase || earliest.slice(0, 4) || "未分学期";
  const groupRef = answers.team?.trim() ? "本人确认组号" : (team && team === supplied ? "本人消息" : groups.find(group => group.value === team)?.ref || "");
  const weekRef = answers.week?.trim() ? "本人确认周次" : weekRows.find(row => row.value === week)?.ref || "";
  const plan: Plan = {
    ...initialPlan, term, course: displayCourse, assignment, team, week,
    firstMonday, actualDay, weekday: slot?.weekday || "", section: slot?.section || "",
    start: slot?.start || "", end: slot?.end || "", groupRef, weekRef, calendarRef, sectionRef: slot?.ref || "", note: answers.note?.trim() || "",
  };
  const day = teachingDay(plan);
  const ready = pre && !orderHeld && !!team && !!slot && !!day;
  const result = suggestFromFacts(plan, answers.ignorePre ? { ...chat, relative: undefined } : chat, docs, ready);
  const warnings = [...result.warnings];
  if ((materials.length || chatTrim.trim()) && !course && !folderCourse) warnings.push("未识别到课程名称，先按「未命名课程」整理。");

  const editionRefs = new Set(questions.filter(item => item.kind === "edition").map(item => item.source?.ref).filter(Boolean));
  const waiting = pendingRelevant.filter(m => !editionRefs.has(m.ref)).map(m => waitingItem(m, dec(m), activeOrder));
  const ignored: WaitingItem[] = [];
  for (const m of materials) {
    const decision = dec(m);
    if (decision === "withdrawn") ignored.push({ ref: m.ref, title: m.title, kind: "withdrawn", detail: "材料标明已撤回或作废，未采用。", candidates: [] });
    else if (decision === "skip") ignored.push({ ref: m.ref, title: m.title, kind: "ignored", detail: "你已忽略这份材料。", candidates: [] });
    else if (!appliesTo(m, course)) ignored.push({
      ref: m.ref, title: m.title, kind: "other-course", candidates: [],
      detail: m.signals.courses.length ? "属于其他课程（" + m.signals.courses.join("、") + "），未采用。" : "不属于当前课程，未采用。",
    });
  }

  return {
    plan, chat, question, deferred, pre, orderHeld, ready,
    result: { drafts: result.drafts, warnings },
    waiting, ignored, teams, team, slot, day, week,
  };
}
