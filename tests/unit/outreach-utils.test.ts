import { afterEach, describe, expect, it } from "vitest";

import {
  buildClutchBookmarkletCode,
  decodeBookmarkletBatch,
  encodeBookmarkletBatch,
} from "@/lib/outreach/bookmarklet";
import { outreachEvaluationSchema, evaluateLeadHeuristically } from "@/lib/outreach/heuristic";
import { isOutreachEnabledClient, isOutreachEnabledServer } from "@/lib/outreach/feature";
import { buildFoxmailMailto, SAFE_MAILTO_URL_LIMIT } from "@/lib/outreach/mailto";
import {
  isDirectoryDomain,
  isPublicWebsiteUrl,
  normalizeWebsiteUrl,
  parseBulkUrlLines,
  parseLeadsCsv,
  unwrapClutchRedirectUrl,
} from "@/lib/outreach/parsers";

describe("outreach feature isolation flags", () => {
  const originalServerFlag = process.env.ENABLE_OUTREACH;
  const originalClientFlag = process.env.NEXT_PUBLIC_ENABLE_OUTREACH;

  afterEach(() => {
    process.env.ENABLE_OUTREACH = originalServerFlag;
    process.env.NEXT_PUBLIC_ENABLE_OUTREACH = originalClientFlag;
  });

  it("stays disabled by default so demo environments never expose outreach", () => {
    delete process.env.ENABLE_OUTREACH;
    delete process.env.NEXT_PUBLIC_ENABLE_OUTREACH;

    expect(isOutreachEnabledClient()).toBe(false);
    expect(isOutreachEnabledServer()).toBe(false);
  });

  it("requires both server and public flags to enable server routes", () => {
    process.env.NEXT_PUBLIC_ENABLE_OUTREACH = "true";
    delete process.env.ENABLE_OUTREACH;
    expect(isOutreachEnabledClient()).toBe(true);
    expect(isOutreachEnabledServer()).toBe(false);

    process.env.ENABLE_OUTREACH = "true";
    expect(isOutreachEnabledServer()).toBe(true);
  });
});

describe("outreach URL normalization, SSRF guard & directory filtering", () => {
  it("unwraps Clutch redirect URLs and normalizes domains", () => {
    const raw =
      "https://r.clutch.co/redirect?u=https%3A%2F%2Fwww.studio-north.co.uk%2F%3Futm_source%3Dclutch";
    expect(unwrapClutchRedirectUrl(raw)).toBe("https://www.studio-north.co.uk/?utm_source=clutch");

    const normalized = normalizeWebsiteUrl(raw);
    expect(normalized).toEqual({
      websiteUrl: "https://www.studio-north.co.uk",
      normalizedDomain: "studio-north.co.uk",
    });
  });

  it("blocks localhost, private IPv4 ranges, link-local metadata, and credentials", () => {
    expect(isPublicWebsiteUrl("http://localhost:3000")).toBe(false);
    expect(isPublicWebsiteUrl("http://127.0.0.1/admin")).toBe(false);
    expect(isPublicWebsiteUrl("http://10.0.0.5")).toBe(false);
    expect(isPublicWebsiteUrl("http://172.16.0.1")).toBe(false);
    expect(isPublicWebsiteUrl("http://192.168.1.1")).toBe(false);
    expect(isPublicWebsiteUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isPublicWebsiteUrl("https://user:pass@agency.com")).toBe(false);
    expect(isPublicWebsiteUrl("ftp://agency.com")).toBe(false);

    expect(isPublicWebsiteUrl("https://www.northdesign.io")).toBe(true);
  });

  it("filters directory and social domains", () => {
    expect(isDirectoryDomain("clutch.co")).toBe(true);
    expect(isDirectoryDomain("linkedin.com")).toBe(true);
    expect(isDirectoryDomain("studioalpha.design")).toBe(false);
  });
});

