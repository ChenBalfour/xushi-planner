import type { Material, Slot } from "../domain/campus-resolve";

export type DemoKind = "display" | "exam" | "unknown";
export type DemoBundle = {
  kind: DemoKind; label: string; folder: { course: string; term: string };
  message: string; sent: string; materials: Material[];
};

const slot = (section: string, weekday: string, start: string, end: string, ref: string): Slot => ({ section, weekday, start, end, ref });
const base = { ref: "", sheet: false, groups: [], weeks: [], events: [], warnings: [], forTeam: "" };
const signals = { status: "final" as const, courses: ["DEMO101"], slots: [], mondays: [], presentation: false, roster: false, order: false };

export function buildDisplayDemo(week = 11): DemoBundle {
  const materials: Material[] = [
    {
      ...base, title: "展示分组表（已确认）", ref: "示例分组表", sheet: true, forTeam: "",
      signals: { ...signals, status: "final", roster: true },
      groups: [{ value: "7", ref: "第 18 行" }],
    },
    {
      ...base, title: "展示顺序（已确认）", ref: "示例展示顺序", sheet: true, forTeam: "7",
      signals: { ...signals, status: "final", order: true, presentation: true },
      weeks: [{ value: week, ref: "第 3 页" }],
    },
    {
      ...base, title: "展示顺序（修改中）", ref: "共享排期表（修改中）", sheet: true, forTeam: "7",
      signals: { ...signals, status: "hold", order: true, presentation: true },
      weeks: [{ value: week + 1, ref: "第 4 行" }],
    },
    {
      ...base, title: "课程大纲 DEMO101", ref: "示例大纲",
      signals: { ...signals, status: "unknown", slots: [
        slot("T01", "2", "09:00", "11:00", "Tutorial T01"),
        slot("T02", "3", "14:00", "16:00", "Tutorial T02"),
      ] },
    },
    {
      ...base, title: "学期周历", ref: "示例校历",
      signals: { ...signals, status: "final", mondays: ["2026-09-07"] },
    },
  ];
  return {
    kind: "display", label: "虚构示例 · 展示与交稿（W" + week + "）",
    folder: { course: "DEMO101", term: "2026 秋 · 示例" },
    message: "Pre 前一天晚上八点交 PPT\n明晚 19:00-20:00 组会", sent: "2026-11-15",
    materials,
  };
}

export function buildUnknownOrderDemo(): DemoBundle {
  const bundle = buildDisplayDemo(11);
  bundle.kind = "unknown";
  bundle.label = "虚构示例 · 未标定稿的展示顺序";
  bundle.materials = bundle.materials.filter(m => m.title !== "展示顺序（修改中）" && m.title !== "展示顺序（已确认）");
  bundle.materials.splice(1, 0, {
    ...base, title: "展示顺序", ref: "未标版本排期表", sheet: true, forTeam: "7",
    signals: { ...signals, status: "unknown", order: true, presentation: true },
    weeks: [{ value: 11, ref: "第 3 页" }],
  });
  return bundle;
}

export function buildExamDemo(): DemoBundle {
  return {
    kind: "exam", label: "虚构示例 · 完整考试通知",
    folder: { course: "DEMO101", term: "2026 秋 · 示例" }, message: "", sent: "",
    materials: [{
      ...base, title: "期末考试与作业通知", ref: "示例通知",
      signals: { ...signals, status: "final", courses: ["DEMO101"], presentation: false },
      events: [
        { kind: "exam", date: "2026-11-20", start: "09:00", end: "11:00", title: "考试", ref: "第 2 行" },
        { kind: "deadline", date: "2026-11-17", start: "23:59", end: "", title: "作业截止", ref: "第 3 行" },
      ],
    }],
  };
}

export function buildDemo(kind: DemoKind, week = 11): DemoBundle {
  return kind === "exam" ? buildExamDemo() : kind === "unknown" ? buildUnknownOrderDemo() : buildDisplayDemo(week);
}
