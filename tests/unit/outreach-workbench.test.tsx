import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/components/i18n/locale-provider";
import { OutreachWorkbench } from "@/components/outreach/outreach-workbench";
import type { OutreachLead, OutreachProfile } from "@/lib/outreach/queries";

const BASE_PROFILE: OutreachProfile = {
  senderName: "Xiaoming",
  headline: "Independent Full-Stack Developer",
  skills: "Next.js, React, TypeScript",
  portfolioUrl: "https://chengxiaoming.dev",
  idealClientCriteria: "Boutique digital design studios",
  emailSignature: "",
  emailLanguage: "en",
  activeCampaign: "design_agency",
  updatedAt: "2026-12-09T06:00:00.000Z",
};

function makeLead(overrides: Partial<OutreachLead>): OutreachLead {
  return {
    id: overrides.id ?? "lead-1",
    companyName: overrides.companyName ?? "Agency One",
    websiteUrl: overrides.websiteUrl ?? "https://agency-one.com",
    normalizedDomain: overrides.normalizedDomain ?? "agency-one.com",
    source: "bookmarklet",
    sourceUrl: null,
    location: "London, UK",
    teamSize: "10 - 49",
    contactName: null,
    contactEmail: null,
    discoveredEmails: [],
    websiteSummary: null,
    fitScore: 85,
    fitVerdict: "strong_fit",
    fitSummary: "Good fit.",
    painPoints: [],
    emailSubject: "Subject",
    emailBody: "Body",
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

function renderWorkbench(leads: OutreachLead[]) {
  return render(
    <LocaleProvider initialLocale="zh">
      <OutreachWorkbench
        initialProfile={BASE_PROFILE}
        initialLeads={leads}
        initialSentRecords={[]}
        discoveryStatus={{ serper: false, tavily: false, google_places: false }}
        serverAiConfigured={true}
        serverImapConfigured={true}
      />
    </LocaleProvider>,
  );
}

describe("OutreachWorkbench processed lead hiding", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides sent, skipped, replied, and converted leads by default and scopes quick filters to pending leads", () => {
    const leads: OutreachLead[] = [
      makeLead({
        id: "lead-new",
        companyName: "Fresh Studio",
        normalizedDomain: "freshstudio.io",
        status: "new",
        fitScore: null,
        fitVerdict: null,
        contactEmail: null,
      }),
      makeLead({
        id: "lead-eval",
        companyName: "Pronto Marketing",
        normalizedDomain: "prontomarketing.com",
        status: "evaluated",
        fitVerdict: "strong_fit",
        contactEmail: "hello@prontomarketing.com",
      }),
      makeLead({
        id: "lead-sent",
        companyName: "Nika Agency",
        normalizedDomain: "nika.agency",
        status: "sent",
        fitVerdict: "strong_fit",
        contactEmail: "contact@nika.agency",
      }),
      makeLead({
        id: "lead-skipped",
        companyName: "NetBramha Studios",
        normalizedDomain: "netbramha.com",
        status: "skipped",
        fitScore: null,
        fitVerdict: null,
        contactEmail: "business@netbramha.com",
      }),
      makeLead({
        id: "lead-replied",
        companyName: "Reply Studio",
        normalizedDomain: "replystudio.co",
        status: "replied",
        fitVerdict: "strong_fit",
        contactEmail: "hi@replystudio.co",
      }),
      makeLead({
        id: "lead-converted",
        companyName: "Converted Agency",
        normalizedDomain: "converted.agency",
        status: "converted",
        fitVerdict: "strong_fit",
        contactEmail: "team@converted.agency",
        convertedClientId: "client-1",
      }),
    ];

    renderWorkbench(leads);

    // 默认视图只展示待评估 + 已评估
    expect(screen.getByText("Fresh Studio")).toBeInTheDocument();
    expect(screen.getByText("Pronto Marketing")).toBeInTheDocument();
    expect(screen.queryByText("Nika Agency")).not.toBeInTheDocument();
    expect(screen.queryByText("NetBramha Studios")).not.toBeInTheDocument();
    expect(screen.queryByText("Reply Studio")).not.toBeInTheDocument();
    expect(screen.queryByText("Converted Agency")).not.toBeInTheDocument();

    // 快捷筛选按钮数量均只统计待处理线索，不包含已发送/已跳过/已回复/已转客户
    expect(screen.getByRole("button", { name: "待处理 (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "已有邮箱 (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "高匹配推荐 (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "已隐藏已处理 (4)" })).toBeInTheDocument();

    // 批量评估按钮只统计待处理且未评分的 Fresh Studio，不包含已跳过的 NetBramha Studios
    expect(screen.getByRole("button", { name: /批量 AI 评估待处理 \(1\)/ })).toBeInTheDocument();

    // 点击「已有邮箱 (1)」只显示 Pronto Marketing
    fireEvent.click(screen.getByRole("button", { name: "已有邮箱 (1)" }));
    expect(screen.getByText("Pronto Marketing")).toBeInTheDocument();
    expect(screen.queryByText("Fresh Studio")).not.toBeInTheDocument();
    expect(screen.queryByText("Nika Agency")).not.toBeInTheDocument();

    // 展开已处理记录后可按状态查看历史，再点击隐藏则回到待处理
    fireEvent.click(screen.getByRole("button", { name: "已隐藏已处理 (4)" }));
    expect(screen.getByText("Nika Agency")).toBeInTheDocument();
    expect(screen.getByText("NetBramha Studios")).toBeInTheDocument();
    expect(screen.queryByText("Pronto Marketing")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "已发送 (1)" }));
    expect(screen.getByText("Nika Agency")).toBeInTheDocument();
    expect(screen.queryByText("NetBramha Studios")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "隐藏已处理 (4)" }));
    expect(screen.getByText("Fresh Studio")).toBeInTheDocument();
    expect(screen.getByText("Pronto Marketing")).toBeInTheDocument();
    expect(screen.queryByText("Nika Agency")).not.toBeInTheDocument();
  });

  it("helps find hidden processed leads when searching from the default pending view", () => {
    const leads: OutreachLead[] = [
      makeLead({
        id: "lead-eval",
        companyName: "Pronto Marketing",
        normalizedDomain: "prontomarketing.com",
        status: "evaluated",
      }),
      makeLead({
        id: "lead-sent",
        companyName: "Paper Tiger",
        normalizedDomain: "papertiger.com",
        status: "sent",
      }),
    ];

    renderWorkbench(leads);

    const searchInput = screen.getByPlaceholderText("搜索机构名、域名或邮箱...");
    fireEvent.change(searchInput, { target: { value: "Paper Tiger" } });

    expect(
      screen.getByText(/当前待处理列表中未找到匹配项，但在已隐藏的已处理记录中有 1 条匹配/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看已处理中的匹配项 (1)" }));
    expect(screen.getByText("Paper Tiger")).toBeInTheDocument();
  });

  it("immediately hides a lead from the pending queue after marking it sent and shows batch-complete empty state", async () => {
    const lead = makeLead({
      id: "lead-only",
      companyName: "Pronto Marketing",
      normalizedDomain: "prontomarketing.com",
      status: "evaluated",
      contactEmail: "hello@prontomarketing.com",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          lead: {
            ...lead,
            status: "sent",
            sentAt: "2026-12-09T11:00:00.000Z",
          },
        }),
      }),
    );

    renderWorkbench([lead]);

    expect(screen.getByText("Pronto Marketing")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "标记已发送" }));

    await waitFor(() => {
      expect(screen.queryByText("Pronto Marketing")).not.toBeInTheDocument();
    });

    expect(screen.getByText(/当前批次线索已全部处理完成（已自动隐藏 1 条/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看已处理记录 (1)" })).toBeInTheDocument();
  });
});
