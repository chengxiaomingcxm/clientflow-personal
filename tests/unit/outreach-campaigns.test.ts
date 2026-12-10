import { describe, expect, it } from "vitest";

import {
  buildFollowUpEmailDraft,
  DOCPULSE_DEMO_URL,
  getCampaignConfig,
  isLeadFollowUpDue,
  isRoleBasedEmail,
  prioritizePersonalEmails,
} from "@/lib/outreach/campaigns";
import { evaluateLeadHeuristically } from "@/lib/outreach/heuristic";
import { classifyInboxEnvelope } from "@/lib/outreach/imap";

describe("outreach campaigns, email prioritization, follow-ups & inbox signals", () => {
  it("prioritizes personal decision-maker emails over role-based generic addresses", () => {
    expect(isRoleBasedEmail("info@acme.com")).toBe(true);
    expect(isRoleBasedEmail("hello@acme.com")).toBe(true);
    expect(isRoleBasedEmail("sarah.chen@acme.com")).toBe(false);

    const sorted = prioritizePersonalEmails([
      "info@acme.com",
      "support@acme.com",
      "alex@acme.com",
      "hello@acme.com",
    ]);
    expect(sorted[0]).toBe("alex@acme.com");
  });

  it("scores DocPulse automation agency leads using campaign signals and Demo-First pitch", () => {
    const res = evaluateLeadHeuristically({
      companyName: "FlowOps Studio",
      websiteUrl: "https://flowops.io",
      websiteSummary:
        "We are a boutique n8n and Make.com workflow automation agency building Xero invoice processing pipelines.",
      discoveredEmails: ["info@flowops.io", "founder@flowops.io"],
      teamSize: "10-49",
      campaignKey: "docpulse_automation",
      profile: {
        senderName: "Xiaoming",
        headline: "Independent AI Engineer",
        skills: "Next.js, Python, FastAPI, AI IDP",
        portfolioUrl: "https://chengxiaoming.dev",
        idealClientCriteria: "Async written communication only",
        emailSignature: "",
        emailLanguage: "en",
        activeCampaign: "docpulse_automation",
      },
    });

    expect(res.fitVerdict).toBe("strong_fit");
    expect(res.fitScore).toBeGreaterThanOrEqual(75);
    expect(res.suggestedContactEmail).toBe("founder@flowops.io");
    expect(res.emailBody).toContain(DOCPULSE_DEMO_URL);
    expect(res.emailBody).toContain("redacted sample PDFs");
    expect(res.emailBody).not.toContain("10-minute intro chat");
  });

  it("detects due follow-ups accurately and generates Re: thread follow-up drafts", () => {
    expect(
      isLeadFollowUpDue(
        { status: "sent", followUpAt: "2026-12-10", followUpStage: 1 },
        "2026-12-10",
      ),
    ).toBe(true);
    expect(
      isLeadFollowUpDue(
        { status: "sent", followUpAt: "2026-12-12", followUpStage: 1 },
        "2026-12-10",
      ),
    ).toBe(false);
    expect(
      isLeadFollowUpDue(
        { status: "sent", followUpAt: "2026-12-08", followUpStage: 3 },
        "2026-12-10",
      ),
    ).toBe(false);

    const draft = buildFollowUpEmailDraft({
      companyName: "LedgerWise UK",
      contactName: "David Smith",
      originalSubject: "Faster line-item checks for LedgerWise UK's AP invoices?",
      campaignKey: "docpulse_accounting",
      step: 1,
      emailLanguage: "en",
    });

    expect(draft.subject).toBe("Re: Faster line-item checks for LedgerWise UK's AP invoices?");
    expect(draft.body).toContain("Hi David,");
    expect(draft.body).toContain(DOCPULSE_DEMO_URL);
    expect(getCampaignConfig("docpulse_freight").discoveryPresets.length).toBeGreaterThanOrEqual(3);
  });

  it("classifies IMAP INBOX envelopes into bounce, reply, and ignore", () => {
    const bounce = classifyInboxEnvelope({
      fromEmail: "mailer-daemon@googlemail.com",
      subject: "Delivery Status Notification (Failure) for john@broken-domain.io",
      selfEmail: "me@docpulse.dev",
    });
    expect(bounce.kind).toBe("bounce");
    if (bounce.kind === "bounce") {
      expect(bounce.extractedEmails).toContain("john@broken-domain.io");
    }

    const ooo = classifyInboxEnvelope({
      fromEmail: "sarah@agency.co.uk",
      subject: "Automatic reply: Out of office until Monday",
      selfEmail: "me@docpulse.dev",
    });
    expect(ooo.kind).toBe("ignore");

    const reply = classifyInboxEnvelope({
      fromEmail: "david@ledgerwise.co.uk",
      subject: "Re: Faster line-item checks for LedgerWise",
      selfEmail: "me@docpulse.dev",
    });
    expect(reply).toEqual({
      kind: "reply",
      senderEmail: "david@ledgerwise.co.uk",
      senderDomain: "ledgerwise.co.uk",
    });
  });
});
