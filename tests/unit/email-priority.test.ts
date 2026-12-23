import { expect, it } from "vitest";
import { isBusinessEmail, rankEmails } from "@/lib/directory/email-priority";
it("orders business roles, preserves evidence and deduplicates case variants", () => {
  const options = ["sales", "cs", "info", "docs", "ops", "OPS"].map((role, i) => ({
    email: role + "@example.org",
    source: String(i),
  }));
  expect(rankEmails(options, "https://www.example.org").map((o) => o.source)).toEqual([
    "4",
    "3",
    "2",
    "1",
    "0",
  ]);
  for (const role of ["docs", "documentation", "customs", "accounting", "admin"])
    expect(isBusinessEmail(role + "@example.org")).toBe(true);
  expect(isBusinessEmail("person@example.org")).toBe(false);
});
