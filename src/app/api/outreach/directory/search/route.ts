import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/user";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { directoryEnabled } from "@/lib/directory/feature";
import { queries, newTask, step, type Run } from "@/lib/directory/search";
import { visitSite } from "@/lib/directory/public-site";
import type { Item } from "@/lib/directory/model";
import type { Json } from "@/types/database";
export const maxDuration = 60;
const schema = z.object({
  op: z.enum([
    "preview",
    "start",
    "status",
    "pause",
    "resume",
    "cancel",
    "retry",
    "tick",
    "emails",
  ]),
  batch: z.uuid(),
  key: z.string().optional(),
  ceiling: z.number().int().min(0).max(150).optional(),
  price: z.number().nullable().optional(),
});
export async function POST(req: Request) {
  if (!directoryEnabled() || process.env.ENABLE_OTI_SEARCH !== "true")
    return new Response(null, { status: 404 });
  const user = await getCurrentUser();
  if (user.status !== "authenticated" || user.user.id !== process.env.OTI_OWNER_ID)
    return new Response(null, { status: 403 });
  const db = createServiceRoleSupabaseClient();
  if (!db || !req.headers.get("content-type")?.startsWith("application/json"))
    return Response.json({ error: "请检查服务端配置" }, { status: 400 });
  const input = schema.safeParse(await req.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const { op, batch, key } = input.data;
  const owner = user.user.id;
  const timings: string[] = [];
  const record = (name: string, ms: number) => {
    timings.push(name + ";dur=" + ms.toFixed(1));
  };
  function response(data: unknown) {
    return Response.json(data, { headers: { "Server-Timing": timings.join(", ") } });
  }
  async function rpc(action: string, params: object = {}) {
    const start = performance.now();
    const { data, error } = await db!.rpc("oti_step", {
      owner_id: owner,
      bid: batch,
      payload: { op: action, ...params } as Json,
    });
    record(action, performance.now() - start);
    if (error) throw Error("操作失败");
    return data;
  }
  try {
    if (["status", "pause", "cancel"].includes(op)) return Response.json(await rpc(op));
    const readStart = performance.now();
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("directory_request", {
      payload: { op: "items", batch },
    });
    record("items", performance.now() - readStart);
    if (error || !Array.isArray(data)) throw Error();
    const items = (data as unknown as Item[]).filter((i) => !i.undone);
    if (op === "emails") {
      const item = items.find(
        (i) => i.snapshot.key === key && i.applied && i.review?.decision === "已确认官网",
      );
      if (!item?.review) throw Error();
      const start = performance.now();
      const pages = await visitSite(item.review.candidate.url, true);
      record("website", performance.now() - start);
      return response(
        pages.flatMap((p) => p.emails.map((email) => ({ email, source: p.url }))).slice(0, 20),
      );
    }
    const eligible = items.filter(
      (i) => !i.review && !i.snapshot.verified && !i.snapshot.fields.官网,
    );
    const tokens = eligible.flatMap((i) => queries(i.snapshot).map((q) => "search:" + q));
    const configured = Number(process.env.OTI_USD_PER_QUERY);
    const price = Number.isFinite(configured) && configured > 0 ? configured : null;
    const ceiling = Math.min(eligible.length * 3, 150, Number(process.env.OTI_MAX_REQUESTS ?? 150));
    if (!Number.isInteger(ceiling) || ceiling < 0) throw Error();
    if (op === "preview")
      return Response.json({
        count: eligible.length,
        ceiling,
        price,
        hits: await rpc("preview", { tokens }),
      });
    if (!process.env.SERPER_API_KEY?.trim())
      return Response.json({ error: "未配置 SERPER_API_KEY" }, { status: 409 });
    if (op === "start") {
      if (input.data.ceiling !== ceiling || input.data.price !== price || !ceiling) throw Error();
      return Response.json(await rpc("start", { price, ceiling }));
    }
    if (op === "resume" || op === "retry") return Response.json(await rpc(op));
    const run = (await rpc("claim")) as unknown as Run | null;
    if (!run) return Response.json(await rpc("status"));
    const pending = eligible.filter(
      (i) => !run.tasks[i.snapshot.key]?.state || run.tasks[i.snapshot.key].state === "pending",
    );
    const item = pending.find((i) => (run.tasks[i.snapshot.key]?.wait ?? 0) <= Date.now());
    if (!item && !pending.length) return Response.json(await rpc("done", { lease: run.lease }));
    const c = (item ?? pending[0]).snapshot;
    const params = { lease: run.lease, key: c.key };
    const task = { ...newTask(), ...run.tasks[c.key] };
    if (item) await step(c, task, (action, args) => rpc(action, { ...params, ...args }), record);
    return response(await rpc("finish", { ...params, task }));
  } catch {
    return Response.json(
      { error: "请检查迁移、批次状态和访问权限，或等待任务租约释放后继续" },
      { status: 409 },
    );
  }
}
