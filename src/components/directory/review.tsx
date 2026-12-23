import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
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
}: {
  finding?: Candidate;
  emailOptions?: { email: string; source: string }[];
  item: Item;
  simulated: boolean;
  save: (review: unknown) => void;
}) {
  const c = item.snapshot,
    r = item.review;
  const confirmed = r?.decision === "已确认官网" || r?.decision === "已确认邮箱";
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
  const [email, setEmail] = useState(r?.email || candidate.email || "");
  const [source, setSource] = useState(r?.source || (simulated ? candidate.evidence : ""));
  const [note, setNote] = useState("");
  const result = score(c, candidate);
  function decide(decision: string) {
    if (
      decision === "已确认官网" &&
      (result.total < 60 || result.conflicts.length) &&
      !window.confirm("证据不足或存在冲突，是否仍按人工核实结果确认？")
    )
      return;
    save({ candidate, decision, email, source, error: note });
  }
  return (
    <div className="grid gap-5 text-sm md:grid-cols-2">
      <div className="space-y-3">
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
            {v.time} · {v.decision} · {v.candidate.url} {v.email} {v.source} {v.error}
          </p>
        ))}
      </div>
      <div className="space-y-3">
        <p className="font-semibold">
          {simulated ? "模拟数据 · 禁止用于联系" : "人工采集 · 不联网"} · {result.total} 分 ·{" "}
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
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <label key={k} className="block">
            {labels[k]}
            <Input
              readOnly={simulated || confirmed}
              value={candidate[k] || ""}
              onChange={(e) => setCandidate({ ...candidate, [k]: e.target.value })}
            />
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            disabled={simulated || confirmed}
            checked={candidate.freight}
            onChange={(e) => setCandidate({ ...candidate, freight: e.target.checked })}
          />{" "}
          页面明确提供货代服务
        </label>
        {item.undone ? (
          <p>已撤销</p>
        ) : confirmed ? (
          r.decision === "已确认官网" ? (
            <div className="space-y-2">
              {emailOptions.map((o) => (
                <Button
                  key={o.email + o.source}
                  variant="outline"
                  onClick={() => {
                    setEmail(o.email);
                    setSource(o.source);
                  }}
                >
                  {o.email}
                </Button>
              ))}
              <label>
                公开商务邮箱
                <Input
                  readOnly={simulated}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                邮箱具体出处
                <Input
                  readOnly={simulated}
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
              </label>
              <Button onClick={() => decide("已确认邮箱")}>单独确认邮箱</Button>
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
                  {i ? v : "确认官网"}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