describe("outreach bulk URL & Apollo CSV importers", () => {
  it("parses mixed bulk lines and deduplicates by normalized domain", () => {
    const leads = parseBulkUrlLines(`
      # comment line
      https://www.alpha.design?utm_source=clutch
      Alpha Studio | https://alpha.design/about | hi@alpha.design
      Beta Creative, https://betacreative.io, hello@betacreative.io
      https://clutch.co/profile/ignored
      http://127.0.0.1:8080
    `);

    expect(leads).toHaveLength(2);
    expect(leads[0]).toMatchObject({
      normalizedDomain: "alpha.design",
      source: "manual",
    });
    expect(leads[1]).toMatchObject({
      companyName: "Beta Creative",
      normalizedDomain: "betacreative.io",
      contactEmail: "hello@betacreative.io",
    });
  });

  it("parses Apollo/Hunter CSV with quoted commas and deduplicates domains", () => {
    const csv = [
      "Company Name,Website,Work Email,First Name,Last Name,City,# Employees",
      '"North & Co, LLC",https://www.northco.studio,alex@northco.studio,Alex,Morgan,"London, UK",12',
      '"North & Co Duplicate",https://northco.studio,team@northco.studio,Sam,Lee,London,12',
      '"Pixel Craft",https://pixelcraft.agency,contact@pixelcraft.agency,Mia,Chen,Berlin,8',
    ].join("\n");

    const leads = parseLeadsCsv(csv);
    expect(leads).toHaveLength(2);
    expect(leads[0]).toMatchObject({
      companyName: "North & Co, LLC",
      normalizedDomain: "northco.studio",
      contactName: "Alex Morgan",
      contactEmail: "alex@northco.studio",
      location: "London, UK",
      teamSize: "12",
      source: "csv",
    });
    expect(leads[1].normalizedDomain).toBe("pixelcraft.agency");
  });
});

describe("outreach Clutch bookmarklet & Foxmail mailto builder", () => {
  it("round-trips UTF-8 bookmarklet batches and ignores directory links", () => {
    const encoded = encodeBookmarkletBatch([
      {
        n: "Studio 壹",
        w: "https://r.clutch.co/redirect?u=https%3A%2F%2Fstudio-one.co",
        l: "London",
        s: "10 - 49",
      },
      { n: "Clutch Link", w: "https://clutch.co/agencies/digital-design" },
    ]);

    const decoded = decodeBookmarkletBatch(`#batch=${encoded}`);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]).toMatchObject({
      companyName: "Studio 壹",
      normalizedDomain: "studio-one.co",
      location: "London",
      teamSize: "10 - 49",
      source: "bookmarklet",
    });

    const code = buildClutchBookmarkletCode("https://clientflow.chengxiaoming.dev/");
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).toContain("https://clientflow.chengxiaoming.dev");
  });

  it("builds CRLF-encoded mailto links for Foxmail and flags oversized bodies", () => {
    const shortResult = buildFoxmailMailto({
      to: "hello@agency.com",
      subject: "Quick question",
      body: "Line 1\nLine 2",
    });

    expect(shortResult.exceedsMailtoLimit).toBe(false);
    expect(shortResult.href).toContain("mailto:hello%40agency.com?subject=Quick%20question");
    expect(shortResult.href).toContain("Line%201%0D%0ALine%202");

    const longBody = "A".repeat(2500);
    const longResult = buildFoxmailMailto({
      to: "hello@agency.com",
      subject: "Long pitch",
      body: longBody,
    });
    expect(longResult.exceedsMailtoLimit).toBe(true);
    expect(longResult.href.length).toBeLessThanOrEqual(SAFE_MAILTO_URL_LIMIT);
    expect(longResult.fullTextForClipboard).toContain(longBody);
  });
});

describe("outreach heuristic evaluator", () => {
  it("scores boutique design studios highly and produces a valid Zod-validated draft", () => {
    const result = evaluateLeadHeuristically({
      companyName: "Lumen Brand Studio",
      websiteUrl: "https://lumenbrand.studio",
      websiteSummary:
        "Boutique brand identity, UI/UX design, and Webflow studio based in Amsterdam for startups.",
      discoveredEmails: ["hello@lumenbrand.studio"],
      teamSize: "10-49",
      profile: {
        senderName: "Xiaoming",
        headline: "Independent Full-Stack Engineer",
        skills: "Next.js, React, Supabase",
        portfolioUrl: "https://chengxiaoming.dev",
        idealClientCriteria: "Design agencies",
        emailSignature: "Best,\nXiaoming",
        emailLanguage: "en",
      },
    });

    expect(outreachEvaluationSchema.safeParse(result).success).toBe(true);
    expect(result.fitScore).toBeGreaterThanOrEqual(75);
    expect(result.fitVerdict).toBe("strong_fit");
    expect(result.suggestedContactEmail).toBe("hello@lumenbrand.studio");
    expect(result.detectedLocation).toBe("Amsterdam");
    expect(result.emailBody).toContain("https://chengxiaoming.dev");
  });
});
