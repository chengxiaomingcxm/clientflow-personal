import { describe, expect, it } from "vitest";

import {
  buildSentRecordFingerprint,
  extractEmailDomain,
  findLocalSentRecordMatches,
  isFreeEmailDomain,
  isSafeImapHost,
  mergeAndSortDuplicateMatches,
  normalizeEmailAddress,
  resolveCheckableCompanyDomain,
  type DuplicateMatch,
  type OutreachSentRecord,
} from "@/lib/outreach/duplicate-guard";

describe("outreach duplicate guard utilities", () => {
  it("normalizes email addresses, extracts domains, and protects free email providers", () => {
    expect(normalizeEmailAddress("  Founder <Hello@WWW.Studio-A.com> ")).toBe(
      "hello@www.studio-a.com",
    );
    expect(extractEmailDomain("Hello@www.Studio-A.com")).toBe("studio-a.com");

    expect(isFreeEmailDomain("gmail.com")).toBe(true);
    expect(isFreeEmailDomain("qq.com")).toBe(true);
    expect(isFreeEmailDomain("163.com")).toBe(true);
    expect(isFreeEmailDomain("studio-a.com")).toBe(false);

    // 公共免费邮箱不能当作「同公司域名」去重，避免误拦不同个人开发者/客户
    expect(resolveCheckableCompanyDomain("alice@gmail.com", null)).toBe("");
    expect(resolveCheckableCompanyDomain("alice@gmail.com", "gmail.com")).toBe("");
    // 若线索有公司主域名即使收件人用了 gmail，也依然能检查该公司主域名
    expect(resolveCheckableCompanyDomain("alice@gmail.com", "www.studio-a.com")).toBe(
      "studio-a.com",
    );
  });

  it("detects exact email and same company domain matches without colliding across free emails", () => {
    const records: OutreachSentRecord[] = [
      {
        id: "rec-1",
        fingerprint: "imap:msg-1:hello@studio-a.com",
        recipientEmail: "hello@studio-a.com",
        recipientDomain: "studio-a.com",
        subject: "Intro pitch",
        sentAt: "2026-12-08T10:00:00.000Z",
        source: "imap_sent",
        mailbox: "Sent",
      },
      {
        id: "rec-2",
        fingerprint: "imap:msg-2:alice@gmail.com",
        recipientEmail: "alice@gmail.com",
        recipientDomain: "gmail.com",
        subject: "Gmail intro",
        sentAt: "2026-12-09T02:00:00.000Z",
        source: "imap_sent",
        mailbox: "Sent",
      },
    ];

    // 1. 完全相同邮箱命中
    const exact = findLocalSentRecordMatches(records, {
      recipientEmail: "HELLO@studio-a.com",
      normalizedDomain: "studio-a.com",
    });
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({
      matchType: "exact_email",
      source: "imap_synced",
      recipientEmail: "hello@studio-a.com",
    });

    // 2. 同公司主域名下另一联系人邮箱触发 same_domain 预警
    const sameDomain = findLocalSentRecordMatches(records, {
      recipientEmail: "founder@studio-a.com",
      normalizedDomain: "studio-a.com",
    });
    expect(sameDomain).toHaveLength(1);
    expect(sameDomain[0]).toMatchObject({
      matchType: "same_domain",
      recipientDomain: "studio-a.com",
    });

    // 3. 给 alice@gmail.com 发过，不得误拦 bob@gmail.com
    const bobGmail = findLocalSentRecordMatches(records, {
      recipientEmail: "bob@gmail.com",
      normalizedDomain: "other-agency.com",
    });
    expect(bobGmail).toHaveLength(0);
  });

  it("generates deterministic fingerprints and sorts exact matches before domain matches descending by time", () => {
    const fp1 = buildSentRecordFingerprint({
      source: "imap_sent",
      messageId: "<abc-123@mail.qq.com>",
      recipientEmail: "Hello@Agency.com",
      sentAtIso: "2026-12-09T05:00:00.000Z",
      subject: "Subject",
    });
    const fp2 = buildSentRecordFingerprint({
      source: "imap_sent",
      messageId: "<abc-123@mail.qq.com>",
      recipientEmail: "hello@agency.com",
      sentAtIso: "2026-12-09T05:00:00.000Z",
      subject: "Subject",
    });
    expect(fp1).toBe(fp2);
    expect(fp1.length).toBeLessThanOrEqual(200);

    const mixed: DuplicateMatch[] = [
      {
        id: "1",
        matchType: "same_domain",
        source: "imap_synced",
        recipientEmail: "team@agency.com",
        recipientDomain: "agency.com",
        subject: "Domain hit newer",
        sentAt: "2026-12-09T05:00:00.000Z",
      },
      {
        id: "2",
        matchType: "exact_email",
        source: "crm_lead",
        recipientEmail: "founder@agency.com",
        recipientDomain: "agency.com",
        subject: "Exact older",
        sentAt: "2026-12-07T05:00:00.000Z",
      },
      {
        id: "3",
        matchType: "exact_email",
        source: "imap_live",
        recipientEmail: "founder@agency.com",
        recipientDomain: "agency.com",
        subject: "Exact newer",
        sentAt: "2026-12-08T05:00:00.000Z",
      },
    ];

    const sorted = mergeAndSortDuplicateMatches(mixed);
    expect(sorted.map((m) => m.id)).toEqual(["3", "2", "1"]);
  });

  it("blocks localhost, private IPv4, link-local metadata, and IPv6 literals on IMAP host validation", () => {
    expect(isSafeImapHost("127.0.0.1")).toBe(false);
    expect(isSafeImapHost("10.0.0.1")).toBe(false);
    expect(isSafeImapHost("172.16.0.1")).toBe(false);
    expect(isSafeImapHost("192.168.1.10")).toBe(false);
    expect(isSafeImapHost("169.254.169.254")).toBe(false);
    expect(isSafeImapHost("localhost")).toBe(false);
    expect(isSafeImapHost("::1")).toBe(false);
    expect(isSafeImapHost("imap.internal")).toBe(false);

    expect(isSafeImapHost("imap.qq.com")).toBe(true);
    expect(isSafeImapHost("imap.exmail.qq.com")).toBe(true);
    expect(isSafeImapHost("imap.gmail.com")).toBe(true);
  });
});
