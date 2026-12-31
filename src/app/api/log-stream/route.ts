import { z } from "zod";
import { liveSnapshot, subscribeToLogs } from "@/lib/logs/live";
import { pollFile } from "@/lib/logs/poll";
import type { FileSignature } from "@/lib/logs/read";

export const dynamic = "force-dynamic";

const options = z.object({
  lines: z.record(z.string(), z.number().int().min(1).max(1_000_000)).default({}),
  interval: z.number().min(100).max(60_000).default(500),
});

export async function POST(req: Request) {
  const parsed = options.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const { lines, interval } = parsed.data;
  const encoder = new TextEncoder();
  let dispose = () => {};
  let resume = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let pending = false;
      let running = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let config: string | undefined;
      let previousFiles: string | undefined;
      let signatures = new Map<string, FileSignature>();
      const send = (message: string) => controller.enqueue(encoder.encode(message));
      const schedule = () => {
        pending = true;
        if (!closed && !running && timer === undefined && (controller.desiredSize ?? 0) > 0) {
          timer = setTimeout(() => { timer = undefined; void publish(); }, interval);
        }
      };
      const publish = async () => {
        if (closed || (controller.desiredSize ?? 0) <= 0) return;
        pending = false;
        running = true;
        try {
          const current = await liveSnapshot();
          if (closed) return;
          const files = current.files.map(({ path, eff, size }) => ({ path, name: eff.name, group: eff.group, alert: eff.alert, size }));
          const results = await Promise.all(current.files.map((file) =>
            pollFile(file, current.settings, signatures.get(file.path), config !== current.config, lines[file.path])));
          if (closed) return;
          signatures = new Map(results.flatMap((result) => result.sig ? [[result.path, result.sig]] : []));
          config = current.config;
          const fileList = JSON.stringify(files);
          const updates = results.filter((result) => !result.unchanged);
          if (previousFiles !== fileList || updates.length) {
            send(`data: {"files":${fileList},"results":${JSON.stringify(updates)}}\n\n`);
            previousFiles = fileList;
          }
        } catch {
          dispose();
          controller.close();
        } finally {
          running = false;
          if (pending) schedule();
        }
      };
      const unsubscribe = subscribeToLogs(schedule);
      const heartbeat = setInterval(() => {
        if (!closed && !running && !pending && (controller.desiredSize ?? 0) > 0) send(": keepalive\n\n");
      }, 10_000);
      const abort = () => { dispose(); controller.close(); };
      dispose = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearInterval(heartbeat);
        unsubscribe();
        req.signal.removeEventListener("abort", abort);
      };
      // Resume a queued update after the HTTP consumer drains the stream.
      resume = () => { if (pending) schedule(); };
      if (req.signal.aborted) abort();
      else {
        req.signal.addEventListener("abort", abort, { once: true });
        void publish();
      }
    },
    pull() { resume(); },
    cancel() { dispose(); },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
