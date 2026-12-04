import { getChatGPTUser } from "@/app/chatgpt-auth";
import PlannerBoard from "@/components/planner-board";
import { localDate } from "@/lib/planner";

export const dynamic = "force-dynamic";

export default async function Page() {
  const visitor = await getChatGPTUser();
  return <PlannerBoard today={localDate()} cloud={Boolean(visitor)} />;
}
