import { agentFailure, json } from "@/lib/agent";
import { bearer, body } from "@/lib/http";
import { svc } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const res = await svc().agents.act(bearer(req), await body(req), Date.now);
    return json(res.body, res.status);
  } catch (e) {
    return agentFailure(e);
  }
}
