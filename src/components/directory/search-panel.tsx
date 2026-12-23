import { useState, useEffect, useRef } from "react";
import type { Run } from "@/lib/directory/search";
import { autoMatch, noEmail, type Item } from "@/lib/directory/model";
import { Button } from "@/components/ui/button";
import { ReviewPanel } from "./review";

async function call<T>(batch: string, op: string, params: object = {}): Promise<T> {
  const res = await fetch("/api/outreach/directory/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ batch, op, ...params }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Error(body?.error || "请检查个人账号及联网开关");
  return body;
}
export function SearchPanel({
  batch,
  item,
  items,
  onUpdated,
  onComplete,
  save,
}: {
  batch: string;
  item: Item;
  items: Item[];
  onUpdated: (item: Item) => void;
  onComplete: () => void;

  save: (review: unknown, after?: () => void) => void;
}) {
  const [run, setRun] = useState<Run>();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const [picked, setPicked] = useState("");
  const [emails, setEmails] = useState<Record<string, { email: string; source: string }[]>>({});
  const key = item.snapshot.key;
  const [mailStatus, setMailStatus] = useState<Record<string, string>>({});
  const [manual, setManual] = useState("");
  async function lookup() {
    const status = (msg: string) => setMailStatus((prev) => ({ ...prev, [key]: msg }));
    status("正在查找公开邮箱…");
    try {
      const list = await call<{ email: string; source: string }[]>(batch, "emails", { key });
      setEmails((prev) => ({ ...prev, [key]: list }));
      status(list.length ? "请核对邮箱和出处" : "未发现公开商务邮箱，可手动填写或切换到下一家");
    } catch {
      status("邮箱查找失败，可重试或手动填写");
    }
  }
  useEffect(() => {
    let live = true;
    call<Run>(batch, "status")
      .then((r) => {
        if (live) setRun(r);
      })
      .catch((e) => {
        if (live) setMsg(e.message);
      });
    return () => {
      live = false;
      generation.current = -1;
    };
  }, [batch]);

  function candidates(r: Run) {
    return items.filter((i) => {
      const t = r.tasks[i.snapshot.key],
        f = t?.findings?.[0];
      return (
        !i.undone &&
        !i.review &&
        !i.snapshot.verified &&
        !i.snapshot.fields.官网 &&
        t?.state === "待复核" &&
        f &&
        autoMatch(i.snapshot, f.candidate)
      );
    });
  }
  type Result = { updated?: Item; manual?: boolean };
  async function execute(op: string) {
    if (op === "cancel" && !confirm("取消本批剩余搜索？已消耗的次数和候选会保留。")) return;
    const ticket = ++generation.current;
    setBusy(true);
    setMsg("");
    try {
      let current = run;
      const tried = new Set<string>();
      async function backfill(r: Run) {
        const targets = candidates(r).filter((i) => !tried.has(i.snapshot.key));
        for (const [n, i] of targets.entries()) {
          if (ticket !== generation.current) return;
          setMsg("正在补处理高分官网 " + (n + 1) + " / " + targets.length);
          const result = await call<Result>(batch, "backfill", { key: i.snapshot.key });
          if (ticket !== generation.current) return;
          if (result.updated) onUpdated(result.updated);
        }
        setMsg("批量处理结束，请核对邮箱并补查未处理的官网");
        onComplete();
      }
      if (op === "backfill" && current) {
        await backfill(current);
        return;
      }
      if (op === "start") {
        const p = await call<{
          count: number;
          price: number | null;
          ceiling: number;
          hits: number;
        }>(batch, "preview");
        if (!p.ceiling) {
          setMsg("没有符合条件的企业或请求额度为零");
          return;
        }
        if (
          !confirm(
            "将为 " +
              p.count +
              " 家企业搜索官网，最多 " +
              p.ceiling +
              " 次（含重试），可用查询缓存 " +
              p.hits +
              " 条。预计费用上限 " +
              (p.price === null ? "未知，未配置单价" : "$" + (p.price * p.ceiling).toFixed(4)) +
              "。满 80 分且名称、电话匹配、无冲突时自动保存官网并提取邮箱。确认启动真实 Serper 搜索？",
          )
        )
          return;
        current = await call<Run>(batch, op, p);
      } else if (op !== "continue") current = await call<Run>(batch, op);
      if (ticket !== generation.current) return;
      setRun(current);
      if (current?.status !== "running") return;
      while (ticket === generation.current) {
        const next = await call<Run & Result>(batch, "tick", { auto: true });
        if (ticket !== generation.current) break;
        if (next.updated) {
          tried.add(next.updated.snapshot.key);
          onUpdated(next.updated);
        }
        setRun(next);
        if (next.status === "done") {
          await backfill(next);
          break;
        }
        if (next.status !== "running") break;
        if (JSON.stringify(current.tasks) === JSON.stringify(next.tasks))
          await new Promise((resolve) => setTimeout(resolve, 1200));
        current = next;
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "访问失败");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  const task = run?.tasks[key];
  const optionsFor = (url?: string) =>
    url ? task?.findings?.find((f) => f.candidate.url === url)?.emailOptions : undefined;
  const options =
    emails[key] ?? item.review?.emailOptions ?? optionsFor(item.review?.candidate.url);
  const confirmed =
    item.review?.decision === noEmail ||
    item.review?.decision === "已确认官网" ||
    item.review?.decision === "已确认邮箱";
  const finding =
    confirmed || manual === key
      ? undefined
      : (task?.findings?.find((f) => key + f.candidate.url === picked) ?? task?.findings?.[0]);
  const action = (op: string, label: string) => (
    <Button
      disabled={busy && op !== "pause" && op !== "cancel"}
      variant="outline"
      onClick={() => execute(op)}
    >
      {label}
    </Button>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 border-y py-3 text-sm">
        {run && (
          <>
            <span className="mr-auto text-muted-foreground">
              {run.status === "running" && (busy ? "搜索中 · " : "等待继续 · ")}搜索用量{" "}
              {run.requests} / {run.ceiling} · 缓存命中 {run.hits}{" "}
              {run.price ? " · 预计费用 $" + (run.price * run.requests).toFixed(4) : ""}
            </span>
            {run.status === "ready" && action("start", "查看费用并搜索官网")}
            {run.status === "running" && (
              <>
                {!busy && action("continue", "继续搜索")}
                {action("pause", "暂停搜索")}
              </>
            )}
            {run.status === "paused" && action("resume", "恢复搜索")}
            {["running", "paused"].includes(run.status) && action("cancel", "取消搜索")}
            {run.status === "done" && (
              <>
                搜索结束{" "}
                {Object.values(run.tasks).some((t) => t.state === "failed") &&
                  action("retry", "重试失败项")}
              </>
            )}
            {run.status === "cancelled" && "已取消"}
          </>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        ≥ 80 分且名称、电话匹配，无冲突时自动保存官网并提取邮箱。其余留待人工核验。请保持页面打开。
      </p>
      {run?.status === "done" &&
        !busy &&
        candidates(run).length > 0 &&
        action("backfill", "补处理高分官网 · " + candidates(run).length + " 家")}
      {msg && <p role="status">{msg}</p>}
      {task?.error && <p>{task.error}</p>}
      {!confirmed &&
        !finding &&
        task?.state &&
        task.state !== "pending" &&
        task.state !== "failed" && <p className="text-sm">官网搜索 · {task.state}</p>}
      {!confirmed &&
        (task?.state === "pending" || (!task && run?.status === "running")) &&
        !finding && <p className="text-sm">等待官网结果 · 也可手动填写</p>}
      {!confirmed &&
        task?.findings?.map((f) => (
          <div
            key={f.candidate.url}
            className={
              finding === f
                ? "rounded-lg border border-primary bg-primary/5 p-3"
                : "rounded-lg border p-3"
            }
          >
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <strong>{f.points} 分</strong>
              <a
                className="mr-auto break-all text-primary underline"
                target="_blank"
                rel="noreferrer"
                href={f.candidate.url}
              >
                {f.candidate.url} ↗
              </a>
              <Button
                variant="outline"
                disabled={finding === f}
                onClick={() => {
                  setManual("");
                  setPicked(key + f.candidate.url);
                }}
              >
                {finding === f ? "已选中" : "选用此网站"}
              </Button>
            </div>
            <details key={f.candidate.url} className="text-sm">
              <summary className="cursor-pointer">
                查看匹配依据 · {new Date(f.time).toLocaleString()}
              </summary>
              {f.pages.map((p, i) => (
                <p key={p + i} className="my-2 break-all">
                  <a href={p} target="_blank" rel="noreferrer" className="underline">
                    {p}
                  </a>{" "}
                  {f.snippets[i]}
                </p>
              ))}
            </details>
          </div>
        ))}
      <ReviewPanel
        key={key + item.review?.time + finding?.candidate.url}
        onEdit={() => {
          if (!finding) setManual(key);
          else setPicked(key + finding.candidate.url);
        }}
        lookup={lookup}
        mailStatus={
          mailStatus[key] ??
          (options?.length === 0 ? "未发现公开商务邮箱，请手动填写或标记无公开邮箱" : undefined)
        }

        finding={finding?.candidate}
        item={item}
        simulated={false}
        emailOptions={options}
        save={(review) =>
          save(
            review,
            review.decision === "已确认官网" && !optionsFor(review.candidate.url)
              ? lookup
              : undefined,
          )
        }
      />
    </div>
  );
}
