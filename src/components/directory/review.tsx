import { rankEmails, sameSite } from "@/lib/directory/email-priority";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  noEmail,
  reviewLabel,
  score,
  mockCandidate,
  type Candidate,
  type Item,
  type Company,
} from "@/lib/directory/model";
export function Details({ company }: { company: Company }) {
  return (
    <details>
      <summary className="cursor-pointer text-primary">
        登记原文与跟进日志 ({company.logs.length})
      </summary>
      {company.client && (
        <a href={"/clients/" + company.client} className="underline">
          查看关联客户
        </a>
      )}
      {[company.fields, company.raw, ...company.logs].map((row, i) => (
        <dl key={i} className="my-3 grid grid-cols-[38%_1fr] gap-2 border-t py-2 text-sm">
          {Object.entries(row)
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div className="contents" key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="break-all">{v}</dd>
              </div>
            ))}
        </dl>
      ))}
    </details>
  );
}
const labels = {
  url: "候选官网",
  evidence: "证据页面",
  name: "企业名或 DBA",
  phone: "电话",
  city: "城市",
  state: "州",
  street: "街道及门牌",
};
export function ReviewPanel({
  item,
  simulated,
  save,
  finding,
  emailOptions = [],
  lookup,
  mailStatus,
  onEdit,
}: {
  finding?: Candidate;
  emailOptions?: { email: string; source: string }[];
  item: Item;
  simulated: boolean;
  save: (review: {
    decision: string;
    candidate: Candidate;
    email: string;
    source: string;
    error: string;
  }) => void;
  lookup?: () => void;
  mailStatus?: string;
  onEdit?: () => void;
}) {
  const c = item.snapshot,
    r = item.review;
  const confirmed =
    r?.decision === noEmail || r?.decision === "已确认官网" || r?.decision === "已确认邮箱";
  const [candidate, setCandidate] = useState<Candidate>(
    confirmed || (!finding && (r?.decision === "暂跳过" || r?.decision === "访问失败"))
      ? r.candidate
      : simulated
        ? mockCandidate(c)
        : (finding ?? {
            url: c.fields.官网 || "",
            evidence: "",
            name: "",
            phone: "",
            city: "",
            state: "",
            street: "",
            freight: false,
          }),
  );
  const [draft, setDraft] = useState<{ email: string; source: string }>();
  const ranked = rankEmails(emailOptions, candidate.url);
  const { email, source } = draft ??
    ranked[0] ?? {
      email: r?.email || candidate.email || "",
      source: r?.source || (simulated ? candidate.evidence : ""),
    };
  const [note, setNote] = useState("");
  const result = score(c, candidate);
  function decide(decision: string) {
    if (
      decision === "已确认官网" &&
      (result.total < 60 || result.conflicts.length) &&
      !window.confirm("证据不足或存在冲突，是否仍按人工核实结果确认？")
    )
      return;
    if (
      decision === noEmail &&
      email.trim() &&
      !window.confirm("已有候选或手填邮箱，仍要标记无公开邮箱并继续吗？")
    )
      return;
    save({
      candidate,
      decision,
      email: decision === noEmail ? "" : email,
      source: decision === noEmail ? "" : source,
      error: note,
    });
  }
  return (
    <div className="grid gap-5 text-sm lg:grid-cols-[2fr_3fr]">
      <div className="min-w-0 space-y-3 rounded-lg bg-muted/40 p-4">
        <h3 className="text-lg font-semibold">{c.fields.公司名称}</h3>
        <p>
          {c.key} · {c.raw.Nation} · {[c.raw.NVOCC, c.raw.FF].filter(Boolean).join(" / ")}
        </p>
        <p>
          {[c.raw["Street 1"], c.raw["Street 2"], c.raw.City, c.raw.State, c.raw.Zip]
            .filter(Boolean)
            .join(", ")}
        </p>
        <p>
          {c.raw.Phone} · {c.raw["License Number"]}
        </p>
        <Details company={c} />
        {[...item.history, ...(r ? [r] : [])].map((v, i) => (
          <p key={i} className="border-t pt-2 break-all">
            {new Date(v.time).toLocaleString()} · {reviewLabel(v.decision)} · {v.candidate.url}{" "}
            {v.email} {v.source} {v.error}
          </p>
        ))}
      </div>
      <div className="min-w-0 space-y-3" onChangeCapture={confirmed ? undefined : onEdit}>
        {confirmed ? (
          <div className="space-y-1">
            <strong>{simulated ? "模拟核验" : "官网已确认"}</strong>
            <p className="break-all">{candidate.url}</p>
          </div>
        ) : (
          <>
            <p className="font-semibold">
              {simulated ? "模拟数据 · 禁止用于联系" : "第一步 · 核对官网"} · {result.total} 分 ·{" "}
              {result.total >= 80 ? "优先复核" : result.total >= 60 ? "人工判断" : "证据不足"}
            </p>
            <p>
              {Object.entries(result.matches)
                .map(([k, v]) => k + " +" + v)
                .join(" · ")}
            </p>
            {result.conflicts.length > 0 && (
              <p className="text-destructive">冲突项 {result.conflicts.join("、")}</p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
                <label key={k} className={k === "street" ? "sm:col-span-2" : ""}>
                  {labels[k]}
                  <Input
                    readOnly={simulated || confirmed}
                    value={candidate[k] || ""}
                    onChange={(e) => setCandidate({ ...candidate, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <label>
              <input
                type="checkbox"
                disabled={simulated || confirmed}
                checked={candidate.freight}
                onChange={(e) => setCandidate({ ...candidate, freight: e.target.checked })}
              />{" "}
              页面明确提供货代服务
            </label>
          </>
        )}
        {item.undone ? (
          <p>已撤销</p>
        ) : confirmed ? (
          r.decision === "已确认官网" || r.decision === noEmail ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between">
                <strong>第二步 · 核对邮箱</strong>
                {lookup && (
                  <Button
                    variant="outline"
                    disabled={mailStatus === "正在查找公开邮箱…"}
                    onClick={lookup}
                  >
                    {mailStatus ? "重新查找" : "查找官网邮箱"}
                  </Button>
                )}
              </div>
              <p role="status">{mailStatus}</p>
              {!draft && ranked.length > 0 && (
                <p className="font-medium text-primary">已按优先级自动选择 {email}</p>
              )}
              {!simulated && email.includes("@") && !sameSite(email, candidate.url) && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive p-2 text-destructive"
                >
                  邮箱域名与官网不同，请核实该邮箱属于这家企业后再确认。
                </p>
              )}
              {ranked.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {ranked.map((o) => (
                    <Button
                      key={o.email + o.source}
                      aria-pressed={email === o.email}
                      variant={email === o.email ? "default" : "outline"}
                      onClick={() => {
                        setDraft(o);
                      }}
                    >
                      {o.email}
                    </Button>
                  ))}
                </div>
              )}
              <label className="block">
                公开商务邮箱
                <Input
                  readOnly={simulated}
                  value={email}
                  onChange={(e) => setDraft({ email: e.target.value, source })}
                />
              </label>
              <label>
                邮箱来源网址
                <Input
                  readOnly={simulated}
                  value={source}
                  onChange={(e) => setDraft({ email, source: e.target.value })}
                />
              </label>
              <Button
                disabled={!simulated && (!email.trim() || !source.trim())}
                onClick={() => decide("已确认邮箱")}
              >
                确认邮箱并继续
              </Button>{" "}
              {r.decision === noEmail ? (
                <p>已标记无公开邮箱，找到后可补录。</p>
              ) : (
                <Button
                  variant="outline"
                  disabled={mailStatus === "正在查找公开邮箱…"}
                  onClick={() => decide(noEmail)}
                >
                  无公开邮箱，下一家
                </Button>
              )}
            </div>
          ) : (
            <p>官网与邮箱均已确认</p>
          )
        ) : (
          <>
            <Input
              placeholder="判断依据、失败原因或备注"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {["已确认官网", "拒绝", "暂跳过", "未找到", "访问失败"].map((v, i) => (
                <Button key={v} variant={i ? "outline" : "default"} onClick={() => decide(v)}>
                  {
                    [
                      lookup ? "确认官网并查找邮箱" : "确认官网并继续",
                      "拒绝并继续",
                      "跳过此企业",
                      "未找到官网",
                      "网站打不开",
                    ][i]
                  }
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
