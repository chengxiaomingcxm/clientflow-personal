import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AuthNotice } from "@/components/auth/auth-notice";
import { OutreachWorkbench } from "@/components/outreach/outreach-workbench";
import { isAiProviderConfigured } from "@/lib/ai/config";
import { buildLoginPath } from "@/lib/auth/redirect";
import { getCurrentUser } from "@/lib/auth/user";
import { getServerLocale } from "@/lib/i18n/server";
import { getDiscoveryProviderStatus } from "@/lib/outreach/discovery";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { isServerImapConfigured } from "@/lib/outreach/imap";
import {
  getOutreachProfile,
  listOutreachLeads,
  listOutreachSentRecords,
} from "@/lib/outreach/queries";

export async function generateMetadata(): Promise<Metadata> {
  if (!isOutreachEnabledServer()) {
    return { title: "Not found | ClientFlow" };
  }
  const { locale } = await getServerLocale();
  return {
    title:
      locale === "zh" ? "外联拓客与 Foxmail 工作台 | ClientFlow" : "Lead Outreach | ClientFlow",
  };
}

/**
 * 个人正式版专属「外联拓客与 Foxmail 工作台」。
 * 未开启 `ENABLE_OUTREACH=true` 与 `NEXT_PUBLIC_ENABLE_OUTREACH=true` 时直接 `notFound()`。
 */
export default async function OutreachPage() {
  if (!isOutreachEnabledServer()) {
    notFound();
  }

  const [current, { locale }] = await Promise.all([getCurrentUser(), getServerLocale()]);

  if (current.status !== "authenticated") {
    redirect(buildLoginPath("/outreach"));
  }

  const [profile, leadsResult, sentRecordsResult] = await Promise.all([
    getOutreachProfile(current.user.id),
    listOutreachLeads(current.user.id),
    listOutreachSentRecords(current.user.id, 1000),
  ]);

  if (!leadsResult.ok) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-semibold tracking-tight">
          {locale === "zh" ? "外联拓客工作台" : "Lead Outreach"}
        </h1>
        <AuthNotice
          title={locale === "zh" ? "外联数据表尚未就绪" : "Outreach tables unavailable"}
          message={leadsResult.message}
          variant="destructive"
        />
      </div>
    );
  }

  return (
    <OutreachWorkbench
      initialProfile={profile}
      initialLeads={leadsResult.leads}
      initialSentRecords={sentRecordsResult.ok ? sentRecordsResult.records : []}
      discoveryStatus={getDiscoveryProviderStatus()}
      serverAiConfigured={isAiProviderConfigured()}
      serverImapConfigured={isServerImapConfigured()}
    />
  );
}
