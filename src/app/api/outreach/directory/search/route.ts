import { pickBestAutoEmail, rankEmails } from "@/lib/directory/email-priority";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/user";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { directoryEnabled } from "@/lib/directory/feature";
import {
  evaluate,
  queries,
  newTask,
  runCompanyTask,
  type Run,
  type Task,
} from "@/lib/directory/search";
import { visitSite } from "@/lib/directory/public-site";
import { autoMatch, score, noEmail, type Item } from "@/lib/directory/model";
import type { Json } from "@/types/database";
export const maxDuration = 60;
const BATCH_CONCURRENCY = 5;
const TICK_BUDGET_MS = 28_000;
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
    "backfill",
    "emails",
  ]),
  auto: z.boolean().optional(),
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
  class StepError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "StepError";
    }
  }
  function formatRpcError(action: string, message: string): string {
    if (message.includes("Expired lease")) {
      return "上一个搜索任务租约尚未释放（或本次超时），请稍等几秒后点「继续搜索」";
    }
    if (message.includes("Invalid batch")) {
      return "批次不存在、无访问权限，或该批次为模拟测试批次";
    }
    if (message.includes("Invalid transition")) {
      return "当前批次状态已变化，不支持重复执行该操作，请刷新状态后继续";
    }
    if (/does not exist|Could not find the function|permission denied/i.test(message)) {
      return `数据库缺少 OTI 搜索迁移（${action}），请先同步 20261224000000_oti_search.sql`;
    }
    return `搜索任务执行异常（${action}：${message.slice(0, 120)}）`;
  }
  async function rpc(action: string, params: object = {}) {
    const start = performance.now();
    const { data, error } = await db!.rpc("oti_step", {
      owner_id: owner,
      bid: batch,
      payload: { op: action, ...params } as Json,
    });
    record(action, performance.now() - start);
    if (error) throw new StepError(formatRpcError(action, error.message || "操作失败"));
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
    if (error || !Array.isArray(data)) {
      throw new StepError(
        error?.message
          ? `读取批次企业列表失败（${error.message.slice(0, 120)}）`
          : "读取批次企业列表失败，请刷新页面重新登录",
      );
    }
    const items = (data as unknown as Item[]).filter((i) => !i.undone);
    if (op === "emails") {
      const item = items.find(
        (i) =>
          i.snapshot.key === key &&
          i.applied &&
          (i.review?.decision === "已确认官网" || i.review?.decision === noEmail),
      );
      if (!item?.review) throw Error();
      const start = performance.now();
      const pages = await visitSite(item.review.candidate.url, true);
      record("website", performance.now() - start);
      return response(
        rankEmails(
          pages.flatMap((p) => p.emails.map((email) => ({ email, source: p.url }))),
          item.review.candidate.url,
        ).slice(0, 20),
      );
    }
    const eligible = items.filter(
      (i) => !i.review && !i.snapshot.verified && !i.snapshot.fields.官网,
    );

    async function applyMatch(run: Run, id: string) {
      const target = eligible.find((i) => i.snapshot.key === id);
      const task = run.tasks[id];
      let best = task?.findings?.[0];
      if (
        !target ||
        task?.state !== "待复核" ||
        !best ||
        !autoMatch(target.snapshot, best.candidate) ||
        !["running", "done"].includes(run.status)
      )
        return {};
      try {
        if (!best.emailOptions) {
          const url = best.candidate.url;
          best = evaluate(target.snapshot, url, await visitSite(url, false));
          if (!autoMatch(target.snapshot, best.candidate)) return { manual: true };
        }
        const siteReview = {
          decision: "已确认官网",
          candidate: best.candidate,
          score: score(target.snapshot, best.candidate),
          time: new Date().toISOString(),
          emailOptions: best.emailOptions,
          error: "自动核验",
        };
        const savedSite = await client.rpc("directory_request", {
          payload: { op: "review", batch, key: id, previous: null, review: siteReview } as Json,
        });
        if (savedSite.error || !Array.isArray(savedSite.data)) return { manual: true };
        let updatedItem = (savedSite.data as unknown as Item[]).find((i) => i.snapshot.key === id);
        const sitePrev = updatedItem?.review ?? siteReview;

        // 同域最优邮箱自动落库；未找到任何公开邮箱则自动归类为「仅官网 · 无公开邮箱」
        const bestEmail = pickBestAutoEmail(best.emailOptions ?? [], best.candidate.url);
        if (bestEmail) {
          const emailReview = {
            ...siteReview,
            decision: "已确认邮箱",
            email: bestEmail.email,
            source: bestEmail.source || best.candidate.url,
            time: new Date().toISOString(),
            error: "自动提取邮箱",
          };
          const savedEmail = await client.rpc("directory_request", {
            payload: {
              op: "review",
              batch,
              key: id,
              previous: sitePrev,
              review: emailReview,
            } as Json,
          });
          if (!savedEmail.error && Array.isArray(savedEmail.data)) {
            updatedItem = (savedEmail.data as unknown as Item[]).find((i) => i.snapshot.key === id);
          }
        } else if ((best.emailOptions ?? []).length === 0) {
          const noEmailReview = {
            decision: noEmail,
            candidate: best.candidate,
            score: siteReview.score,
            time: new Date().toISOString(),
            emailOptions: [],
            error: "官网未公开邮箱",
          };
          const savedNoEmail = await client.rpc("directory_request", {
            payload: {
              op: "review",
              batch,
              key: id,
              previous: sitePrev,
              review: noEmailReview,
            } as Json,
          });
          if (!savedNoEmail.error && Array.isArray(savedNoEmail.data)) {
            updatedItem = (savedNoEmail.data as unknown as Item[]).find(
              (i) => i.snapshot.key === id,
            );
          }
        }

        return { updated: updatedItem };
      } catch {
        return { manual: true };
      }
    }
    if (op === "backfill" && key) {
      const status = (await rpc("status")) as unknown as Run;
      if (status.status !== "done") throw Error();
      return response(await applyMatch(status, key));
    }
    const tokens = eligible.flatMap((i) => queries(i.snapshot).map((q) => "search:" + q));
    const configured = Number(process.env.OTI_USD_PER_QUERY);
    const price = Number.isFinite(configured) && configured > 0 ? configured : null;
    const ceiling = Math.min(eligible.length * 3, 150, Number(process.env.OTI_MAX_REQUESTS ?? 150));
    if (!Number.isInteger(ceiling) || ceiling < 0) {
      throw new StepError("环境变量 OTI_MAX_REQUESTS 配置无效，请填写 0-150 的整数");
    }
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
      if (!ceiling) {
        throw new StepError("本批没有待搜索企业，或 OTI_MAX_REQUESTS 额度为 0");
      }
      if (input.data.ceiling !== ceiling || input.data.price !== price) {
        throw new StepError("待搜索企业数量或单价配置已变化，请重新点击开始");
      }
      try {
        return Response.json(await rpc("start", { price, ceiling }));
      } catch (err) {
        // 防重复点击：若服务端已处于 running，则直接幂等返回最新状态继续执行
        const latest = (await rpc("status").catch(() => null)) as Run | null;
        if (latest?.status === "running") return Response.json(latest);
        throw err;
      }
    }
    if (op === "resume" || op === "retry") return Response.json(await rpc(op));
    const run = (await rpc("claim")) as unknown as Run | null;
    if (!run) return Response.json(await rpc("status"));
    const pending = eligible.filter(
      (i) => !run.tasks[i.snapshot.key]?.state || run.tasks[i.snapshot.key].state === "pending",
    );
    const now = Date.now();
    const readyItems = pending
      .filter((i) => (run.tasks[i.snapshot.key]?.wait ?? 0) <= now)
      .slice(0, BATCH_CONCURRENCY);
    if (!readyItems.length && !pending.length) {
      return Response.json(await rpc("done", { lease: run.lease }));
    }
    if (!readyItems.length) {
      // 全员处于退避等待期，安全释放本次租约
      const first = pending[0].snapshot;
      const task = { ...newTask(), ...run.tasks[first.key] };
      return response(await rpc("finish", { lease: run.lease, key: first.key, task }));
    }

    // 串行化轻量数据库 reserve/cache RPC，同时让 5 家不同企业的 Serper/外部网页请求完全并发执行
    let rpcQueue: Promise<unknown> = Promise.resolve();
    function serializedRpc(action: string, args: object): Promise<unknown> {
      const next = rpcQueue.then(() => rpc(action, args));
      rpcQueue = next.catch(() => undefined);
      return next;
    }

    const deadlineMs = Date.now() + TICK_BUDGET_MS;
    const workList: Array<{ key: string; task: Task }> = readyItems.map((entry) => ({
      key: entry.snapshot.key,
      task: { ...newTask(), ...run.tasks[entry.snapshot.key] },
    }));

    await Promise.all(
      readyItems.map((entry, idx) =>
        runCompanyTask(
          entry.snapshot,
          workList[idx].task,
          (action, args) =>
            serializedRpc(action, { lease: run.lease, key: entry.snapshot.key, ...args }),
          deadlineMs,
          record,
        ),
      ),
    );

    // 逐条落库这批并发完成的任务状态（第一条沿用当前租约，后续极速 claim → finish）
    let finished = (await rpc("finish", {
      lease: run.lease,
      key: workList[0].key,
      task: workList[0].task,
    })) as unknown as Run;

    for (let i = 1; i < workList.length; i += 1) {
      if (finished.status !== "running") break;
      const nextClaim = (await rpc("claim")) as unknown as Run | null;
      if (!nextClaim?.lease) break;
      finished = (await rpc("finish", {
        lease: nextClaim.lease,
        key: workList[i].key,
        task: workList[i].task,
      })) as unknown as Run;
    }

    const updatedItems: Item[] = [];
    if (input.data.auto) {
      for (const entry of workList) {
        const applied = await applyMatch(finished, entry.key);
        if (applied.updated) updatedItems.push(applied.updated);
      }
    }

    // 若本轮结束后已无待处理项，顺手直接收官 done，省掉多一次空轮询
    const stillPending = eligible.some(
      (i) =>
        !finished.tasks[i.snapshot.key]?.state ||
        finished.tasks[i.snapshot.key].state === "pending",
    );
    if (!stillPending && finished.status === "running") {
      const doneClaim = (await rpc("claim")) as unknown as Run | null;
      if (doneClaim?.lease) {
        const doneRun = (await rpc("done", { lease: doneClaim.lease })) as unknown as Run;
        if (doneRun?.status) finished = doneRun;
      }
    }

    if (!input.data.auto) return response(finished);

    return response({
      ...finished,
      updated: updatedItems[0],
      updatedItems,
    });
  } catch (error) {
    const message =
      error instanceof StepError && error.message
        ? error.message
        : `操作失败（${op}），请检查迁移、批次状态和访问权限，或等待任务租约释放后继续`;
    return Response.json({ error: message }, { status: 409 });
  }
}
