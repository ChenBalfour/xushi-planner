import { dayShift, weekOf } from "../domain/planner";

export type CampusEvent = {
  kind: "exam" | "meeting" | "deadline"; date: string; start: string; end: string; title: string; ref: string;
};

export type ChatRelative = { daysBefore: number; cutoff: string; ref: string };
export type ChatFacts = { events: CampusEvent[]; warnings: string[]; relative?: ChatRelative };

const relativeDay = /今天|今晚|明天|明晚|后天|后晚|[本下]周/;

/** Relative weekdays in a message need the original send date. */
export function needsSentDate(text: string) {
  return relativeDay.test(text || "");
}

const digits = "零一二三四五六七八九";
function numeral(s: string) {
  if (s === "两") return "2";
  if (!s.includes("十")) return String(digits.indexOf(s));
  const [a, b] = s.split("十");
  return String((a ? digits.indexOf(a) : 1) * 10 + (b ? digits.indexOf(b) : 0));
}

const pad = (n: number) => String(n).padStart(2, "0");
export function validDay(s: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
}

function times(line: string) {
  let period = /明晚|今晚|后晚|前[一1]晚/.test(line) ? "晚" : "";
  const numeric = line.replace(/[一二三四五六七八九十两]{1,3}(?=点|时|分)/g, numeral);
  return [...numeric.matchAll(/(上午|早上|中午|下午|晚上|晚)?\s*(?<!\d)(\d{1,2})(?:[:：](\d{2})(?!\d)|[点时](?:(\d{1,2})分?|(半))?)/g)]
    .map(m => {
      period = m[1] || period;
      let hour = Number(m[2]);
      const minute = Number(m[3] ?? m[4] ?? (m[5] ? 30 : 0));
      if (/晚|下午|中午/.test(period) && hour < 12) hour += 12;
      return hour < 24 && minute < 60 ? pad(hour) + ":" + pad(minute) : "";
    });
}

function messageDate(line: string, sent: string) {
  const absolute = line.match(/(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?/);
  if (absolute) return absolute[1] + "-" + pad(+absolute[2]) + "-" + pad(+absolute[3]);
  if (!validDay(sent)) return "";
  const weekday = line.match(/(本|下)周([一二三四五六日天])/);
  if (weekday) return dayShift(weekOf(sent), (weekday[1] === "下" ? 7 : 0) + "一二三四五六日".indexOf(weekday[2].replace("天", "日")));
  const rel = line.match(/今天|今晚|明天|明晚|后天|后晚/);
  return rel ? dayShift(sent, "今明后".indexOf(rel[0][0])) : "";
}

export function parseCampusMessage(text: string, sentOn: string, team = "", section = ""): ChatFacts {
  const events: CampusEvent[] = [], warnings: string[] = [];
  const cutoffs = new Map<string, {daysBefore: number; cutoff: string; ref: string}>();
  text.slice(0, 5000).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.normalize("NFKC").trim();
    if (!line) return;
    const ref = "群消息 · 第 " + (i + 1) + " 行";
    const warn = (why: string) => warnings.push(ref + "，" + why);
    if (/[?？]|取消|暂定|延期|改期|是否|要不要|待定|不开了|可以吗|UTC|GMT/i.test(line)) return warn("时间或安排需人工确认。");
    const groups = Array.from(line.matchAll(/(?:第\s*([0-9一二三四五六七八九十两]+)\s*组|(?:group|team)\s*([0-9]+)|\bG(\d+)\b)/gi));
    if (groups.length > 1 || /(?:第|groups?|teams?)\s*\d+\s*[-–—、到至,/]\s*\d+/i.test(line))
      return warn("请先核对消息对应的组号。");
    if (groups.length) {
      const g = groups[0][1] || groups[0][2] || groups[0][3];
      const selected = team.trim().match(/^(?:g|group\s*|第)?(\d+)组?$/i);
      if (!selected || Number(selected[1]) !== Number(/^\d+$/.test(g) ? g : numeral(g)))
        return warn("消息的组号与当前分组不匹配。");
    }
    const sections = line.match(/(?:^|[^a-z0-9])(?:T|L|LAB)\d{1,3}(?![a-z0-9])/gi);
    if (sections?.some(s => s.replace(/^[^a-z0-9]/i, "").toUpperCase() !== section.trim().toUpperCase()))
      return warn("消息的课节班别需要核对。");
    if (/\b[ap]\.?m\.?\b/i.test(line)) return warn("请按 24 小时制确认时间。");
    const clocks = times(line);
    if (clocks.includes("") || clocks.length > 2) return warn("时间不明确。");
    const relative = line.match(/(?:pre(?:sentation)?|汇报|展示|答辩)\s*前\s*([一二三四五六七八九两]|\d{1,2})\s*[天晚日]/i);
    if (relative && /交|发|PPT|材料|初稿/i.test(line)) {
      const daysBefore = Number(/\d/.test(relative[1]) ? relative[1] : numeral(relative[1]));
      if (!daysBefore || clocks.length !== 1) return warn("请补全提前天数和截止时间。");
      cutoffs.set(daysBefore + "/" + clocks[0], {daysBefore, cutoff: clocks[0], ref});
      return;
    }
    const date = messageDate(line, sentOn);
    if (!validDay(date)) return warn("请补消息发送日期或写明年月日。");
    const count = line.match(/今天|今晚|明天|明晚|后天|后晚|[本下]周|(?:\d{4})[年./-]/g);
    if (count?.length !== 1) return warn("请将不同日期拆成多行。");
    const kind = /考试|测验|期中|期末|exam/i.test(line) ? "exam" :
      /组会|会议|开会|meeting/i.test(line) ? "meeting" : /交|截止|发给|due\b|ddl/i.test(line) ? "deadline" : undefined;
    if (!kind) return warn("未找到会议、考试或提交要求。");
    if (kind === "deadline" ? clocks.length > 1 : clocks.length === 1 || clocks[1] <= clocks[0])
      return warn("请补全起止时间或只写一个截止时间。");
    if (!clocks.length && /晚|上午|下午|点|时|:/.test(line)) return warn("时间不完整。");
    events.push({kind, date, start: clocks[0] || "", end: clocks[1] || "", ref,
      title: kind === "exam" ? "考试" : kind === "meeting" ? "小组会议" : "组内交稿"});
  });
  if (cutoffs.size > 1) warnings.push("群内给出了多个相对截止时间，请确认最终要求。");
  return {events, warnings, relative: cutoffs.size === 1 ? [...cutoffs.values()][0] : undefined};
}
