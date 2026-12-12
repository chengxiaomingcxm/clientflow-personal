"use client";

import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Globe,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OutreachCampaignConfig } from "@/lib/outreach/campaigns";
import type { DiscoveryProvider, DiscoveryProviderStatus } from "@/lib/outreach/discovery";

export type AcquisitionSubTab = "directories" | "import" | "discover";

export function OutreachAcquirePanel({
  isZh,
  activeCampaignConfig,
  discoveryStatus,
  provider,
  discoveryQuery,
  discoveryLocation,
  discoveryLimit,
  discoveryApiKey,
  isDiscovering,
  onProviderChange,
  onDiscoveryQueryChange,
  onDiscoveryLocationChange,
  onDiscoveryLimitChange,
  onDiscoveryApiKeyChange,
  onDiscoverSubmit,
  bulkUrlsText,
  csvText,
  isImporting,
  onBulkUrlsTextChange,
  onCsvTextChange,
  onCsvFileChange,
  onSubmitImport,
  bookmarkletCode,
  setBookmarkletLinkNode,
}: {
  isZh: boolean;
  activeCampaignConfig: OutreachCampaignConfig;
  discoveryStatus: DiscoveryProviderStatus;
  provider: DiscoveryProvider;
  discoveryQuery: string;
  discoveryLocation: string;
  discoveryLimit: number;
  discoveryApiKey: string;
  isDiscovering: boolean;
  onProviderChange: (provider: DiscoveryProvider) => void;
  onDiscoveryQueryChange: (query: string) => void;
  onDiscoveryLocationChange: (loc: string) => void;
  onDiscoveryLimitChange: (limit: number) => void;
  onDiscoveryApiKeyChange: (key: string) => void;
  onDiscoverSubmit: (e: React.FormEvent) => Promise<void>;
  bulkUrlsText: string;
  csvText: string;
  isImporting: boolean;
  onBulkUrlsTextChange: (text: string) => void;
  onCsvTextChange: (text: string) => void;
  onCsvFileChange: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onSubmitImport: (payload: {
    mode: "urls" | "csv" | "bookmarklet";
    text?: string;
    csv?: string;
    encoded?: string;
  }) => Promise<boolean>;
  bookmarkletCode: string;
  setBookmarkletLinkNode: (node: HTMLAnchorElement | null) => void;
}) {
  const [subTab, setSubTab] = useState<AcquisitionSubTab>("directories");
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false);
  const [manualEncodedBatch, setManualEncodedBatch] = useState("");

  const isHiringSignalQuery = /site:linkedin\.com\/jobs/i.test(discoveryQuery);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>
              <h2>
                {isZh
                  ? `采集与导入线索 · ${activeCampaignConfig.shortLabelZh}`
                  : `Acquire Leads · ${activeCampaignConfig.shortLabelEn}`}
              </h2>
            </CardTitle>
            <CardDescription>
              {isZh
                ? "新入库线索将自动归属当前战役、按域名去重，并自动过滤 Foxmail 已发送过的机构。"
                : "Imported leads automatically attach to the active campaign, dedupe by domain, and skip previously emailed domains."}
            </CardDescription>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={subTab === "directories" ? "default" : "outline"}
              onClick={() => setSubTab("directories")}
              className="gap-1.5"
            >
              <Bookmark className="size-3.5" aria-hidden="true" />
              {isZh ? "垂直目录 + 通用书签" : "Directories & Bookmarklet"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={subTab === "import" ? "default" : "outline"}
              onClick={() => setSubTab("import")}
              className="gap-1.5"
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              {isZh ? "Apollo CSV / 批量网址" : "Apollo CSV / Bulk URLs"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={subTab === "discover" ? "default" : "outline"}
              onClick={() => setSubTab("discover")}
              className="gap-1.5"
            >
              <Globe className="size-3.5" aria-hidden="true" />
              {isZh ? "API 自动发现" : "API Discovery"}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {subTab === "directories" ? (
          <div className="space-y-5">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                {isZh
                  ? `当前战役推荐官方目录（打开筛选后，点击书签栏「采集本页机构到 ClientFlow」即可整页提取官网外链）：`
                  : `Recommended official directories for this campaign (open, filter, then click the bookmarklet to capture agency links):`}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {activeCampaignConfig.directorySources.map((dir) => (
                  <a
                    key={dir.url}
                    href={dir.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex flex-col justify-between rounded-lg border bg-card p-3 transition-colors hover:border-primary/50 hover:bg-muted/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium group-hover:text-primary">
                        {dir.name}
                      </span>
                      <ExternalLink
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {isZh ? dir.tipZh : dir.tipEn}
                    </p>
                  </a>
                ))}
              </div>
            </div>

            <div className="rounded-lg border bg-muted/20 p-4 text-sm">
              <p className="font-medium">
                {isZh
                  ? "多目录通用一键采集书签（支持 Clutch / Make / n8n / Zapier / Xero / QuickBooks / WCAworld / 任意官网）："
                  : "Universal Directory Bookmarklet (Clutch / Make / n8n / Zapier / Xero / QuickBooks / WCAworld / any site):"}
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                <li>
                  {isZh
                    ? "把下方蓝色按钮拖到浏览器「书签栏」（之前拖过旧版书签建议删旧换新，以支持 Make/Xero/WCAworld 等多目录）。"
                    : "Drag the button below to your bookmarks bar (replace older Clutch-only bookmarklets to unlock all directories)."}
                </li>
                <li>
                  {isZh
                    ? "点击上方任意官方目录，按国家/人数筛出目标机构后，关闭页面自动翻译以保留英文原名。"
                    : "Open any directory above, filter by region/size, and keep original English names."}
                </li>
                <li>
                  {isZh
                    ? "点击书签：自动跳过目录自身和社媒链接，提取整页最多 60 家企业官网跳转回本页确认入库。"
                    : "Click the bookmark: extracts up to 60 external company sites and brings them back here to import."}
                </li>
              </ol>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <a
                  ref={setBookmarkletLinkNode}
                  href="#bookmarklet"
                  onClick={(e) => e.preventDefault()}
                  className="inline-flex cursor-grab items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-xs"
                >
                  <Bookmark className="size-4" aria-hidden="true" />
                  {isZh ? "采集本页机构到 ClientFlow" : "Capture Agencies to ClientFlow"}
                </a>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(bookmarkletCode);
                      setBookmarkletCopied(true);
                      setTimeout(() => setBookmarkletCopied(false), 1800);
                    }
                  }}
                  className="gap-1.5"
                >
                  {bookmarkletCopied ? (
                    <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {isZh ? "复制书签脚本代码" : "Copy bookmarklet code"}
                </Button>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <Label htmlFor="manual-bookmarklet-batch" className="text-xs text-muted-foreground">
                {isZh
                  ? "若浏览器拦截了书签弹窗，可直接把书签复制到剪贴板的编码粘贴到这里导入："
                  : "Popup blocked? Paste the encoded bookmarklet payload here:"}
              </Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="manual-bookmarklet-batch"
                  value={manualEncodedBatch}
                  onChange={(e) => setManualEncodedBatch(e.target.value)}
                  placeholder={isZh ? "粘贴书签采集编码..." : "Paste encoded batch string..."}
                  className="flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isImporting || !manualEncodedBatch.trim()}
                  onClick={() => {
                    void onSubmitImport({
                      mode: "bookmarklet",
                      encoded: manualEncodedBatch.trim(),
                    }).then((ok) => {
                      if (ok) setManualEncodedBatch("");
                    });
                  }}
                >
                  {isZh ? "解析编码入库" : "Import batch"}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {subTab === "import" ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="csv-import">
                  {isZh
                    ? "Apollo / Hunter CSV 导入（自动识别姓名与已验证邮箱）"
                    : "Apollo / Hunter CSV import"}
                </Label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void onCsvFileChange(e)}
                  className="text-xs text-muted-foreground file:mr-2 file:rounded file:border file:bg-muted file:px-2 file:py-1 file:text-xs"
                />
              </div>
              <Textarea
                id="csv-import"
                rows={6}
                placeholder={
                  "Company,Website,First Name,Email,Location,# Employees\nStudio Beta,https://studiobeta.com,Alex,alex@studiobeta.com,Berlin,12"
                }
                value={csvText}
                onChange={(e) => onCsvTextChange(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                {isZh
                  ? "导入后系统会自动区分「个人邮箱（绿色优先）」与「通用邮箱 info@/hello@（橙色提醒）」，不会一刀切删除小微工作室直邮。"
                  : "Imported emails are automatically tagged as Personal (preferred) vs Generic role (info@/hello@) without blindly discarding boutique studio contacts."}
              </p>
              <Button
                type="button"
                disabled={isImporting || !csvText.trim()}
                onClick={() => {
                  void onSubmitImport({ mode: "csv", csv: csvText }).then((ok) => {
                    if (ok) onCsvTextChange("");
                  });
                }}
              >
                {isZh ? "导入 CSV 线索" : "Import CSV"}
              </Button>
            </div>

            <div className="space-y-3">
              <Label htmlFor="bulk-urls">
                {isZh
                  ? "批量粘贴机构网址（每行一个 URL，或「机构名 | URL | 邮箱」）"
                  : "Paste company URLs (one per line, or 'Name | URL | Email')"}
              </Label>
              <Textarea
                id="bulk-urls"
                rows={6}
                placeholder={
                  "https://studio-alpha.co.uk\nNorth Automation | https://northauto.io | alex@northauto.io"
                }
                value={bulkUrlsText}
                onChange={(e) => onBulkUrlsTextChange(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={isImporting || !bulkUrlsText.trim()}
                onClick={() => {
                  void onSubmitImport({ mode: "urls", text: bulkUrlsText }).then((ok) => {
                    if (ok) onBulkUrlsTextChange("");
                  });
                }}
              >
                {isZh ? "解析并批量入库" : "Import URLs"}
              </Button>
            </div>
          </div>
        ) : null}

        {subTab === "discover" ? (
          <form onSubmit={(e) => void onDiscoverSubmit(e)} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {activeCampaignConfig.discoveryPresets.map((preset) => (
                <Button
                  key={preset.query}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onDiscoveryQueryChange(preset.query)}
                >
                  {isZh ? preset.labelZh : preset.labelEn}
                </Button>
              ))}
            </div>

            {isHiringSignalQuery ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <span>
                  {isZh
                    ? "提示：`site:linkedin.com/jobs` 返回的是 LinkedIn 职位链接而非企业独立官网，直接跑可能会被域名过滤拦截。建议优先使用其他业务词或前往「垂直目录 + 通用书签」精准采集官网。"
                    : "Note: `site:linkedin.com/jobs` returns LinkedIn job URLs instead of standalone company domains, so most results will be filtered out. Prefer non-site queries or the Vertical Directories tab."}
                </span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="disc-provider">{isZh ? "发现引擎" : "Provider"}</Label>
                <select
                  id="disc-provider"
                  value={provider}
                  onChange={(e) => onProviderChange(e.target.value as DiscoveryProvider)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                >
                  <option value="serper">
                    Serper (Google){discoveryStatus.serper ? " ✓" : ""}
                  </option>
                  <option value="tavily">Tavily{discoveryStatus.tavily ? " ✓" : ""}</option>
                  <option value="google_places">
                    Google Places{discoveryStatus.google_places ? " ✓" : ""}
                  </option>
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="disc-query">{isZh ? "搜索关键词" : "Search query"}</Label>
                <Input
                  id="disc-query"
                  required
                  value={discoveryQuery}
                  onChange={(e) => onDiscoveryQueryChange(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="disc-location">{isZh ? "目标城市 / 地区" : "Location"}</Label>
                <Input
                  id="disc-location"
                  placeholder="London / New York"
                  value={discoveryLocation}
                  onChange={(e) => onDiscoveryLocationChange(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="disc-limit">{isZh ? "单次拉取上限" : "Max results"}</Label>
                <Input
                  id="disc-limit"
                  type="number"
                  min={5}
                  max={30}
                  value={discoveryLimit}
                  onChange={(e) => onDiscoveryLimitChange(Number(e.target.value) || 15)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="disc-key">
                  {discoveryStatus[provider]
                    ? isZh
                      ? "临时 API Key（服务端已配置，留空即可）"
                      : "API Key override (server key configured)"
                    : isZh
                      ? "API Key（暂未配置服务端环境变量，可在此临时粘贴）"
                      : "API Key (leave empty if configured in Vercel env)"}
                </Label>
                <Input
                  id="disc-key"
                  type="password"
                  autoComplete="off"
                  placeholder={
                    discoveryStatus[provider] ? "••••••••" : "Paste Serper / Tavily / Places key..."
                  }
                  value={discoveryApiKey}
                  onChange={(e) => onDiscoveryApiKeyChange(e.target.value)}
                />
              </div>
            </div>

            <Button type="submit" disabled={isDiscovering}>
              {isDiscovering
                ? isZh
                  ? "正在发现机构…"
                  : "Discovering…"
                : isZh
                  ? "自动发现并去重入库"
                  : "Discover & Import Leads"}
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
