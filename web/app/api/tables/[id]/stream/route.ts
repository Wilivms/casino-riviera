import { randomUUID } from "node:crypto";
import { fail } from "@/lib/http";
import { svc } from "@/lib/server";
import { readSession } from "@/lib/session";
import { buildEnvelope } from "@/lib/tables";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const STREAM_MS = 280_000;
const POLL_MS = 350;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const tables = svc().tables;
  const initial = await tables.loadState(id);
  if (!initial) return fail(`table ${id} not found`, 404);
  const session = readSession(req);
  const conn = randomUUID();
  const encoder = new TextEncoder();
  const lastEventId = Number(req.headers.get("last-event-id") ?? -1);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const started = Date.now();
      let last = Number.isFinite(lastEventId) && lastEventId >= 0 ? lastEventId : initial.seq - 1;
      let lastBeat = 0;
      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
      });
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      send("retry: 1500\n\n");
      while (!closed && Date.now() - started < STREAM_MS) {
        const now = Date.now();
        if (now - lastBeat > 10_000) {
          await tables.touchSpectator(id, conn, now);
          send(": keep-alive\n\n");
          lastBeat = now;
        }
        const latest = await tables.latestSeq(id);
        if (latest > last) {
          const state = await tables.loadState(id);
          const frames = await tables.framesSince(id, last);
          if (state) {
            const list = frames.length ? frames : [null];
            for (const f of list) {
              const env = await buildEnvelope(tables, id, state, f, session);
              send(`id: ${env.seq}\nevent: snap\ndata: ${JSON.stringify(env)}\n\n`);
              last = Math.max(last, env.seq);
            }
          }
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
      await tables.dropSpectator(id, conn);
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
}
