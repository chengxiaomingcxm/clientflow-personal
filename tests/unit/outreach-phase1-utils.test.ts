import { describe, expect, it } from "vitest";

import { buildUniversalDirectoryBookmarkletCode } from "@/lib/outreach/bookmarklet";
import {
  buildLinkedInConnectNote,
  buildLinkedInSearchUrl,
  getLinkedInSynergyState,
  hasLinkedInConnectSent,
  markLinkedInConnectInNotes,
  OUTREACH_CAMPAIGN_KEYS,
  OUTREACH_CAMPAIGNS,
} from "@/lib/outreach/campaigns";
import {
  buildApolloEnrichmentCsv,
  buildInstantlyCampaignCsv,
  escapeCsvCell,
  selectLeadsForApolloEnrichment,
  selectLeadsForInstantlyExport,
} from "@/lib/outreach/export";
import { isDirectoryDomain } from "@/lib/outreach/parsers";
import type { OutreachLead } from "@/lib/outreach/queries";

function makeLead(overrides: Partial<OutreachLead>): OutreachLead {
  return {
    id: overrides.id ?? "lead-1",
    companyName: overrides.companyName ?? "FlowOps Studio",
    websiteUrl: overrides.websiteUrl ?? "https://flowops.io",
    normalizedDomain: overrides.normalizedDomain ?? "flowops.io",
    source: "bookmarklet",
    sourceUrl: null,
    location: "London, UK",
    teamSize: "10 - 49",
    contactName: "Alex Chen",
    contactEmail: "alex@flowops.io",
    discoveredEmails: [],
    websiteSummary: "n8n & Make automation studio",
    fitScore: 88,
    fitVerdict: "strong_fit",
    fitSummary: "Builds n8n invoice workflows for clients.",
    painPoints: [],
    emailSubject: "Self-hosted HITL review for FlowOps",
    emailBody: "Hi Alex,\n\nQuick demo link.",
    status: "evaluated",
    campaignKey: "docpulse_automation",
    followUpStage: 0,
    linkedinUrl: null,
    sentAt: null,
    followUpAt: null,
    notes: null,
    convertedClientId: null,
    createdAt: "2026-12-09T06:00:00.000Z",
    updatedAt: "2026-12-09T06:00:00.000Z",
    ...overrides,
  };
}

