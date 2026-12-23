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
  ["sales", "quotes", "quote", "rates", "pricing"],
  ["inquiry", "enquiries", "freight", "logistics", "business", "commercial", "ocean", "air"],
];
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
    if (tier < 0) return Infinity;
    return tier * 100 + (sameSite(email, site) ? 0 : 50) + groups[tier].indexOf(prefix);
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
