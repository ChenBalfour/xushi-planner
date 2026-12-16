import { courseKey, initialPlan, type Plan } from "../domain/campus";
import { itemDay, review, type Draft, type Item } from "../domain/planner";
import type { Facts, Material } from "../domain/campus-resolve";

export const CAMPUS_KEYS = {
  draft: "xushi-campus-draft-v2",
  demo: "xushi-campus-demo-v2",
  chat: "xushi-campus-chat-v1",
  ledger: "xushi-campus-ledger-v1",
  profiles: "xushi-campus-profiles-v2",
} as const;

export type CampusLedger = Record<string, { confirmed?: string; requirement?: string; locked?: boolean }>;
export type ChoiceValue = "skip" | "new" | "update" | "keep" | "keepTitle" | "unlock";
export type ReviewRow = {
  draft: Draft; baseDraft: Draft; item?: Item;
  kind: "new" | "duplicate" | "possible" | "changed" | "revision";
  overlaps: Item[]; locked: boolean; handEdited: boolean; done: boolean; past: boolean;
  linked?: "presentation" | "slides";
  options: { value: ChoiceValue; label: string }[];
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const local = (): StorageLike | undefined => typeof globalThis.localStorage === "undefined" ? undefined : globalThis.localStorage;
const session = (): StorageLike | undefined => typeof globalThis.sessionStorage === "undefined" ? undefined : globalThis.sessionStorage;
const norm = (value = "") => value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const stamp = (value?: string) => value ? String(Date.parse(value)) : "";

export function scheduleKey(draft: Pick<Draft, "date" | "startAt" | "endAt" | "dueAt">) {
  return [draft.date ?? "", stamp(draft.startAt), stamp(draft.endAt), stamp(draft.dueAt)].join("|");
}

export function requirementKey(draft: Pick<Draft, "title" | "group" | "evidence">) {
  return [norm(draft.title), norm(draft.group), norm(draft.evidence)].join("|");
}

export function loadLedger(storage: StorageLike | undefined = local()): CampusLedger {
  try {
    const raw = storage?.getItem(CAMPUS_KEYS.ledger);
    const value = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: CampusLedger = {};
    for (const [key, entry] of Object.entries(value)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const row = entry as Record<string, unknown>;
      out[key] = {
        ...(typeof row.confirmed === "string" ? { confirmed: row.confirmed } : {}),
        ...(typeof row.requirement === "string" ? { requirement: row.requirement } : {}),
        ...(typeof row.locked === "boolean" ? { locked: row.locked } : {}),
      };
    }
    return out;
  } catch { return {}; }
}

export function saveLedger(ledger: CampusLedger, storage: StorageLike | undefined = local()) {
  try { storage?.setItem(CAMPUS_KEYS.ledger, JSON.stringify(ledger)); return true; } catch { return false; }
}

export function setCampusLock(ledger: CampusLedger, item: Item, locked: boolean): CampusLedger {
  if (!item.externalId) return ledger;
  const current = ledger[item.externalId] || {};
  return { ...ledger, [item.externalId]: { ...current, confirmed: scheduleKey(item), requirement: requirementKey(item), locked } };
}

function linkedOf(draft: Draft) {
  if (draft.externalId?.endsWith(":presentation")) return "presentation" as const;
  if (draft.externalId?.endsWith(":slides")) return "slides" as const;
  return undefined;
}

function makeOptions(kind: ReviewRow["kind"], item: Item | undefined, locked: boolean, done: boolean, handEdited: boolean, titleDiff: boolean, overlap: boolean) {
  if (kind === "duplicate") return [];
  const label = (value: ChoiceValue) => {
    if (value === "skip") return "暂时跳过";
    if (value === "new") return overlap ? "确认重叠并新增" : "新增到日历";
    if (value === "keep") return "保留原时间，只更新依据";
    if (value === "keepTitle") return "更新安排，沿用我的标题和完成状态";
    if (value === "unlock") return overlap ? "解除锁定并确认重叠更新" : "解除锁定并按新安排更新";
    if (overlap) return "确认重叠并更新";
    if (handEdited) return "按新安排更新（覆盖手改时间）";
    return done ? "按新安排更新，保留完成状态" : "按新安排更新";
  };
  const values: ChoiceValue[] = ["skip"];
  if (!item) values.push("new");
  else if (kind === "possible") values.push("new", "update");
  else if (locked) values.push("keep", "unlock");
  else {
    values.push("update", "keep");
    if (titleDiff) values.push("keepTitle");
  }
  return values.map(value => ({ value, label: label(value) }));
}

export function reviewDrafts(drafts: Draft[], records: Item[], ledger: CampusLedger, today: string): ReviewRow[] {
  const staged = [...records];
  return drafts.map(draft => {
    const decision = review(draft, staged);
    let kind: ReviewRow["kind"] = decision.kind;
    if (kind === "duplicate" && decision.item && decision.item.externalId === draft.externalId
      && decision.item.source === "campus" && draft.evidence !== decision.item.evidence) kind = "revision";
    if (decision.kind === "new") staged.push({ ...draft, id: draft.externalId || "review:" + staged.length, done: false });
    const item = decision.item;
    const entry = item?.externalId ? ledger[item.externalId] : undefined;
    const locked = Boolean(entry?.locked);
    const handEdited = Boolean(item && entry?.confirmed && scheduleKey(item) !== entry.confirmed);
    const done = Boolean(item?.done);
    const past = Boolean(item && itemDay(item) && itemDay(item)! < today);
    const titleDiff = Boolean(item && item.title !== draft.title);
    const options = makeOptions(kind, item, locked, done, handEdited, titleDiff, decision.overlaps.length > 0);
    return {
      draft, baseDraft: draft, item, kind, overlaps: decision.overlaps,
      locked, handEdited, done, past, linked: linkedOf(draft), options,
    };
  });
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? "campus-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

export function buildCampusChanges(rows: ReviewRow[], records: Item[], choices: Record<string, ChoiceValue>, ledger: CampusLedger) {
  const items = [...records];
  const nextLedger: CampusLedger = { ...ledger };
  const applied: { title: string; choice: ChoiceValue; externalId?: string }[] = [];
  let selected = 0;
  for (const row of rows) {
    const externalId = row.draft.externalId;
    const choice = externalId ? choices[externalId] : undefined;
    if (!externalId || !choice || choice === "skip" || !row.options.some(option => option.value === choice)) continue;
    const draft = row.baseDraft;
    const item = row.item;
    let result: Item | undefined;
    if (choice === "new" || !item) {
      if (choice !== "new") continue;
      result = { ...draft, id: newId(), done: false };
      items.push(result);
    } else {
      const index = items.findIndex(record => record.id === item.id);
      if (index < 0) continue;
      if (choice === "keep") result = { ...item, evidence: draft.evidence };
      else if (choice === "keepTitle") result = { ...draft, id: item.id, done: item.done, title: item.title };
      else result = { ...draft, id: item.id, done: item.done };
      items[index] = result;
    }
    const entry = nextLedger[externalId] || {};
    const locked = choice === "keep" || choice === "keepTitle" ? Boolean(entry.locked) : false;
    nextLedger[externalId] = { ...entry, confirmed: scheduleKey(result), requirement: requirementKey(result), locked };
    applied.push({ title: result.title, choice, externalId });
    selected++;
  }
  return { items, ledger: nextLedger, selected, applied };
}

export function serializeMaterials(materials: Material[]): Omit<Material, "file">[] {
  return materials.map(({ file: _file, ...rest }) => rest);
}

export type InboxSnapshot = { materials: Omit<Material, "file">[]; answers: Facts; folder?: { course: string; term: string }; demo?: string };

export function loadDraft(key: string, storage: StorageLike | undefined = local()): InboxSnapshot | undefined {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return undefined;
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || !Array.isArray(value.materials) || !value.answers || typeof value.answers !== "object") return undefined;
    const materials = value.materials.filter((m: unknown) => {
      if (!m || typeof m !== "object") return false;
      const row = m as Record<string, unknown>;
      return typeof row.ref === "string" && typeof row.title === "string" && row.signals && typeof row.signals === "object";
    });
    const rawAnswers = value.answers as Record<string, unknown>;
    const state = rawAnswers.state && typeof rawAnswers.state === "object" && !Array.isArray(rawAnswers.state) ? rawAnswers.state : {};
    const deferred = rawAnswers.deferred && typeof rawAnswers.deferred === "object" && !Array.isArray(rawAnswers.deferred) ? rawAnswers.deferred : {};
    return {
      materials,
      answers: { ...rawAnswers, state, deferred } as Facts,
      folder: value.folder && typeof value.folder.course === "string" && typeof value.folder.term === "string" ? value.folder : undefined,
      demo: typeof value.demo === "string" ? value.demo : undefined,
    };
  } catch { return undefined; }
}

