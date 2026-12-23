import { z } from "zod";
import { directoryEnabled } from "@/lib/directory/feature";
import { getCurrentUser } from "@/lib/auth/user";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isPublicWebsiteUrl } from "@/lib/outreach/parsers";
import { noEmail, score, mockCandidate, type Item } from "@/lib/directory/model";
import type { Json } from "@/types/database";
const fields = z.record(z.string(), z.string().max(32767));
const company = z
  .object({
    key: z.string().regex(/^(OTI-\d+|UK00[12])$/),
    fields,
    raw: fields,
    line: z.number().int(),
    client: z.uuid().optional(),
    logs: z.array(fields),
    version: z.number().int().nonnegative(),
  })
  .refine(
    (c) =>
      c.fields.客户编号 === c.key &&
      !!c.fields.公司名称 &&
      !JSON.stringify(c).includes(".example.invalid"),
  );
const url = z
  .url()
  .refine((v) => isPublicWebsiteUrl(v) && !new URL(v).hostname.endsWith(".invalid"));
const candidate = z.object({
  url,
  evidence: url,
  name: z.string(),
  city: z.string(),
  state: z.string(),
  phone: z.string(),
  street: z.string(),
  freight: z.boolean(),
});
const requestSchema = z.object({
  op: z.enum(["list", "clients", "batches", "items", "import", "create", "review", "undo"]),
  batch: z.uuid().optional(),
  key: z.string().optional(),
  offset: z.number().int().nonnegative().optional(),
  size: z.number().int().positive().optional(),
  country: z.string().optional(),
  q: z.string().optional(),
  status: z.string().optional(),
  all: z.string().optional(),
  missing: z.string().optional(),
  license: z.string().optional(),
  members: z.array(z.string()).min(1).max(50).optional(),
  simulated: z.boolean().optional(),
  rows: z.array(company).max(250).optional(),
  previous: z.unknown().optional(),
  review: z.unknown().optional(),
});
export async function POST(req: Request) {
  if (!directoryEnabled()) return new Response(null, { status: 404 });
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const user = await getCurrentUser();
  if (user.status !== "authenticated") return new Response(null, { status: 401 });
  const db = await createServerSupabaseClient();
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "数据格式不正确，请核对编号及字段" }, { status: 400 });
  const p = parsed.data;
  if (
    (p.op === "create" && (!p.batch || !p.members || p.simulated === undefined)) ||
    (p.op === "import" && !p.rows)
  )
    return new Response(null, { status: 400 });
  if (p.op === "review") {
    const [{ data }, { data: jobs }] = await Promise.all([
      db.rpc("directory_request", { payload: { op: "items", batch: p.batch } }),
      db.rpc("directory_request", { payload: { op: "batches" } }),
    ]);
    const item = (data as unknown as (Item & { external_id: string })[] | null)?.find(
      (i) => i.external_id === p.key,
    );
    const input = z
      .object({
        decision: z.enum([
          noEmail,
          "已确认官网",
          "已确认邮箱",
          "拒绝",
          "暂跳过",
          "未找到",
          "访问失败",
        ]),
        candidate: z.unknown(),
        email: z.string().trim().optional(),
        source: z.string().trim().optional(),
        error: z.string().optional(),
      })
      .safeParse(p.review);
    if (!item || !input.success) return new Response(null, { status: 400 });
    const r = input.data;

    const simulated = (jobs as unknown as { id: string; simulated: boolean }[] | null)?.find(
      (j) => j.id === p.batch,
    )?.simulated;
    if (simulated === undefined) return new Response(null, { status: 409 });
    const chosen = simulated ? mockCandidate(item.snapshot) : r.candidate;
    const confirmation = [noEmail, "已确认官网", "已确认邮箱", "拒绝"].includes(r.decision);
    const valid =
      simulated || !confirmation
        ? candidate.extend({ url: z.string(), evidence: z.string(), email: z.string().optional() })
        : candidate;
    const check = valid.safeParse(chosen);
    if (!check.success)
      return Response.json({ error: "请填写有效的官网和证据网址" }, { status: 400 });
    const email = r.decision === "已确认邮箱";
    if (
      email &&
      (!z.email().safeParse(r.email).success || (!simulated && !url.safeParse(r.source).success))
    )
      return Response.json({ error: "请提供邮箱和公开出处" }, { status: 400 });
    p.review = {
      decision: r.decision,
      candidate: check.data,
      score: score(item.snapshot, check.data),
      time: new Date().toISOString(),
      error: r.error,
      ...(email ? { email: r.email, source: r.source } : {}),
    };
  }
  const { data, error } = await db.rpc("directory_request", { payload: p as Json });
  if (error)
    return Response.json(
      {
        error:
          p.op === "review" &&
          (p.review as { decision: string }).decision === noEmail &&
          error.message.includes("已写回")
            ? "未保存，请先在正式库应用 20261225000000 邮箱状态迁移"
            : /[\u4e00-\u9fff]/.test(error.message)
              ? error.message
              : "操作失败，请刷新并检查个人库迁移",
      },
      { status: 409 },
    );
  return Response.json(data);
}
