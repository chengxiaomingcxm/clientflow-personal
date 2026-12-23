// @vitest-environment node
import { autoMatch } from "@/lib/directory/model";
import { it, expect, vi } from "vitest";
import { allowedSite, publicAddress, visitSite } from "@/lib/directory/public-site";
import { discoverAgencyLeads } from "@/lib/outreach/discovery";
import { step, newTask, queries } from "@/lib/directory/search";
vi.mock("@/lib/outreach/discovery", () => ({ discoverAgencyLeads: vi.fn() }));
vi.mock("@/lib/directory/public-site", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  visitSite: vi.fn(),
}));
const company = {
  key: "OTI-000001",
  line: 2,
  fields: { 公司名称: "Fixture Inc" },
  raw: {
    Name: "Fixture Inc",
    City: "Test",
    State: "PA",
    Phone: "5550101234",
    "FF DBA Name 1": "Fixture Shipping",
    "Street 1": "1 West St",
  },
  logs: [],
};
it("filters directories and non-public addresses before collecting evidence", () => {
  for (const ip of ["127.0.0.1", "169.254.169.254", "10.2.0.1", "::ffff:192.168.1.1", "::1"])
    expect(publicAddress(ip)).toBe(false);
  for (const url of [
    "https://linkedin.com",
    "http://www.fmc.gov",
    "https://maps.google.com",
    "http://localhost",
  ])
    expect(allowedSite(new URL(url))).toBe(false);
});
it("uses cached evidence and stops after a strong match without a paid query", async () => {
  expect(queries(company)).toHaveLength(3);
  const task = newTask();
  const url = "https://fixture.example.org";
  const request = vi
    .fn()
    .mockResolvedValueOnce({ cached: [url, "https://other.example.org"] })
    .mockResolvedValueOnce({
      cached: [
        {
          text: "Fixture Shipping freight Test PA 1 West St +1 555-010-1234",
          url,
          emails: ["sales@example.org", "info@example.org"],
        },
      ],
    });
  await step(company, task, request);
  await step(company, task, request);
  expect(task.findings[0].emailOptions?.[0]).toEqual({ email: "info@example.org", source: url });
  const match = task.findings[0].candidate;
  expect(autoMatch(company, match)).toBe(true);
  expect(autoMatch(company, { ...match, city: "", state: "", freight: false })).toBe(false);
  expect(autoMatch(company, { ...match, state: "NJ" })).toBe(false);
  expect(task.queue).toEqual([]);
  expect(task.findings[0].points).toBe(100);
  expect(task.state).toBe("待复核");
  expect(discoverAgencyLeads).not.toHaveBeenCalled();
  expect(visitSite).not.toHaveBeenCalled();
});
it("blocks paid work at the ceiling and backs off after 429", async () => {
  const task = newTask();
  await step(company, task, async () => ({ blocked: true }));
  expect(task.state).toBe("预算已用尽");
  expect(discoverAgencyLeads).not.toHaveBeenCalled();
  const limited = newTask();
  vi.mocked(discoverAgencyLeads).mockResolvedValue({
    ok: false,
    code: "upstream_error",
    message: "HTTP 429",
  });
  await step(company, limited, async () => ({ cached: null }));
  expect(limited.wait).toBeGreaterThan(Date.now());
  expect(limited.round).toBe(0);
});
it("distinguishes an exhausted empty search from a failed page", async () => {
  const empty = newTask();
  for (const q of queries(company)) await step(company, empty, async () => ({ cached: [], q }));
  expect(empty.state).toBe("未找到");
  const failed = newTask();
  failed.round = 3;
  failed.queue = ["https://fixture.example.org"];
  vi.mocked(visitSite).mockRejectedValue(Error("timeout"));
  await step(company, failed, async () => ({ cached: null }));
  expect(failed.state).toBe("failed");
  expect(failed.retryUrls).toHaveLength(1);
});

it("prioritizes location pages and keeps same-domain department alternatives", async () => {
  const { findContactAndAboutLinks } = await import("@/lib/outreach/scraper");
  const { directoryEmails } = await import("@/lib/directory/public-site");
  const site = "https://www.djpowers.com";
  const links = findContactAndAboutLinks(
    '<a href="/about">About</a><a href="/services">Services</a><a href="/locations.php">Locations</a>',
    site,
    true,
  );
  expect(links[0]).toBe(site + "/locations.php");
  expect(
    directoryEmails(
      '<a href="mailto:transeas.djp@djpowers.com">NVOCC</a> noreply@djpowers.com unrelated@third.test',
      site,
    ),
  ).toEqual(["transeas.djp@djpowers.com"]);
});
