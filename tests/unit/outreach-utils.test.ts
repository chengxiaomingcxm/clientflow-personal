import { afterEach, describe, expect, it } from "vitest";

import {
  buildClutchBookmarkletCode,
  decodeBookmarkletBatch,
  encodeBookmarkletBatch,
} from "@/lib/outreach/bookmarklet";
import {
  evaluateLeadHeuristically,
  outreachEvaluationSchema,
  prefersAsyncCommunication,
  summarizeSkillsForPitch,
} from "@/lib/outreach/heuristic";
import { isOutreachEnabledClient, isOutreachEnabledServer } from "@/lib/outreach/feature";
import {
  buildFoxmailMailto,
  buildOutreachEmlDraft,
  SAFE_MAILTO_URL_LIMIT,
} from "@/lib/outreach/mailto";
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
    expect(code).toContain(".provider__highlights-item.location");
    expect(code).toContain('[data-content*="location" i]');
    expect(code).toContain("li.provider");

    // 校验压缩后的书签脚本语法合法，并在模拟 Clutch DOM 下验证多种结构都能提取到地区与人数
    const scriptBody = code.slice("javascript:".length);
    document.body.innerHTML = `
      <ul>
        <li class="provider">
          <h3 class="provider__title"><a href="/profile/studio-one">Studio One</a></h3>
          <a href="https://r.clutch.co/redirect?u=https%3A%2F%2Fstudio-one.co.uk">Visit Website</a>
          <div class="provider__highlights-item location"><span class="locality">London, United Kingdom + 1 location</span></div>
          <div class="provider__highlights-item employees"><span class="employees-count">10 - 49</span></div>
        </li>
        <li class="provider-row">
          <h3><a href="/profile/studio-two">Studio Two</a></h3>
          <a href="https://r.clutch.co/redirect?u=https%3A%2F%2Fstudio-two.com">Visit Website</a>
          <div data-content="<i>Location</i>">Location: New York, NY</div>
          <div data-content="<i>Employees</i>">2 - 9</div>
        </li>
        <div data-provider-id="3">
          <h3 class="company_info"><a href="/profile/studio-three">Studio Three</a></h3>
          <a class="website-link__item" href="https://studio-three.io">Visit</a>
          <meta itemprop="addressLocality" content="Austin" />
          <meta itemprop="addressRegion" content="TX" />
        </div>
        <li class="provider-list-item">
          <h2><a href="/profile/studio-four">Studio Four</a></h2>
          <a target="_blank" rel="nofollow" href="https://studio-four.de">Website</a>
          <div class="provider__highlights-item">$25,000+</div>
          <div class="provider__highlights-item">$100 - $149 / hr</div>
          <div class="provider__highlights-item">50 - 249</div>
          <div class="provider__highlights-item">Berlin, Germany</div>
        </li>
      </ul>
    `;

    let openedUrl = "";
    const fakeWindow = {
      open: (dest: string) => {
        openedUrl = dest;
        return {};
      },
    };
    const fakeLocation = new URL("https://clutch.co/agencies/digital-design");

    const runner = new Function("window", "document", "location", scriptBody);
    runner(fakeWindow, document, fakeLocation);

    expect(openedUrl).toContain("https://clientflow.chengxiaoming.dev/outreach#batch=");
    const hashPart = openedUrl.slice(openedUrl.indexOf("#batch="));
    const captured = decodeBookmarkletBatch(hashPart);
    expect(captured).toHaveLength(4);
    expect(captured[0]).toMatchObject({
      companyName: "Studio One",
      normalizedDomain: "studio-one.co.uk",
      location: "London, United Kingdom",
      teamSize: "10 - 49",
    });
    expect(captured[1]).toMatchObject({
      companyName: "Studio Two",
      normalizedDomain: "studio-two.com",
      location: "New York, NY",
      teamSize: "2 - 9",
    });
    expect(captured[2]).toMatchObject({
      companyName: "Studio Three",
      normalizedDomain: "studio-three.io",
      location: "Austin, TX",
    });
    expect(captured[3]).toMatchObject({
      companyName: "Studio Four",
      normalizedDomain: "studio-four.de",
      location: "Berlin, Germany",
    });
  });

  it("builds CRLF-encoded mailto links for Foxmail, sanitizes ampersands, and flags oversized bodies", () => {
    const shortResult = buildFoxmailMailto({
      to: "hello@agency.com",
      subject: "R&D & Quick question",
      body: "Line 1\nAI Workflow & Native iOS\nLine 3",
    });

    expect(shortResult.exceedsMailtoLimit).toBe(false);
    expect(shortResult.sanitizedAmpersand).toBe(true);
    expect(shortResult.href).not.toContain("%26");
    expect(shortResult.href).toContain(
      "mailto:hello%40agency.com?subject=R%20and%20D%20and%20Quick%20question",
    );
    expect(shortResult.href).toContain(
      "Line%201%0D%0AAI%20Workflow%20and%20Native%20iOS%0D%0ALine%203",
    );
    expect(shortResult.fullBodyForClipboard).toBe("Line 1\nAI Workflow & Native iOS\nLine 3");

    const longBody = "A".repeat(2500);
    const longResult = buildFoxmailMailto({
      to: "hello@agency.com",
      subject: "Long pitch",
      body: longBody,
    });
    expect(longResult.exceedsMailtoLimit).toBe(true);
    expect(longResult.href.length).toBeLessThanOrEqual(SAFE_MAILTO_URL_LIMIT);
    expect(longResult.fullBodyForClipboard).toBe(longBody);
    expect(longResult.fullTextForClipboard).toContain(longBody);

    const omitBodyResult = buildFoxmailMailto({
      to: "hello@agency.com",
      subject: "Quick question",
      body: "Paragraph 1\n\nParagraph 2 with R&D",
      omitBody: true,
    });
    expect(omitBodyResult.href).toBe("mailto:hello%40agency.com?subject=Quick%20question");
    expect(omitBodyResult.href).not.toContain("body=");
    expect(omitBodyResult.exceedsMailtoLimit).toBe(false);
    expect(omitBodyResult.fullBodyForClipboard).toBe("Paragraph 1\n\nParagraph 2 with R&D");
  });

  it("builds RFC-822 X-Unsent EML drafts preserving CRLF line breaks, UTF-8 subjects, and ampersands", () => {
    const eml = buildOutreachEmlDraft({
      to: "hello@pragmati.ca",
      subject: "合作探讨 & Full-Stack Support",
      body: "Hi Pragmatica team,\n\nI'm an Independent AI Workflow & iOS Engineer.\n\nRegards",
      domain: "www.pragmati.ca",
    });

    expect(eml.filename).toBe("foxmail-pragmati.ca.eml");
    expect(eml.content).toContain("To: hello@pragmati.ca\r\n");
    expect(eml.content).toContain("Subject: =?UTF-8?B?");
    expect(eml.content).toContain("X-Unsent: 1\r\n");
    expect(eml.content).toContain('Content-Type: text/plain; charset="utf-8"\r\n');
    expect(eml.content).toContain(
      "\r\n\r\nHi Pragmatica team,\r\n\r\nI'm an Independent AI Workflow & iOS Engineer.\r\n\r\nRegards\r\n",
    );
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
    expect(result.emailBody).not.toMatch(/independent\s+Independent/i);
  });

  it("avoids live call CTAs when async/written communication is preferred and coerces decimal scores", () => {
    const asyncProfile = {
      senderName: "Chengming",
      headline: "Independent Full-Stack & AI Engineer",
      skills: "Next.js, FastAPI, SwiftUI",
      portfolioUrl: "https://chengxiaoming.dev",
      idealClientCriteria:
        "Must be comfortable with async-first communication (written specs, email/Slack) rather than frequent live voice/video calls.",
      emailSignature: "Best,\nChengming",
      emailLanguage: "en" as const,
    };

    expect(prefersAsyncCommunication(asyncProfile)).toBe(true);

    const enResult = evaluateLeadHeuristically({
      companyName: "North Studio",
      websiteUrl: "https://north.studio",
      websiteSummary: "Brand & digital design studio in London.",
      discoveredEmails: ["hello@north.studio"],
      teamSize: "10-49",
      profile: asyncProfile,
    });
    expect(enResult.emailBody).not.toContain("10-minute intro chat");
    expect(enResult.emailBody).not.toMatch(/independent\s+Independent/i);
    expect(enResult.emailBody).toContain("async engineering partner");

    const zhResult = evaluateLeadHeuristically({
      companyName: "North Studio",
      websiteUrl: "https://north.studio",
      websiteSummary: "Brand & digital design studio",
      discoveredEmails: ["hello@north.studio"],
      profile: { ...asyncProfile, emailLanguage: "zh" },
    });
    expect(zhResult.emailBody).not.toContain("10 分钟");
    expect(zhResult.emailBody).toContain("邮件与文档异步协作");

    const parsedDecimal = outreachEvaluationSchema.safeParse({
      fitScore: "87.6",
      fitVerdict: "strong_fit",
      fitSummary: "Good fit.",
      emailSubject: "Subject",
      emailBody: "Body",
    });
    expect(parsedDecimal.success).toBe(true);
    if (parsedDecimal.success) {
      expect(parsedDecimal.data.fitScore).toBe(88);
    }

    // 留空「邮件签名」时不得再强制拼接签名行，技能超过 6 项自动精简，作品集网址仅出现一次
    expect(
      summarizeSkillsForPitch("TS, Next, React, Python, Postgres, Supabase, AI, Stripe, Swift", 6),
    ).toBe("TS, Next, React, Python, Postgres, Supabase");

    const noSigResult = evaluateLeadHeuristically({
      companyName: "Pragmatica",
      websiteUrl: "https://www.pragmati.ca",
      websiteSummary: "Brand identity and UX design studio.",
      discoveredEmails: ["hello@pragmati.ca"],
      profile: {
        ...asyncProfile,
        skills: "TypeScript, Next.js, React, Python, PostgreSQL, Supabase, OpenAI, Stripe, Swift",
        emailSignature: "",
      },
    });
    expect(noSigResult.emailBody).not.toContain("Chengming");
    expect(noSigResult.emailBody).not.toContain("Stripe");
    expect(noSigResult.emailBody.match(/https:\/\/chengxiaoming\.dev/g)).toHaveLength(1);
    expect(noSigResult.emailBody.endsWith("Figma link.")).toBe(true);
  });
});
