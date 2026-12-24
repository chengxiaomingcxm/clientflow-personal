const groups = [
  [
    "ops",
    "operations",
    "import",
    "export",
    "docs",
    "documentation",
    "customs",
    "accounting",
    "admin",
  ],
  ["info", "office", "contact", "hello"],
  ["cs", "service", "support"],
  ["inquiry", "enquiries", "freight", "logistics", "business", "commercial", "ocean", "air"],
  ["sales", "quotes", "quote", "rates", "pricing"],
];
const nonContactRoles = new Set([
  "noreply",
  "donotreply",
  "postmaster",
  "abuse",
  "privacy",
  "webmaster",
  "hostmaster",
  "careers",
  "career",
  "jobs",
  "job",
  "hr",
  "legal",
  "compliance",
  "security",
  "dmca",
  "unsubscribe",
]);
type Option = { email: string; source: string };
function role(email: string) {
  return email
    .toLowerCase()
    .split("@")[0]
    .split(/[._+-]/)[0];
}
export function isBusinessEmail(email: string) {
  return email.includes("@") && groups.some((group) => group.includes(role(email)));
}
export function isPersonalSameSiteEmail(email: string, site: string) {
  if (!email.includes("@") || !sameSite(email, site)) return false;
  const prefix = role(email);
  const compact = email
    .toLowerCase()
    .split("@")[0]
    .replace(/[._+-]/g, "");
  if (nonContactRoles.has(prefix) || nonContactRoles.has(compact)) return false;
  return !isBusinessEmail(email);
}
export function sameSite(email: string, site: string) {
  try {
    const host = new URL(site).hostname.replace(/^www\./, "");
    const domain = email.toLowerCase().split("@")[1];
    return domain === host || !!domain?.endsWith("." + host);
  } catch {
    return false;
  }
}
export function rankEmails(options: Option[], site: string) {
  const seen = new Set<string>();
  function rank(email: string) {
    const prefix = role(email);
    const tier = groups.findIndex((group) => group.includes(prefix));
    if (tier >= 0) {
      // Tier 0 (ops/import/export/docs/customs) 最优先，个人同域邮箱紧跟在 Tier 0 内
      return tier * 100 + (sameSite(email, site) ? 0 : 50) + groups[tier].indexOf(prefix);
    }
    // 同域名个人决策人邮箱（如 john@company.com）排在 info@ 之前、ops@ 之后
    if (isPersonalSameSiteEmail(email, site)) return 40;
    return Infinity;
  }
  return options
    .filter(({ email }) => {
      const key = email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => rank(a.email) - rank(b.email));
}
export function pickBestAutoEmail(options: Option[], site: string): Option | undefined {
  const ranked = rankEmails(options, site);
  // 自动写入只采纳同域名有效邮箱，避免误写第三方外链邮箱
  return ranked.find((o) => sameSite(o.email, site));
}
