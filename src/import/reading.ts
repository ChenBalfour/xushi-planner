import { dayShift, localDate, timestamp, type Category, type Draft } from "../domain/planner";

const relativeDays: Record<string, number> = { 今天: 0, 今晚: 0, 明天: 1, 明晚: 1, 后天: 2 };
const datePattern = /(?:(\d{4})[-年/])?(0?[1-9]|1[0-2])[-月/](0?[1-9]|[12]\d|3[01])(?!\d)(?:日|号)?/;
const timePattern = /(上午|早上|下午|晚上|中午|晚间)?\s*(\d{1,2})(?:[:：](\d{2})|点(?:(\d{1,2})分?|半)?|时(?:(\d{1,2})分?)?)/g;

function clocks(text: string): string[] {
  let activePeriod = "";
  return [...text.matchAll(timePattern)].flatMap(match => {
    const [, period, hourText, minutes, minuteOfHour, minuteOfTime] = match;
    if (period) activePeriod = period;
    let hour = Number(hourText);
    const minute = Number(minutes ?? minuteOfHour ?? minuteOfTime ?? (match[0].endsWith("半") ? 30 : 0));
    if (/^(下午|晚上|晚间|中午)$/.test(activePeriod) && hour < 12) hour += 12;
    if (minute > 59 || hour > 23) return [];
    return [`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`];
  });
}

export function readNotes(text: string, source: "ai" | "image", today = localDate()): Draft[] {
  return text.split(/\n+|；/).map(line => line.trim()).filter(Boolean).slice(0, 32).flatMap(line => {
    const normalized = line.normalize("NFKC")
      .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, "")
      .replace(/(\d)\s*([年月日号])/g, "$1$2")
      .replace(/([年月])\s*(?=\d)/g, "$1")
      .replace(/(\d)\s*([:/])\s*(?=\d)/g, "$1$2");
    const relative = Object.entries(relativeDays).find(([term]) => normalized.includes(term));
    const absolute = normalized.match(datePattern);
    let date = absolute ? `${absolute[1] ?? today.slice(0, 4)}-${absolute[2].padStart(2, "0")}-${absolute[3].padStart(2, "0")}` : undefined;
    if (!date && relative && source === "ai") date = dayShift(today, relative[1]);
    const timeText = absolute ? normalized.replace(absolute[0], " ") : normalized;
    const [first, second] = clocks(timeText);
    const isDeadline = /截止|到期|提交|\bdue\b|deadline/i.test(normalized);
    const isLearning = /自学|学习|练习|练[\d一二两三四五]|复习|刷题|阅读|背单词/.test(normalized) && !isDeadline;
    const isInternship = /实习|周会|例会|组会|面试|stand.?up/i.test(normalized) && !isLearning;
    const category: Category = isLearning ? "learning" : isInternship ? "internship" : "school";
    if (!date && !isDeadline && !isLearning && !isInternship && !first && !/考试|测验|讲座|会议|活动/.test(normalized)) {
      return [];
    }
    const title = timeText.replace(timePattern, "").replace(/^(今天|今晚|明天|明晚|后天)\s*/, "")
      .replace(/^[\s:：至到~–—\-]+|[\s:：至到~–—\-]+$/g, "").trim().slice(0, 160) || "待确认标题";
    const duration = normalized.match(/(\d+)\s*分钟/);
    const draft: Draft = {
      title, category, type: isDeadline ? "deadline" : isLearning ? "study_task" : "event", source,
      date, durationMinutes: duration ? Math.min(Number(duration[1]), 1440) || undefined : undefined,
      evidence: line.slice(0, 220),
    };
    if (date && first && isDeadline) { draft.dueAt = timestamp(date, first); draft.date = undefined; }
    if (date && first && !isDeadline) {
      draft.startAt = timestamp(date, first);
      if (second) draft.endAt = timestamp(date, second);
      else if (draft.durationMinutes && Number.isFinite(Date.parse(draft.startAt))) draft.endAt = new Date(Date.parse(draft.startAt) + draft.durationMinutes * 60_000).toISOString();
      draft.date = undefined;
    }
    if (!date && !isLearning) draft.needsReview = "请补全日期及可辨认的时间。";
    else if (absolute && !absolute[1] && source === "image") draft.needsReview = "截图未写年份，请核对日期。";
    else if (date && !first && !isDeadline && /晚|上午|下午|中午/.test(normalized)) draft.needsReview = "请确认具体时间或选择全天。";
    const repetitions = isLearning && !date ? normalized.match(/([2-5两二三四五])次/)?.[1] : undefined;
    const count = repetitions ? Number(repetitions) || ({ 两: 2, 二: 2, 三: 3, 四: 4, 五: 5 }[repetitions] ?? 1) : 1;
    return count === 1 ? [draft] : Array.from({ length: count }, (_, index) => ({ ...draft, title: `${draft.title.slice(0, 150)} · 第 ${index + 1} 次` }));
  });
}

export async function readScreenshot(file: File, onProgress: (progress: number) => void) {
  const engine = await import("tesseract.js");
  const { createWorker, PSM } = engine.default ?? engine;
  const worker = await createWorker(["chi_sim", "eng"], 1, {
    logger: message => { if (message.status === "recognizing text") onProgress(Math.round(message.progress * 100)); },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const result = await worker.recognize(file);
    return result.data.text;
  } finally { await worker.terminate(); }
}
