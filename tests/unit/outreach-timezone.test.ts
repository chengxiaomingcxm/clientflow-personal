import { describe, expect, it } from "vitest";

import {
  extractLocationHintFromWebsiteText,
  getSendTimeRecommendation,
  resolveCompanyTimezone,
} from "@/lib/outreach/timezone";

describe("resolveCompanyTimezone", () => {
  it("resolves major global design hub cities, states, and countries accurately", () => {
    const cases: Array<[string, string]> = [
      ["London, UK", "Europe/London"],
      ["New York, NY", "America/New_York"],
      ["San Francisco, California", "America/Los_Angeles"],
      ["Austin, TX", "America/Chicago"],
      ["Denver, CO", "America/Denver"],
      ["Phoenix, AZ", "America/Phoenix"],
      ["Berlin, Germany", "Europe/Berlin"],
      ["Lisbon, Portugal", "Europe/Lisbon"],
      ["Warsaw, Poland", "Europe/Warsaw"],
      ["Kyiv, Ukraine", "Europe/Kyiv"],
      ["Sydney, Australia", "Australia/Sydney"],
      ["Tokyo, Japan", "Asia/Tokyo"],
      ["Shanghai, China", "Asia/Shanghai"],
      ["Toronto, Canada", "America/Toronto"],
      ["Europe/Amsterdam", "Europe/Amsterdam"],
    ];

    for (const [location, expectedTz] of cases) {
      const resolved = resolveCompanyTimezone({ location });
      expect(resolved, `location="${location}"`).not.toBeNull();
      expect(resolved?.timeZone, `location="${location}"`).toBe(expectedTz);
      expect(resolved?.source).toBe("location");
    }
  });

  it("handles two-letter US/Canada codes safely without false positives", () => {
    expect(resolveCompanyTimezone({ location: "Portland, OR" })?.timeZone).toBe(
      "America/Los_Angeles",
    );
    expect(resolveCompanyTimezone({ location: "Austin, TX" })?.timeZone).toBe("America/Chicago");
    expect(resolveCompanyTimezone({ location: "Ontario, CA" })?.timeZone).toBe("America/Toronto");
    expect(resolveCompanyTimezone({ location: "Vancouver, BC, CA" })?.timeZone).toBe(
      "America/Vancouver",
    );

    // 德国 ISO 国家码 DE 不得误判为美国特拉华州
    expect(resolveCompanyTimezone({ location: "Berlin, DE" })?.timeZone).toBe("Europe/Berlin");
    expect(resolveCompanyTimezone({ location: "Nuremberg, DE" })?.timeZone).toBe("Europe/Berlin");

    // 英文普通句子包含 in / or 不得误判为州缩写
    expect(
      resolveCompanyTimezone({ location: "Studio working in digital design or branding" }),
    ).toBeNull();
  });

  it("falls back to country-code TLDs while ignoring generic domains", () => {
    expect(resolveCompanyTimezone({ normalizedDomain: "studioalpha.co.uk" })).toMatchObject({
      timeZone: "Europe/London",
      source: "domain_tld",
      confidence: "medium",
    });
    expect(resolveCompanyTimezone({ normalizedDomain: "designhaus.de" })?.timeZone).toBe(
      "Europe/Berlin",
    );
    expect(resolveCompanyTimezone({ normalizedDomain: "harbour.com.au" })?.timeZone).toBe(
      "Australia/Sydney",
    );
    expect(resolveCompanyTimezone({ normalizedDomain: "kanso.jp" })?.timeZone).toBe("Asia/Tokyo");

    expect(resolveCompanyTimezone({ normalizedDomain: "acme.com" })).toBeNull();
    expect(resolveCompanyTimezone({ normalizedDomain: "acme.io" })).toBeNull();
    expect(resolveCompanyTimezone({ normalizedDomain: "acme.ai" })).toBeNull();
    expect(resolveCompanyTimezone({ normalizedDomain: "acme.co" })).toBeNull();
  });

  it("extracts location hints from scraped website summary as third-tier fallback", () => {
    const summary =
      "Studio Nord is an independent digital product agency based in Amsterdam crafting web apps.";
    expect(extractLocationHintFromWebsiteText(summary)).toBe("Amsterdam");

    const resolved = resolveCompanyTimezone({
      normalizedDomain: "studionord.io",
      websiteSummary: summary,
    });
    expect(resolved).toMatchObject({
      timeZone: "Europe/Amsterdam",
      source: "website_text",
      confidence: "low",
    });
  });
});

