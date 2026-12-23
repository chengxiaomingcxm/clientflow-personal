"use client";
import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  noEmail,
  reviewLabel,
  classify,
  type Entry,
  type ClientRef,
  type Company,
  type Batch,
  type Item,
} from "@/lib/directory/model";
import { SearchPanel } from "./search-panel";
import { Details, ReviewPanel } from "./review";
import type { Workbook } from "exceljs";

async function api<T>(op: string, params: object = {}): Promise<T> {
  const response = await fetch("/api/outreach/directory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, op }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(data?.error || "无法完成操作，请检查登录和功能开关");
  return data;
}
type Page = { total: number; rows: Entry[] };
async function readAll(filters: object) {
  const rows: Entry[] = [];
  for (;;) {
    const page = await api<Page>("list", { ...filters, size: 500, offset: rows.length });
    rows.push(...page.rows);
    if (rows.length >= page.total) return rows;
    if (!page.rows.length) throw Error("数据变化，请重新读取");
  }
}
function eligible(c: Company) {
  return (
    c.key.startsWith("OTI-") &&
    !/勿联系|拒联|不再联系|禁止联系|do not contact/i.test(c.fields.跟进状态)
  );
}
const initial = { q: "", country: "", license: "", status: "", missing: "", all: "" };
export function Directory({ searchEnabled = false }: { searchEnabled?: boolean }) {
  const [page, setPage] = useState<Page>({ total: 0, rows: [] });
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState(initial);
  const [active, setActive] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batch, setBatch] = useState<Batch>();
  const [items, setItems] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof classify>>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [resolved, setResolved] = useState<Record<number, string>>({});
  const file = useRef<File | null>(null);
  const [sim, setSim] = useState(true);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      await work();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  const refresh = useRef(0);
  const workspace = useRef<HTMLElement>(null);
  async function load(start: number, f: typeof initial) {
    const version = ++refresh.current;
    const result = await api<Page>("list", { ...f, offset: start });
    if (version !== refresh.current) return;
    setOffset(start);
    setActive(f);
    setPage(result);
  }
  useEffect(() => {
    let live = true;
    Promise.all([api<Page>("list"), api<Batch[]>("batches")])
      .then(([p, b]) => {
        if (live) {
          setPage(p);
          setBatches(b);
        }
      })
      .catch((e) => {
        if (live) setNotice(e.message);
      });
    return () => {
      live = false;
    };
  }, []);
  async function inspect(input: File) {
    setPreview([]);
    setErrors([]);
    setResolved({});
    file.current = null;
    const { parseBook } = await import("@/lib/directory/workbook");
    const parsed = await parseBook(await input.arrayBuffer());
    const clients: ClientRef[] = [];
    for (;;) {
      const chunk = await api<ClientRef[]>("clients", { offset: clients.length });
      clients.push(...chunk);
      if (chunk.length < 500) break;
    }
    const known = await readAll({ all: "yes" });
    setPreview(classify(parsed.companies, known, clients));
    setErrors(parsed.errors);
    file.current = input;
  }
  const pending = preview.filter((p) => p.action === "冲突" || p.action === "错误");
  async function commit() {
    if (!file.current) return;
    const rows = preview
      .filter(
        (p) =>
          ["新增", "更新"].includes(p.action) ||
          (p.action === "冲突" && resolved[p.c.line] && resolved[p.c.line] !== "skip"),
      )
      .map(({ c }) => ({
        ...c,
        client: resolved[c.line]?.includes("-") ? resolved[c.line] : undefined,
      }));
    for (let i = 0; i < rows.length; i += 200) {
      setNotice("正在导入 " + i + " / " + rows.length + "，中断后请重新预览");
      try {
        await api("import", { rows: rows.slice(i, i + 200) });
      } catch (e) {
        setPreview([]);
        throw Error(
          "已完成 " + i + " 条。请重新选择文件预览后续行。" + (e instanceof Error ? e.message : ""),
        );
      }
    }
    setNotice("处理完成 " + rows.length + " 条");
    setPreview([]);
    await load(0, active);
  }
  async function open(job: Batch) {
    const list = await api<Item[]>("items", { batch: job.id });
    setBatch(job);
    setItems(list);
    setIndex(Math.max(0, list.findIndex(needsReview)));
  }
  async function create() {
    if (
      !window.confirm(
        "选中 " +
          selected.length +
          " 家，离线搜索请求 0 次，缓存命中 0，费用 0。" +
          (sim ? "模拟数据仅在批次中展示。" : "人工确认会写回名录。"),
      )
    )
      return;
    const id = crypto.randomUUID();
    await api("create", { batch: id, simulated: sim, members: selected });
    const jobs = await api<Batch[]>("batches");
    setBatches(jobs);
    setSelected([]);
    await open(jobs.find((j) => j.id === id)!);
  }
  function needsReview(i: Item) {
    return !i.undone && (!i.review || i.review.decision === "已确认官网");
  }
  const remaining = items.filter(needsReview).length;
  function navigate(i: number) {
    setIndex(i);
    requestAnimationFrame(() => workspace.current?.scrollIntoView?.({ block: "start" }));
  }
  const item = items[index];
  async function save(review: unknown) {
    const list = await api<Item[]>("review", {
      batch: batch?.id,
      key: item.snapshot.key,
      previous: item.review,
      review,
    });
    setItems(list);
    const current = list.findIndex((i) => i.snapshot.key === item.snapshot.key);
    const decision = list[current]?.review?.decision;
    let message = decision === "已确认官网" ? "官网已保存，请核对邮箱" : "已保存";
    if (decision && decision !== "已确认官网") {
      const waiting = (i: Item) => !i.undone && i.review?.decision === "已确认官网";
      let next = list.findIndex((i, n) => n > current && waiting(i));
      if (next < 0) next = list.findIndex(waiting);
      if (next < 0) next = list.findIndex((i, n) => n > current && needsReview(i));
      if (next < 0) next = list.findIndex(needsReview);
      if (next >= 0) {
        navigate(next);
        message += " · 已切换到 " + list[next].snapshot.fields.公司名称;
      } else message += " · 本批已处理完毕";
    }
    setNotice(message);
    void load(offset, active).catch(() => setNotice("核验已保存，目录刷新失败，请重新查询"));
  }
  async function undo() {
    if (!window.confirm("撤销本批写回并关闭复核？后续已变更的记录将保留。")) return;
    const conflicts = await api<string[]>("undo", { batch: batch!.id });
    await open(batch!);
    await load(offset, active);
    setNotice(conflicts.length ? "已保留冲突记录 " + conflicts.join(", ") : "批次已撤销");
  }
  async function download(mode: string) {
    const { parseBook, exportBook } = await import("@/lib/directory/workbook");
    let book: Workbook | undefined;
    let companies: Company[];
    if (mode === "batch") {
      companies = items
        .filter((i) => !i.undone && i.review?.decision.startsWith("已确认"))
        .map((i) => ({
          ...i.snapshot,
          fields: {
            ...i.snapshot.fields,
            官网: i.review!.candidate.url,
            公开商务邮箱: i.review!.email || i.snapshot.fields.公开商务邮箱,
            核验日期: i.review!.time.slice(0, 10),
          },
        }));
    } else {
      if (mode === "full") {
        if (!file.current) throw Error("请先选择原始工作簿以保留日志、样本和下拉配置");
        const template = await parseBook(await file.current.arrayBuffer());
        if (template.errors.length) throw Error("请先修正模板中的编号错误");
        book = template.book;
      }
      companies = (await readAll(mode === "full" ? { all: "yes" } : active)).map((r) => r.data);
    }
    const detail: Item[] = [];
    if (mode === "batch") detail.push(...items);
    else {
      const keys = new Set(companies.map((c) => c.key));
      for (const job of batches.filter((b) => !b.simulated && b.members.some((k) => keys.has(k)))) {
        const entries = await api<Item[]>("items", { batch: job.id });
        detail.push(...entries.filter((i) => keys.has(i.snapshot.key)));
      }
    }
    const bytes = await exportBook(companies, detail, book, mode === "batch" && !!batch?.simulated);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes]));
    link.download = "OTI-" + (mode === "batch" && batch?.simulated ? "模拟-" : "") + mode + ".xlsx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  }
  const panel = "rounded-xl border bg-card p-5 space-y-4";
  const dropdown = "rounded-md border bg-background px-2 py-2 text-sm";
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <h1 className="text-2xl font-semibold">企业名录 · OTI</h1>
      {(notice || busy) && (
        <div role="status" className="sticky top-1 z-10 rounded-lg border bg-background p-3">
          {notice || "处理中…"}
        </div>
      )}
      <details className={panel}>
        <summary className="cursor-pointer font-medium">导入与完整导出</summary>
        <p className="text-sm text-muted-foreground">
          选择企业跟进工作簿或 OTI List。原件留在本机，完整导出时使用本次选择的文件。
        </p>
        <Input
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void run(() => inspect(f));
          }}
        />
        {errors.map((e) => (
          <p key={e} className="text-destructive">
            {e}
          </p>
        ))}
        {preview.length > 0 && (
          <>
            <p>
              {["新增", "更新", "跳过", "冲突", "错误"]
                .map((a) => a + " " + preview.filter((p) => p.action === a).length)
                .join(" · ")}
            </p>
            <div className="max-h-72 space-y-2 overflow-auto">
              {pending.map(({ c, similar, duplicate, existing, action }) => (
                <div key={c.line}>
                  第 {c.line} 行 · {action} · {c.key} {c.fields.公司名称}{" "}
                  {existing?.data.fields.公司名称} {c.raw.Name} {c.fields.电话} {c.raw["Street 1"]}
                  {duplicate || !/^OTI-\d+$|^UK00[12]$/.test(c.key) || action === "错误" ? (
                    " 请在原件修正，当前跳过"
                  ) : (
                    <select
                      className={dropdown}
                      value={resolved[c.line] || "skip"}
                      onChange={(e) => setResolved({ ...resolved, [c.line]: e.target.value })}
                    >
                      <option value="skip">跳过待核实</option>
                      <option value="approve">
                        {existing ? "保留原名，更新登记资料" : "独立建档"}
                      </option>
                      {similar.map((s) => (
                        <option key={s.id} value={s.id}>
                          关联 {s.company || s.name} {s.phone}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
            <Button disabled={!!errors.length} onClick={() => run(commit)}>
              确认导入
            </Button>
          </>
        )}
        <Button variant="outline" onClick={() => run(() => download("full"))}>
          完整工作簿
        </Button>
      </details>
      <section className={panel}>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => load(0, filter));
          }}
        >
          {(["q", "country"] as const).map((k) => (
            <Input
              className="w-48"
              key={k}
              placeholder={k === "q" ? "编号、公司、城市或州" : "国家"}
              value={filter[k]}
              onChange={(e) => setFilter({ ...filter, [k]: e.target.value })}
            />
          ))}
          {(["license", "missing", "status"] as const).map((k) => (
            <select
              key={k}
              className={dropdown}
              value={filter[k]}
              onChange={(e) => setFilter({ ...filter, [k]: e.target.value })}
            >
              <option value="">
                {{ license: "全部资质", missing: "资料缺失", status: "核验状态" }[k]}
              </option>
              {{
                license: ["NVOCC", "FF", "both"],
                missing: ["官网", "公开商务邮箱"],
                status: [noEmail, "未核验", "已确认官网", "已确认邮箱"],
              }[k].map((v) => (
                <option key={v} value={v}>
                  {v === "both" ? "双资质" : v}
                </option>
              ))}
            </select>
          ))}
          <label className="text-sm">
            <input
              type="checkbox"
              checked={!!filter.all}
              onChange={(e) => setFilter({ ...filter, all: e.target.checked ? "yes" : "" })}
            />{" "}
            包含已核验、样本与拒联
          </label>
          <Button type="submit">筛选</Button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            匹配 {page.total} · 已选 {selected.length} / 50
          </span>
          <Button
            variant="outline"
            onClick={() =>
              setSelected(
                [
                  ...new Set([
                    ...selected,
                    ...page.rows.filter((r) => eligible(r.data)).map((r) => r.data.key),
                  ]),
                ].slice(0, 50),
              )
            }
          >
            选择本页
          </Button>
          <Button variant="ghost" onClick={() => setSelected([])}>
            清空
          </Button>
          <select
            className={dropdown}
            value={sim ? "mock" : "manual"}
            onChange={(e) => setSim(e.target.value === "mock")}
          >
            <option value="mock">模拟核验</option>
            <option value="manual">{searchEnabled ? "人工核验 / 可选联网" : "人工核验"}</option>
          </select>
          <Button disabled={!selected.length} onClick={() => run(create)}>
            补全官网
          </Button>
          <Button variant="outline" onClick={() => run(() => download("filter"))}>
            导出筛选结果
          </Button>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {["选择", "企业 / 详情", "国家与城市", "资质", "官网", "核验"].map((h) => (
                  <th className="py-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.rows.map(({ data: c }) => (
                <tr key={c.key} className="border-t align-top">
                  <td>
                    <input
                      aria-label={c.key}
                      type="checkbox"
                      checked={selected.includes(c.key)}
                      disabled={
                        !eligible(c) || (selected.length >= 50 && !selected.includes(c.key))
                      }
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, c.key]
                            : selected.filter((k) => k !== c.key),
                        )
                      }
                    />
                  </td>
                  <td className="max-w-md py-2">
                    {c.fields.公司名称}
                    <div className="text-muted-foreground">{c.key}</div>
                    <Details company={c} />
                  </td>
                  <td>
                    {c.fields.国家} {c.fields.城市}
                  </td>
                  <td>
                    {c.raw.NVOCC} {c.raw.FF}
                  </td>
                  <td>{c.fields.官网 || "—"}</td>
                  <td>{c.verified || "未核验"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => run(() => load(offset - 50, active))}
          >
            上一页
          </Button>
          {offset / 50 + 1}
          <Button
            variant="outline"
            disabled={offset + 50 >= page.total}
            onClick={() => run(() => load(offset + 50, active))}
          >
            下一页
          </Button>
        </div>
      </section>
      <section ref={workspace} className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-lg font-semibold">企业核验</h2>
          <select
            className={dropdown}
            aria-label="核验批次"
            value={batch?.id || ""}
            onChange={(e) => {
              const job = batches.find((b) => b.id === e.target.value);
              if (job) void run(() => open(job));
            }}
          >
            <option disabled value="">
              选择已保存批次
            </option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.simulated ? "模拟" : "正式"} · {new Date(b.created_at).toLocaleString()} ·{" "}
                {b.members.length} 家
              </option>
            ))}
          </select>
          {batch && item && (
            <>
              <Button variant="outline" onClick={() => run(() => download("batch"))}>
                导出变更
              </Button>
              <Button variant="ghost" onClick={() => run(undo)}>
                撤销整批
              </Button>
            </>
          )}
        </div>
        {batch && item && (
          <>
            <div className="flex flex-wrap gap-2">
              <select
                className={dropdown}
                aria-label="切换企业"
                style={{ maxWidth: "100%", minWidth: 0, flex: 1 }}
                value={index}
                onChange={(e) => setIndex(Number(e.target.value))}
              >
                {items.map((v, i) => (
                  <option key={v.snapshot.key} value={i}>
                    {i + 1} · {v.snapshot.fields.公司名称} · {v.snapshot.key} ·{" "}
                    {v.undone ? "已撤销" : reviewLabel(v.review?.decision || "待复核")}
                  </option>
                ))}
              </select>
              <Button variant="outline" disabled={!index} onClick={() => navigate(index - 1)}>
                上一家
              </Button>
              <Button
                variant="outline"
                disabled={index === items.length - 1}
                onClick={() => navigate(index + 1)}
              >
                下一家
              </Button>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span>
                已处理 {items.length - remaining} / {items.length} 家
              </span>
              <progress
                className="h-2 min-w-0 flex-1 accent-primary"
                aria-label="核验进度"
                value={items.length - remaining}
                max={items.length}
              />
              <span>{remaining ? "待核验 " + remaining + " 家" : "本批已处理完毕"}</span>
            </div>
            <div className="flex flex-wrap gap-2 text-xs" aria-label="核验结果统计">
              {["已确认邮箱", noEmail, "未找到", "访问失败", "暂跳过", "拒绝"].map((decision) => {
                const count = items.filter(
                  (i) => !i.undone && i.review?.decision === decision,
                ).length;
                return count > 0 ? (
                  <span className="rounded-md bg-muted px-2 py-1" key={decision}>
                    {reviewLabel(decision)} · {count} 家
                  </span>
                ) : null;
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {["待人工查官网", "待核对邮箱"].map((label, n) => {
                const matches = items
                  .map((i, j) =>
                    !i.undone && (n ? i.review?.decision === "已确认官网" : !i.review) ? j : -1,
                  )
                  .filter((j) => j >= 0);
                return (
                  <Button
                    key={label}
                    variant="outline"
                    disabled={!matches.length}
                    onClick={() => navigate(matches.find((j) => j > index) ?? matches[0])}
                  >
                    {label} · {matches.length} 家
                  </Button>
                );
              })}
            </div>
            {searchEnabled && !batch.simulated && !item.undone ? (
              <SearchPanel
                key={batch.id}
                batch={batch.id}
                item={item}
                items={items}
                onUpdated={(updated) =>
                  setItems((prev) =>
                    prev.map((i) =>
                      i.snapshot.key === updated.snapshot.key && !i.undone && !i.review
                        ? updated
                        : i,
                    ),
                  )
                }
                onComplete={() =>
                  void load(offset, active).catch(() => setNotice("请重新查询名录"))
                }
                save={(review, after) =>
                  run(async () => {
                    await save(review);
                    after?.();
                  })
                }
              />
            ) : (
              <ReviewPanel
                key={batch.id + index + item.history.length + item.review?.time}
                item={item}
                simulated={batch.simulated}
                save={(review) => run(() => save(review))}
              />
            )}
          </>
        )}
      </section>
    </fieldset>
  );
}
