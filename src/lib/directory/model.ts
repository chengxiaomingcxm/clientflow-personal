export const noEmail = "已确认官网，无公开邮箱";
export function reviewLabel(decision: string) {
  return (
    new Map([
      ["已确认邮箱", "官网及邮箱已确认"],
      ["未找到", "未找到官网"],
      ["访问失败", "官网访问失败"],
      ["暂跳过", "暂时跳过"],
      ["已确认官网", "官网已确认，待核对邮箱"],
    ]).get(decision) ?? decision
  );
}
export const headers =
  "客户编号,公司名称,国家,城市,优先级,跟进状态,下次跟进,下一步行动,主营业务,官网,联系人,职位,公开商务邮箱,电话,LinkedIn,现用系统,潜在需求（待验证）,判断依据,来源链接,核验日期,最近联系,备注".split(
    ",",
  );
export type Fields = Record<string, string>;
export type Company = {
  verified?: string;
  key: string;
  fields: Fields;
  raw: Fields;
  line: number;
  client?: string;
  logs: Fields[];
  version?: number;
};
export type Entry = { data: Company; revision: number };
export type Candidate = {
  url: string;
  evidence: string;
  name: string;
  phone: string;
  city: string;
  state: string;
  street: string;
  freight: boolean;
  email?: string;
};
export function autoMatch(company: Company, candidate: Candidate) {
  const result = score(company, candidate);
  // 满 60 分且名称命中、且名称/城市州无冲突即自动通过（允许总机/800 电话与 FMC 登记号码略有差异）
  return (
    result.total >= 60 &&
    !!result.matches.名称 &&
    !result.conflicts.includes("名称") &&
    !result.conflicts.includes("城市及州")
  );
}
export type Review = {
  emailOptions?: { email: string; source: string }[];
  candidate: Candidate;
  score: ReturnType<typeof score>;
  decision: string;
  time: string;
  email?: string;
  source?: string;
  error?: string;
};
export type Item = {
  snapshot: Company;
  review: Review | null;
  history: Review[];
  applied: number | null;
  undone: boolean;
};
export type Batch = { id: string; simulated: boolean; created_at: string; members: string[] };
export function clean(s = "") {
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}
export function phone(s = "") {
  return s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}
export function companyName(s = "") {
  return clean(s.replace(/\b(incorporated|inc|llc|corp|corporation|ltd|limited|co)\b\.?/gi, ""));
}
export function street(s = "") {
  return clean(
    s
      .toLowerCase()
      .replace(/\bstreet\b/g, "st")
      .replace(/\broad\b/g, "rd")
      .replace(/\bavenue\b/g, "ave")
      .replace(/\bboulevard\b/g, "blvd")
      .replace(/\bdrive\b/g, "dr"),
  );
}
export function score(c: Company, p: Candidate) {
  const r = c.raw,
    f = c.fields;
  const aliases = [
    r.Name,
    f.公司名称,
    ...Object.entries(r)
      .filter(([k]) => k.includes("DBA"))
      .map(([, v]) => v),
  ];
  const matches: Record<string, number> = {};
  const conflicts: string[] = [];
  function check(label: string, expected: string[], actual: string, points: number) {
    const known = expected.filter(Boolean);
    if (actual && known.length) {
      if (known.includes(actual)) matches[label] = points;
      else conflicts.push(label);
    }
  }
  check("名称", aliases.map(companyName), companyName(p.name), 30);
  check("电话", [phone(r.Phone || f.电话)], phone(p.phone), 30);
  check(
    "城市及州",
    r.City && r.State ? [clean(r.City) + "/" + clean(r.State)] : [],
    p.city && p.state ? clean(p.city) + "/" + clean(p.state) : "",
    15,
  );
  check("街道门牌", [street(r["Street 1"])], street(p.street), 15);
  if (p.freight) matches["货代业务"] = 10;
  return { matches, conflicts, total: Object.values(matches).reduce((a, b) => a + b, 0) };
}
export function mockCandidate(c: Company): Candidate {
  const r = c.raw,
    url = "https://" + c.key.toLowerCase() + ".example.invalid";
  return {
    url,
    name: r.Name || c.fields.公司名称,
    phone: r.Phone,
    city: r.City,
    state: r.State,
    street: r["Street 1"],
    freight: true,
    evidence: url + "/contact",
    email: "office@" + new URL(url).hostname,
  };
}
export type ClientRef = {
  id: string;
  company: string | null;
  name: string;
  phone: string | null;
  notes: string | null;
};
export function classify(incoming: Company[], current: Entry[], clients: ClientRef[]) {
  const known = new Map(current.map((e) => [e.data.key, e]));
  const counts = new Map<string, number>();
  for (const row of incoming) counts.set(row.key, (counts.get(row.key) ?? 0) + 1);
  return incoming.map((c) => {
    const existing = known.get(c.key);
    const duplicate = (counts.get(c.key) ?? 0) > 1;
    const title = companyName(c.fields.公司名称);
    const number = phone(c.fields.电话);
    const address = street(c.raw["Street 1"]);
    const similar = existing
      ? []
      : clients.filter((x) => {
          const other = companyName(x.company || x.name);
          return (
            (title && other && (title.includes(other) || other.includes(title))) ||
            (number && number === phone(x.phone || "")) ||
            (address && street(x.notes || "").includes(address))
          );
        });
    const action = !c.fields.公司名称
      ? "错误"
      : !/^(OTI-\d+|UK00[12])$/.test(c.key) ||
          (c.raw.Name && clean(c.raw.Name) !== clean(c.fields.公司名称)) ||
          duplicate ||
          similar.length ||
          (existing && existing.data.fields.公司名称 !== c.fields.公司名称)
        ? "冲突"
        : !existing
          ? "新增"
          : JSON.stringify(Object.entries(existing.data.raw).sort()) ===
                JSON.stringify(Object.entries(c.raw).sort()) &&
              c.logs.every((l) =>
                existing.data.logs.some(
                  (v) =>
                    JSON.stringify(Object.entries(v).sort()) ===
                    JSON.stringify(Object.entries(l).sort()),
                ),
              ) &&
              !Object.keys(c.fields).some((k) => c.fields[k] && !existing.data.fields[k]) &&
              !(
                /勿联系|拒联|不再联系|禁止联系|do not contact/i.test(c.fields.跟进状态) &&
                existing.data.fields.跟进状态 !== c.fields.跟进状态
              )
            ? "跳过"
            : "更新";
    return { c: { ...c, version: existing?.revision ?? 0 }, action, similar, duplicate, existing };
  });
}