describe("getSendTimeRecommendation", () => {
  it("handles London GMT winter and BST summer daylight saving accurately", () => {
    // 2026-12-09 09:30Z -> 伦敦周三 09:30 GMT (UTC+0), 上海 17:30 (UTC+8)
    const winterRec = getSendTimeRecommendation({
      location: "London, UK",
      now: new Date("2026-12-09T09:30:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "zh",
    });
    expect(winterRec).not.toBeNull();
    expect(winterRec?.status).toBe("optimal");
    expect(winterRec?.recipientUtcOffsetLabel).toBe("UTC+0");
    expect(winterRec?.offsetDiffMinutes).toBe(-480);
    expect(winterRec?.offsetDiffLabel).toBe("比你慢 8 小时");
    expect(winterRec?.recommendedWindowUser).toContain("今天 17:30–19:00");
    expect(winterRec?.foxmailScheduleAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(winterRec?.isWeekdayPrimeDay).toBe(true);

    // 2026-07-08 08:30Z -> 伦敦夏令时周三 09:30 BST (UTC+1), 上海 16:30 (UTC+8)
    const summerRec = getSendTimeRecommendation({
      location: "London, UK",
      now: new Date("2026-07-08T08:30:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "zh",
    });
    expect(summerRec?.status).toBe("optimal");
    expect(summerRec?.recipientUtcOffsetLabel).toBe("UTC+1");
    expect(summerRec?.offsetDiffMinutes).toBe(-420);
    expect(summerRec?.offsetDiffLabel).toBe("比你慢 7 小时");
  });

  it("handles New York EST winter vs EDT summer and suggests exact Foxmail wait schedule", () => {
    // 2026-12-09 04:54Z -> 纽约周二 23:54 EST (UTC-5), 上海周三 12:54
    const nyWinterWait = getSendTimeRecommendation({
      location: "New York, NY",
      now: new Date("2026-12-09T04:54:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "zh",
    });
    expect(nyWinterWait).not.toBeNull();
    expect(nyWinterWait?.status).toBe("wait");
    expect(nyWinterWait?.recipientUtcOffsetLabel).toBe("UTC-5");
    expect(nyWinterWait?.offsetDiffMinutes).toBe(-780);
    expect(nyWinterWait?.recipientTimeFormatted).toBe("周二 23:54");
    // 纽约周三 09:30 EST = 14:30Z = 上海 2026-12-09 22:30
    expect(nyWinterWait?.foxmailScheduleAt).toBe("2026-12-09 22:30");

    // 2026-07-08 13:30Z -> 纽约夏令时周三 09:30 EDT (UTC-4), 上海 21:30
    const nySummerOptimal = getSendTimeRecommendation({
      location: "New York, NY",
      now: new Date("2026-07-08T13:30:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "en",
    });
    expect(nySummerOptimal?.status).toBe("optimal");
    expect(nySummerOptimal?.recipientUtcOffsetLabel).toBe("UTC-4");
    expect(nySummerOptimal?.offsetDiffMinutes).toBe(-720);
    expect(nySummerOptimal?.offsetDiffLabel).toBe("12h behind");
  });

  it("avoids Monday early-morning inbox rush and rolls Friday afternoon / weekend to Monday", () => {
    // 2026-12-07 周一 09:15 伦敦
    const monEarly = getSendTimeRecommendation({
      location: "London",
      now: new Date("2026-12-07T09:15:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "zh",
    });
    expect(monEarly?.status).toBe("good");
    expect(monEarly?.foxmailScheduleAt).toBe("2026-12-07 18:00");

    // 2026-12-11 周五 15:00 伦敦 -> 顺延到下周一 2026-12-14 10:00 GMT (上海 18:00)
    const friAfternoon = getSendTimeRecommendation({
      location: "London",
      now: new Date("2026-12-11T15:00:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "zh",
    });
    expect(friAfternoon?.status).toBe("wait");
    expect(friAfternoon?.foxmailScheduleAt).toBe("2026-12-14 18:00");

    // 2026-12-12 周六 10:00 伦敦 -> 顺延到周一 2026-12-14 18:00 上海
    const saturday = getSendTimeRecommendation({
      location: "London",
      now: new Date("2026-12-12T10:00:00Z"),
      userTimeZone: "Asia/Shanghai",
      locale: "en",
    });
    expect(saturday?.status).toBe("wait");
    expect(saturday?.foxmailScheduleAt).toBe("2026-12-14 18:00");
    expect(saturday?.headline).toContain("Weekend locally");
  });
});
