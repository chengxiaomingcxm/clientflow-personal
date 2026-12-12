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

function renderWorkbench(leads: OutreachLead[], profileOverrides: Partial<OutreachProfile> = {}) {
  return render(
    <LocaleProvider initialLocale="zh">
      <OutreachWorkbench
        initialProfile={{ ...BASE_PROFILE, ...profileOverrides }}
        initialLeads={leads}
        initialSentRecords={[]}
        discoveryStatus={{ serper: false, tavily: false, google_places: false }}
        serverAiConfigured={true}
        serverImapConfigured={true}
      />
    </LocaleProvider>,
  );
}

describe("OutreachWorkbench Phase 1 SOP layout & processed lead hiding", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to Today's Queue, hides processed leads, and supports personal-email filtering & Archive tab", () => {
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
        id: "lead-eval-direct",
        companyName: "Pronto Marketing",
        normalizedDomain: "prontomarketing.com",
        status: "evaluated",
        fitVerdict: "strong_fit",
        contactEmail: "sarah@prontomarketing.com",
      }),
      makeLead({
        id: "lead-eval-role",
        companyName: "Generic Inbox Studio",
        normalizedDomain: "genericstudio.io",
        status: "evaluated",
        fitVerdict: "possible_fit",
        fitScore: 70,
        contactEmail: "info@genericstudio.io",
      }),
      makeLead({
        id: "lead-sent",
        companyName: "Nika Agency",
        normalizedDomain: "nika.agency",
        status: "sent",
        sentAt: "2026-12-08T10:00:00.000Z",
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

    // 默认首屏「今日执行 · 待发首封」只展示待处理线索，自动隐藏所有已处理记录
    expect(screen.getAllByText("Pronto Marketing").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Fresh Studio")).toBeInTheDocument();
    expect(screen.getByText("Generic Inbox Studio")).toBeInTheDocument();
    expect(screen.queryByText("Nika Agency")).not.toBeInTheDocument();
    expect(screen.queryByText("NetBramha Studios")).not.toBeInTheDocument();
    expect(screen.queryByText("Reply Studio")).not.toBeInTheDocument();
    expect(screen.queryByText("Converted Agency")).not.toBeInTheDocument();

    // 快捷过滤计数精准隔离，仅个人邮箱只统计 sarah@prontomarketing.com
    expect(screen.getByRole("button", { name: "已有邮箱 (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "仅个人邮箱 (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "高匹配推荐 (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /批量 AI 评估待处理 \(1\)/ })).toBeInTheDocument();

    // 勾选「仅个人邮箱 (1)」后，Generic Inbox Studio 和 Fresh Studio 均被过滤
    fireEvent.click(screen.getByRole("button", { name: "仅个人邮箱 (1)" }));
    expect(screen.getAllByText("Pronto Marketing").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Generic Inbox Studio")).not.toBeInTheDocument();
    expect(screen.queryByText("Fresh Studio")).not.toBeInTheDocument();

    // 切换到「历史与转化 (4)」Tab 可查看已处理记录，并可按子状态筛选
    fireEvent.click(screen.getByRole("button", { name: "历史与转化 (4)" }));
    expect(screen.getByText("Nika Agency")).toBeInTheDocument();
    expect(screen.getByText("NetBramha Studios")).toBeInTheDocument();
    expect(screen.queryByText("Pronto Marketing")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "已发送 (1)" }));
    expect(screen.getByText("Nika Agency")).toBeInTheDocument();
    expect(screen.queryByText("NetBramha Studios")).not.toBeInTheDocument();
  });

  it("supports LinkedIn synergy queue, Triage exports, Acquire directories, and Settings drawer", () => {
    const leads: OutreachLead[] = [
      makeLead({
        id: "lead-auto-eval",
        companyName: "MakeOps Agency",
        normalizedDomain: "makeops.io",
        campaignKey: "docpulse_automation",
        status: "evaluated",
        contactEmail: "founder@makeops.io",
      }),
      makeLead({
        id: "lead-auto-sent",
        companyName: "FlowCraft Labs",
        normalizedDomain: "flowcraft.io",
        campaignKey: "docpulse_automation",
        status: "sent",
        sentAt: "2026-12-08T09:00:00.000Z",
        contactName: "Liam Patel",
        contactEmail: "liam@flowcraft.io",
      }),
      makeLead({
        id: "lead-other-campaign",
        companyName: "Old Design Studio",
        normalizedDomain: "olddesign.co",
        campaignKey: "design_agency",
        status: "evaluated",
      }),
    ];

    renderWorkbench(leads, { activeCampaign: "docpulse_automation" });

    // 默认按当前战役隔离，不混入 design_agency 的旧线索
    expect(screen.getAllByText("MakeOps Agency").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Old Design Studio")).not.toBeInTheDocument();

    // 切到 LinkedIn 协同子队列，右侧直接展示 <280 字符协同附言卡片
    fireEvent.click(screen.getByRole("button", { name: /LinkedIn 协同 \(1\)/ }));
    expect(screen.getAllByText("FlowCraft Labs").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/LinkedIn Day \+1 协同附言/)).toBeInTheDocument();

    // 切到「线索初筛池」展示 Apollo 与 Instantly CSV 导出按钮
    fireEvent.click(screen.getByRole("button", { name: /线索初筛池/ }));
    expect(
      screen.getByRole("button", { name: /导出 Instantly 发信 CSV \(1\)/ }),
    ).toBeInTheDocument();

    // 切到「采集与目录」展示自动化代理商战役专属官方垂直目录
    fireEvent.click(screen.getByRole("button", { name: "采集与目录" }));
    expect(screen.getByText("n8n 官方伙伴目录")).toBeInTheDocument();
    expect(screen.getByText("Make.com 伙伴目录")).toBeInTheDocument();

    // 点击顶栏「设置」打开右侧抽屉，展示开发者画像 / IMAP / AI 选项卡
    fireEvent.click(screen.getByRole("button", { name: "设置" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "开发者画像" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "IMAP 邮箱同步" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI 模型 (BYOK)" })).toBeInTheDocument();
  });

  it("helps find hidden archived leads when searching from Today's Queue", () => {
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
      screen.getByText(/当前待处理列表中未找到匹配项，但在已隐藏的历史记录中有 1 条匹配/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看历史记录中的匹配项 (1)" }));
    expect(screen.getByText("Paper Tiger")).toBeInTheDocument();
  });

  it("immediately hides a lead after marking sent and shows batch-complete empty state", async () => {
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

    expect(screen.getAllByText("Pronto Marketing").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: "标记已发送" }));

    await waitFor(() => {
      expect(screen.queryByText("Pronto Marketing")).not.toBeInTheDocument();
    });

    expect(screen.getByText(/当前批次线索已全部处理完成（已自动隐藏 1 条/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看已处理记录 (1)" })).toBeInTheDocument();
  });
});