describe("Phase 1 outreach campaign directories & LinkedIn synergy helpers", () => {
  it("provides vertical directory sources for every campaign", () => {
    for (const key of OUTREACH_CAMPAIGN_KEYS) {
      expect(OUTREACH_CAMPAIGNS[key].directorySources.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("generates <= 280 char plain-text LinkedIn notes without URLs for all campaigns", () => {
    for (const key of OUTREACH_CAMPAIGN_KEYS) {
      for (const lang of ["en", "zh"] as const) {
        const note = buildLinkedInConnectNote({
          companyName: "Very Long Automation & Accounting Consulting Partners International LLC",
          contactName: "Sarah Connor",
          campaignKey: key,
          emailLanguage: lang,
        });
        expect(note.length).toBeLessThanOrEqual(280);
        expect(note).not.toMatch(/https?:\/\//i);
      }
    }
  });

  it("tracks LinkedIn Connect markers idempotently in lead notes and classifies synergy state", () => {
    expect(hasLinkedInConnectSent(null)).toBe(false);
    const updated = markLinkedInConnectInNotes("Met at directory", "2026-12-10");
    expect(updated).toBe("Met at directory\n[LI_SENT 2026-12-10]");
    expect(hasLinkedInConnectSent(updated)).toBe(true);
    expect(markLinkedInConnectInNotes(updated, "2026-12-11")).toBe(updated);

    expect(
      getLinkedInSynergyState(
        { status: "sent", sentAt: "2026-12-09T10:00:00.000Z", notes: null },
        "2026-12-10",
      ),
    ).toBe("due_now");

    expect(
      getLinkedInSynergyState(
        { status: "sent", sentAt: "2026-12-10T10:00:00.000Z", notes: null },
        "2026-12-10",
      ),
    ).toBe("tomorrow");

    expect(
      getLinkedInSynergyState(
        { status: "sent", sentAt: "2026-12-09T10:00:00.000Z", notes: updated },
        "2026-12-10",
      ),
    ).toBe("done");
  });

  it("builds LinkedIn search URL or uses existing profile URL", () => {
    expect(
      buildLinkedInSearchUrl({
        companyName: "FlowOps",
        contactName: "Alex",
        linkedinUrl: "https://www.linkedin.com/in/alex-flowops",
        campaignKey: "docpulse_automation",
      }),
    ).toBe("https://www.linkedin.com/in/alex-flowops");

    expect(
      buildLinkedInSearchUrl({
        companyName: "FlowOps",
        contactName: "Alex Chen",
        linkedinUrl: null,
        campaignKey: "docpulse_automation",
      }),
    ).toContain("https://www.linkedin.com/search/results/people/?keywords=");
  });
});

describe("Phase 1 Apollo / Instantly CSV export & directory filtering", () => {
  it("escapes CSV cells per RFC-4180 and separates Apollo vs Instantly export cohorts", () => {
    expect(escapeCsvCell('Hello, "World"\nLine 2')).toBe('"Hello, ""World""\nLine 2"');

    const leads = [
      makeLead({ id: "direct", contactEmail: "alex@flowops.io", status: "evaluated" }),
      makeLead({
        id: "generic",
        companyName: "Hello Studio",
        normalizedDomain: "hellostudio.io",
        contactEmail: "hello@hellostudio.io",
        status: "evaluated",
      }),
      makeLead({
        id: "missing",
        companyName: "NoMail Agency",
        normalizedDomain: "nomail.io",
        contactEmail: null,
        status: "new",
      }),
      makeLead({
        id: "sent",
        companyName: "Already Sent",
        normalizedDomain: "sent.io",
        contactEmail: "ceo@sent.io",
        status: "sent",
      }),
    ];

    const apolloLeads = selectLeadsForApolloEnrichment(leads);
    expect(apolloLeads.map((l) => l.id)).toEqual(["generic", "missing"]);
    const apolloCsv = buildApolloEnrichmentCsv(apolloLeads);
    expect(apolloCsv).toContain("Company Name,Website,Domain");
    expect(apolloCsv).toContain("generic_role");
    expect(apolloCsv).toContain("missing");

    const instantlyAll = selectLeadsForInstantlyExport(leads);
    expect(instantlyAll.map((l) => l.id)).toEqual(["direct", "generic"]);
    const instantlyPersonal = selectLeadsForInstantlyExport(leads, { personalEmailOnly: true });
    expect(instantlyPersonal.map((l) => l.id)).toEqual(["direct"]);

    const instantlyCsv = buildInstantlyCampaignCsv(instantlyPersonal, "en");
    expect(instantlyCsv).toContain("email,first_name,company_name");
    expect(instantlyCsv).toContain("alex@flowops.io,Alex,FlowOps Studio");
  });

  it("recognizes vertical directory domains and includes them in the universal bookmarklet", () => {
    expect(isDirectoryDomain("make.com")).toBe(true);
    expect(isDirectoryDomain("www.xero.com")).toBe(true);
    expect(isDirectoryDomain("quickbooks.intuit.com")).toBe(true);
    expect(isDirectoryDomain("wcaworld.com")).toBe(true);
    expect(isDirectoryDomain("flowops.io")).toBe(false);

    const code = buildUniversalDirectoryBookmarkletCode("https://clientflow.chengxiaoming.dev");
    expect(code).toContain("make.com");
    expect(code).toContain("wcaworld.com");
    expect(code).toContain("xero.com");
  });
});
