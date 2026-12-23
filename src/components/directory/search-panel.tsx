import { useState, useEffect, useRef } from "react";
import type { Run } from "@/lib/directory/search";
import type { Item } from "@/lib/directory/model";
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
  select,
  save,
}: {
  batch: string;
  item: Item;
  select: (key: string) => void;
  save: (review: unknown) => void;
}) {
  const [run, setRun] = useState<Run>();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const [picked, setPicked] = useState("");
  const [emails, setEmails] = useState<Record<string, { email: string; source: string }[]>>({});
  const key = item.snapshot.key;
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
  async function execute(op: string) {
    if (op === "cancel" && !confirm("取消本批剩余搜索？已消耗的次数和候选会保留。")) return;
    const ticket = ++generation.current;
    setBusy(true);
    setMsg("");
    try {
      if (op === "emails") {
        const list = await call<{ email: string; source: string }[]>(batch, op, { key });
        setEmails((prev) => ({ ...prev, [key]: list }));
        setMsg(list.length ? "点击邮箱填入后请核对出处" : "未找到公开商务邮箱，请保留空白");
        return;
      }

      let current = run;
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
              "。确认启动真实 Serper 搜索？",
          )
        )
          return;
        current = await call<Run>(batch, op, p);
      } else if (op !== "continue") current = await call<Run>(batch, op);
      if (ticket !== generation.current) return;
      setRun(current);
      if (current?.status !== "running") return;
      while (ticket === generation.current) {
        const next = await call<Run>(batch, "tick");
        if (ticket !== generation.current) break;
        setRun(next);
        if (next.status !== "running") break;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "访问失败");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  const task = run?.tasks[key];
  const finding = task?.findings?.find((f) => key + f.candidate.url === picked);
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
            搜索计数 {run.requests} / {run.ceiling} · 缓存 {run.hits} ·{" "}
            {run.price ? "按预扣估算 $" + (run.price * run.requests).toFixed(4) : "单价未配置"}
            {run.status === "ready" && action("start", "预览并启动真实搜索")}
            {run.status === "running" && (
              <>
                {!busy && action("continue", "继续执行")}
                {action("pause", "暂停")}
              </>
            )}
            {run.status === "paused" && action("resume", "恢复")}
            {["running", "paused"].includes(run.status) && action("cancel", "取消搜索")}
            {run.status === "done" && (
              <>
                已结束{" "}
                {Object.values(run.tasks).some((t) => t.state === "failed") &&
                  action("retry", "重试失败项")}
              </>
            )}
            {run.status === "cancelled" && "已取消"}
            {Object.keys(run.tasks).length > 0 && (
              <select
                className="max-w-full bg-background"
                value={run.tasks[key] ? key : ""}
                onChange={(e) => select(e.target.value)}
              >
                <option value="" disabled>
                  搜索进度
                </option>
                {Object.entries(run.tasks).map(([id, t]) => (
                  <option key={id} value={id}>
                    {id} ·{" "}
                    {t.state === "pending"
                      ? "处理中"
                      : t.state === "failed"
                        ? "失败"
                        : t.state || "已预扣"}{" "}
                    · {t.calls} 次
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        {item.review?.decision === "已确认官网" && action("emails", "访问已确认官网提取商务邮箱")}
      </div>
      {msg && <p role="status">{msg}</p>}
      {task?.error && <p>{task.error}</p>}
      {task?.findings?.map((f) => (
        <details key={f.candidate.url} className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer">
            {f.points} 分 · {f.candidate.url} · {f.time}
          </summary>
          {f.pages.map((p, i) => (
            <p key={p + i} className="my-2 break-all">
              <a href={p} target="_blank" rel="noreferrer" className="underline">
                {p}
              </a>{" "}
              {f.snippets[i]}
            </p>
          ))}
          {!item.applied && (
            <Button onClick={() => setPicked(key + f.candidate.url)}>载入候选并复核</Button>
          )}
        </details>
      ))}
      <ReviewPanel
        key={key + item.review?.time + picked}
        finding={finding?.candidate}
        item={item}
        simulated={false}
        emailOptions={emails[key]}
        save={save}
      />
    </div>
  );
}
