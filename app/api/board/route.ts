import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { boards } from "@/db/schema";
import { draftProblem, itemSchema } from "@/lib/planner";

const options = { "Cache-Control": "private, no-store" };
const incoming = z.object({ revision: z.number().int().nonnegative(), items: z.array(itemSchema).max(2400) });
const denied = () => Response.json({ error: "请先登录。" }, { status: 401, headers: options });

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return denied();
  const row = await getDb().select().from(boards).where(eq(boards.owner, user.userId)).get();
  return Response.json({ revision: row?.revision ?? 0, items: row ? JSON.parse(row.items) : [] }, { headers: options });
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return denied();
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return denied();
  const body = await request.text();
  if (body.length > 650_000) return Response.json({ error: "看板容量不足。" }, { status: 413, headers: options });
  let value: unknown;
  try { value = JSON.parse(body); } catch { return Response.json({ error: "无法读取安排数据。" }, { status: 400, headers: options }); }
  const input = incoming.safeParse(value);
  if (!input.success || input.data.items.some(item => draftProblem(item))
    || new Set(input.data.items.map(item => item.id)).size !== input.data.items.length) {
    return Response.json({ error: "安排的数据格式有误。" }, { status: 400, headers: options });
  }
  const { revision, items } = input.data;
  const next = { revision: revision + 1, items: JSON.stringify(items) };
  const db = getDb();
  const saved = revision === 0
    ? await db.insert(boards).values({ owner: user.userId, ...next }).onConflictDoNothing().returning({ revision: boards.revision })
    : await db.update(boards).set(next).where(and(eq(boards.owner, user.userId), eq(boards.revision, revision))).returning({ revision: boards.revision });
  if (!saved.length) return Response.json({ error: "看板在另一处有更新，请重新检查后再保存。" }, { status: 409, headers: options });
  return Response.json({ revision: next.revision }, { headers: options });
}