export function saveDraft(key: string, snapshot: InboxSnapshot, storage: StorageLike | undefined = local()) {
  try { storage?.setItem(key, JSON.stringify(snapshot)); return true; } catch { return false; }
}

export function clearDraft(key: string, storage: StorageLike | undefined = local()) {
  try { storage?.removeItem(key); } catch { /* ignore */ }
}

export function loadChat(storage: StorageLike | undefined = session()): { chat: string; sent: string } {
  try {
    const raw = storage?.getItem(CAMPUS_KEYS.chat);
    const value = raw ? JSON.parse(raw) : {};
    return { chat: typeof value.chat === "string" ? value.chat : "", sent: typeof value.sent === "string" ? value.sent : "" };
  } catch { return { chat: "", sent: "" }; }
}

export function saveChat(chat: string, sent: string, storage: StorageLike | undefined = session()) {
  try { storage?.setItem(CAMPUS_KEYS.chat, JSON.stringify({ chat, sent })); } catch { /* ignore */ }
}

export function clearChat(storage: StorageLike | undefined = session()) {
  try { storage?.removeItem(CAMPUS_KEYS.chat); } catch { /* ignore */ }
}

function durableProfile(plan: Plan): Plan {
  return { ...initialPlan, ...plan, actualDay: "", note: "", groupRef: "", weekRef: "", calendarRef: "", sectionRef: "" };
}

function isPlan(value: unknown): value is Plan {
  if (!value || typeof value !== "object") return false;
  return Object.keys(initialPlan).every(key => typeof (value as Record<string, unknown>)[key] === "string");
}

export function loadProfiles(storage: StorageLike | undefined = local()): Plan[] {
  try {
    const raw = storage?.getItem(CAMPUS_KEYS.profiles);
    const rows = raw ? JSON.parse(raw) : [];
    return Array.isArray(rows) ? rows.filter(isPlan).slice(0, 40).map(durableProfile) : [];
  } catch { return []; }
}

export function rememberProfile(plan: Plan, storage: StorageLike | undefined = local()): Plan[] {
  const rows = loadProfiles(storage);
  const key = courseKey(plan);
  const next = [durableProfile(plan), ...rows.filter(row => courseKey(row) !== key)].slice(0, 40);
  try { storage?.setItem(CAMPUS_KEYS.profiles, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export function forgetProfile(plan: Plan, storage: StorageLike | undefined = local()): Plan[] {
  const key = courseKey(plan);
  const next = loadProfiles(storage).filter(row => courseKey(row) !== key);
  try { storage?.setItem(CAMPUS_KEYS.profiles, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export { session, local };
