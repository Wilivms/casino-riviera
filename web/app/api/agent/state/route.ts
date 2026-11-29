import { agentFailure, json } from "@/lib/agent";
import { bearer } from "@/lib/http";
import { svc } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const run = await svc().agents.runForKey(bearer(req));
    return json(await svc().agents.state(run, Date.now()));
  } catch (e) {
    return agentFailure(e);
  }
}
