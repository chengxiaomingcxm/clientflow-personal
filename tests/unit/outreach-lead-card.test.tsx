import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/components/i18n/locale-provider";
import { OutreachLeadCard } from "@/components/outreach/outreach-lead-card";
import type { OutreachLead } from "@/lib/outreach/queries";

function makeLead(overrides: Partial<OutreachLead> = {}): OutreachLead {
  return {
    id: "lead-1",
    companyName: "Digital Butlers",
    websiteUrl: "https://digitalbutlers.team",
    normalizedDomain: "digitalbutlers.team",
    source: "bookmarklet",
    sourceUrl: null,
    location: "Limassol, CY",
    teamSize: "10 - 49",
    contactName: null,
    contactEmail: null,
    discoveredEmails: [],
    websiteSummary: null,
    fitScore: 82,
    fitVerdict: "strong_fit",
    fitSummary: "Focuses on digital design services.",
    painPoints: ["No public email detected yet"],
    emailSubject: "Overflow full-stack dev support for Digital Butlers",
    emailBody: "Hi Digital Butlers team,\n\nParagraph 2 with R&D.",
    status: "evaluated",
    campaignKey: "design_agency",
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

describe("OutreachLeadCard Foxmail guard & inline feedback", () => {
  const originalLocation = window.location;
  let clipboardWriteText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clipboardWriteText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardWriteText },
      configurable: true,
    });
    Object.defineProperty(window, "location", {
      value: { href: "https://clientflow.chengxiaoming.dev/outreach" },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      value: originalLocation,
      configurable: true,
    });
  });

  it("warns and pauses before launching Foxmail when recipient email is missing", async () => {
    const onCheckDuplicate = vi.fn();
    const onRecordFoxmailLaunch = vi.fn();
    const onNotice = vi.fn();

    render(
      <LocaleProvider initialLocale="zh">
        <OutreachLeadCard
          lead={makeLead({ contactEmail: null })}
          sentRecords={[]}
          nowMs={null}
          userTimeZone={null}
          isEvaluating={false}
          onEvaluate={vi.fn()}
          onPatch={vi.fn()}
          onConvert={vi.fn()}
          onDelete={vi.fn()}
          onCheckDuplicate={onCheckDuplicate}
          onRecordFoxmailLaunch={onRecordFoxmailLaunch}
          onNotice={onNotice}
        />
      </LocaleProvider>,
    );

    expect(screen.getByPlaceholderText("未抓到邮箱，请手动填写")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "在 Foxmail 中打开" }));

    expect(onCheckDuplicate).not.toHaveBeenCalled();
    expect(onRecordFoxmailLaunch).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "未填写收件人邮箱：直接打开 Foxmail 时收件人栏会是空的",
    );
  });

  it("copies formatted body, omits body in mailto href, and shows inline card paste hint", async () => {
    const onCheckDuplicate = vi.fn().mockResolvedValue({
      ok: true,
      hasDuplicates: false,
      hasExactEmailMatch: false,
      hasDomainMatch: false,
      imapConfigured: false,
      imapChecked: false,
      imapError: null,
      matches: [],
    });
    const onRecordFoxmailLaunch = vi.fn().mockResolvedValue(undefined);
    const onNotice = vi.fn();

    render(
      <LocaleProvider initialLocale="zh">
        <OutreachLeadCard
          lead={makeLead({ contactEmail: "hello@digitalbutlers.team" })}
          sentRecords={[]}
          nowMs={null}
          userTimeZone={null}
          isEvaluating={false}
          onEvaluate={vi.fn()}
          onPatch={vi.fn()}
          onConvert={vi.fn()}
          onDelete={vi.fn()}
          onCheckDuplicate={onCheckDuplicate}
          onRecordFoxmailLaunch={onRecordFoxmailLaunch}
          onNotice={onNotice}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "在 Foxmail 中打开" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Ctrl+V");
    });

    expect(clipboardWriteText).toHaveBeenCalledWith(
      "Hi Digital Butlers team,\n\nParagraph 2 with R&D.",
    );
    expect(window.location.href).toBe(
      "mailto:hello%40digitalbutlers.team?subject=Overflow%20full-stack%20dev%20support%20for%20Digital%20Butlers",
    );
    expect(window.location.href).not.toContain("body=");
    expect(onRecordFoxmailLaunch).toHaveBeenCalledWith({
      recipientEmail: "hello@digitalbutlers.team",
      normalizedDomain: "digitalbutlers.team",
      subject: "Overflow full-stack dev support for Digital Butlers",
    });
  });
});
