import "server-only";

import { ImapFlow, type FetchMessageObject, type ListResponse } from "imapflow";
import { z } from "zod";

import {
  buildSentRecordFingerprint,
  extractEmailDomain,
  isFreeEmailDomain,
  isSafeImapHost,
  mergeAndSortDuplicateMatches,
  normalizeEmailAddress,
  type DuplicateMatch,
} from "@/lib/outreach/duplicate-guard";
import type { OutreachSentRecordSource } from "@/types/database";

/**
 * Foxmail / 邮箱 IMAP 只读连接客户端（`server-only`）。
 *
 * 严格遵循「只读不改」原则：
 *  - 打开邮箱统一传入 `{ readOnly: true }`（底层使用 IMAP `EXAMINE` 只读命令）；
 *  - 仅拉取 `envelope` 与 `internalDate` 元数据（收件人、主题、发信时间、Message-ID），绝不拉取正文与附件；
 *  - 支持服务端环境变量（`OUTREACH_IMAP_*`）与前端单次请求内存 BYOK 配置。
 */

export type ImapConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  sentMailbox?: string;
};

export const imapByokOverrideSchema = z.object({
  host: z
    .string()
    .trim()
    .min(3)
    .max(253)
    .refine((val) => isSafeImapHost(val), {
      error: "Invalid or non-public IMAP host.",
    }),
  port: z.coerce
    .number()
    .int()
    .refine((val) => val === 993 || val === 143, {
      error: "IMAP port must be 993 or 143.",
    })
    .default(993),
  user: z.string().trim().min(3).max(200),
  pass: z.string().min(1).max(300),
  sentMailbox: z.string().trim().max(200).optional(),
});

export type ImapByokOverride = z.infer<typeof imapByokOverrideSchema>;

export type NewOutreachSentRecordInput = {
  fingerprint: string;
  recipientEmail: string;
  recipientDomain: string;
  subject: string | null;
  sentAt: string;
  source: OutreachSentRecordSource;
  mailbox: string | null;
};

export type ImapSyncResult =
  | {
      ok: true;
      mailbox: string;
      fetchedCount: number;
      records: NewOutreachSentRecordInput[];
    }
  | {
      ok: false;
      code: "not_configured" | "imap_error";
      message: string;
    };

export type ImapSearchResult =
  | {
      ok: true;
      mailbox: string;
      matches: DuplicateMatch[];
      rawRecords: NewOutreachSentRecordInput[];
    }
  | {
      ok: false;
      code: "not_configured" | "imap_error";
      message: string;
    };

const SENT_MAILBOX_CANDIDATE_NAMES = [
  "sent messages",
  "sent",
  "sent items",
  "sent mail",
  "[gmail]/sent mail",
  "已发送",
  "已发送邮件",
  "发件箱",
];

const CONNECT_TIMEOUT_MS = 8_000;
const GREETING_TIMEOUT_MS = 8_000;
const SOCKET_TIMEOUT_MS = 12_000;

export function isServerImapConfigured(): boolean {
  return Boolean(
    process.env.OUTREACH_IMAP_HOST?.trim() &&
    process.env.OUTREACH_IMAP_USER?.trim() &&
    process.env.OUTREACH_IMAP_PASS,
  );
}

export function resolveImapConfig(override?: ImapByokOverride | null): ImapConfig | null {
  if (override) {
    const parsed = imapByokOverrideSchema.safeParse(override);
    if (!parsed.success) {
      return null;
    }
    return {
      host: parsed.data.host.toLowerCase(),
      port: parsed.data.port,
      user: parsed.data.user,
      pass: parsed.data.pass,
      ...(parsed.data.sentMailbox ? { sentMailbox: parsed.data.sentMailbox } : {}),
    };
  }

  const host = process.env.OUTREACH_IMAP_HOST?.trim();
  const user = process.env.OUTREACH_IMAP_USER?.trim();
  const pass = process.env.OUTREACH_IMAP_PASS;
  if (!host || !user || !pass || !isSafeImapHost(host)) {
    return null;
  }

  const parsedPort = Number.parseInt(process.env.OUTREACH_IMAP_PORT ?? "993", 10);
  const port = parsedPort === 143 ? 143 : 993;
  const sentMailbox = process.env.OUTREACH_IMAP_SENT_MAILBOX?.trim() || undefined;

  return { host: host.toLowerCase(), port, user, pass, sentMailbox };
}

function createReadOnlyImapClient(config: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.port === 993,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
}

async function resolveSentMailboxPath(client: ImapFlow, configuredPath?: string): Promise<string> {
  if (configuredPath?.trim()) {
    return configuredPath.trim();
  }

  const mailboxes: ListResponse[] = await client.list();

  // 1. 优先识别带 RFC 6154 `\Sent` 特殊用途标记的文件夹（Gmail / iCloud / QQ / 163 / 企业邮均支持）
  const bySpecialUse = mailboxes.find((box) => box.specialUse === "\\Sent");
  if (bySpecialUse) {
    return bySpecialUse.path;
  }

  // 2. 按常见中英文「已发送」名称精确或后缀匹配
  for (const candidate of SENT_MAILBOX_CANDIDATE_NAMES) {
    const found = mailboxes.find((box) => {
      const p = box.path.toLowerCase();
      const n = box.name.toLowerCase();
      return (
        p === candidate ||
        n === candidate ||
        p.endsWith(`/${candidate}`) ||
        p.endsWith(`.${candidate}`)
      );
    });
    if (found) {
      return found.path;
    }
  }

  return "Sent Messages";
}

function extractRecordsFromMessage(
  msg: FetchMessageObject,
  mailboxPath: string,
): NewOutreachSentRecordInput[] {
  const envelope = msg.envelope;
  if (!envelope) return [];

  const rawDate = envelope.date ?? msg.internalDate;
  const parsedDate = rawDate ? new Date(rawDate) : new Date();
  const sentAt = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();
  const subject = envelope.subject?.trim().slice(0, 300) || null;
  const messageId = envelope.messageId?.trim() || null;

  const addressList = [...(envelope.to ?? []), ...(envelope.cc ?? [])];
  const seenEmails = new Set<string>();
  const records: NewOutreachSentRecordInput[] = [];

  for (const addr of addressList) {
    const email = normalizeEmailAddress(addr.address);
    const domain = extractEmailDomain(email);
    if (!email || !domain) continue;
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);

    records.push({
      fingerprint: buildSentRecordFingerprint({
        source: "imap_sent",
        messageId,
        recipientEmail: email,
        sentAtIso: sentAt,
        subject,
      }),
      recipientEmail: email,
      recipientDomain: domain,
      subject,
      sentAt,
      source: "imap_sent",
      mailbox: mailboxPath,
    });
  }

  return records;
}

function formatImapErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message || "IMAP connection failed.";
    if (/auth|login|password|credentials|NO\s/i.test(msg)) {
      return "IMAP authentication failed. Please verify your email address and IMAP app password / auth code.";
    }
    if (/timeout|timed out|ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
      return `Could not reach IMAP server (${msg}). Check host/port or network connectivity.`;
    }
    return `IMAP error: ${msg}`;
  }
  return "Unknown IMAP error while reading Sent mailbox.";
}

/**
 * 以严格只读模式（`EXAMINE`）同步最近指定天数内的「已发送」邮件元数据（不拉取邮件正文）。
 */
export async function syncImapSentRecords(
  config: ImapConfig,
  {
    daysBack = 180,
    maxMessages = 500,
  }: {
    daysBack?: number;
    maxMessages?: number;
  } = {},
): Promise<ImapSyncResult> {
  const client = createReadOnlyImapClient(config);

  try {
    await client.connect();
    const sentPath = await resolveSentMailboxPath(client, config.sentMailbox);
    const lock = await client.getMailboxLock(sentPath, { readOnly: true });

    try {
      const safeDays = Math.min(730, Math.max(1, daysBack));
      const safeMax = Math.min(1000, Math.max(10, maxMessages));
      const sinceDate = new Date(Date.now() - safeDays * 86_400_000);

      const searchResult = await client.search({ since: sinceDate }, { uid: true });
      const uids = Array.isArray(searchResult) ? searchResult : [];
      if (uids.length === 0) {
        return { ok: true, mailbox: sentPath, fetchedCount: 0, records: [] };
      }

      const targetUids = uids.slice(-safeMax);
      const recordsByFingerprint = new Map<string, NewOutreachSentRecordInput>();
      let fetchedCount = 0;

      for await (const msg of client.fetch(
        targetUids,
        { uid: true, envelope: true, internalDate: true },
        { uid: true },
      )) {
        fetchedCount += 1;
        for (const rec of extractRecordsFromMessage(msg, sentPath)) {
          recordsByFingerprint.set(rec.fingerprint, rec);
        }
      }

      return {
        ok: true,
        mailbox: sentPath,
        fetchedCount,
        records: Array.from(recordsByFingerprint.values()),
      };
    } finally {
      lock.release();
    }
  } catch (error) {
    return {
      ok: false,
      code: "imap_error",
      message: formatImapErrorMessage(error),
    };
  } finally {
    try {
      if (!client.closedByClient && client.usable) {
        await client.logout();
      } else {
        client.close();
      }
    } catch {
      client.close();
    }
  }
}

/**
 * 实时在邮箱 `Sent` 文件夹中以只读模式搜索是否存在发给目标邮箱或公司主域名的历史邮件。
 */
export async function searchImapSentDuplicates(
  config: ImapConfig,
  {
    recipientEmail,
    companyDomain,
  }: {
    recipientEmail?: string | null;
    companyDomain?: string | null;
  },
): Promise<ImapSearchResult> {
  const targetEmail = normalizeEmailAddress(recipientEmail);
  const cleanDomain = (companyDomain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  const safeDomain = cleanDomain && !isFreeEmailDomain(cleanDomain) ? cleanDomain : "";

  if (!targetEmail && !safeDomain) {
    return { ok: true, mailbox: config.sentMailbox ?? "Sent", matches: [], rawRecords: [] };
  }

  const client = createReadOnlyImapClient(config);

  try {
    await client.connect();
    const sentPath = await resolveSentMailboxPath(client, config.sentMailbox);
    const lock = await client.getMailboxLock(sentPath, { readOnly: true });

    try {
      const uidSet = new Set<number>();

      if (targetEmail) {
        const res = await client.search({ to: targetEmail }, { uid: true });
        if (Array.isArray(res)) {
          for (const uid of res.slice(-10)) uidSet.add(uid);
        }
      }

      if (safeDomain) {
        const res = await client.search({ to: safeDomain }, { uid: true });
        if (Array.isArray(res)) {
          for (const uid of res.slice(-10)) uidSet.add(uid);
        }
      }

      if (uidSet.size === 0) {
        return { ok: true, mailbox: sentPath, matches: [], rawRecords: [] };
      }

      const targetUids = Array.from(uidSet)
        .sort((a, b) => a - b)
        .slice(-15);

      const rawRecordsByFingerprint = new Map<string, NewOutreachSentRecordInput>();
      const hits: DuplicateMatch[] = [];

      for await (const msg of client.fetch(
        targetUids,
        { uid: true, envelope: true, internalDate: true },
        { uid: true },
      )) {
        for (const rec of extractRecordsFromMessage(msg, sentPath)) {
          rawRecordsByFingerprint.set(rec.fingerprint, rec);

          if (targetEmail && rec.recipientEmail === targetEmail) {
            hits.push({
              id: rec.fingerprint,
              matchType: "exact_email",
              source: "imap_live",
              recipientEmail: rec.recipientEmail,
              recipientDomain: rec.recipientDomain,
              subject: rec.subject,
              sentAt: rec.sentAt,
              mailbox: sentPath,
            });
          } else if (
            safeDomain &&
            rec.recipientDomain === safeDomain &&
            !isFreeEmailDomain(rec.recipientDomain)
          ) {
            hits.push({
              id: rec.fingerprint,
              matchType: "same_domain",
              source: "imap_live",
              recipientEmail: rec.recipientEmail,
              recipientDomain: rec.recipientDomain,
              subject: rec.subject,
              sentAt: rec.sentAt,
              mailbox: sentPath,
            });
          }
        }
      }

      return {
        ok: true,
        mailbox: sentPath,
        matches: mergeAndSortDuplicateMatches(hits),
        rawRecords: Array.from(rawRecordsByFingerprint.values()),
      };
    } finally {
      lock.release();
    }
  } catch (error) {
    return {
      ok: false,
      code: "imap_error",
      message: formatImapErrorMessage(error),
    };
  } finally {
    try {
      if (!client.closedByClient && client.usable) {
        await client.logout();
      } else {
        client.close();
      }
    } catch {
      client.close();
    }
  }
}

export type InboxSignalSummary = {
  repliedEmails: string[];
  repliedDomains: string[];
  bouncedEmails: string[];
  bouncedSubjects: string[];
  scannedCount: number;
};

export type ImapInboxSyncResult =
  | {
      ok: true;
      mailbox: string;
      signals: InboxSignalSummary;
    }
  | {
      ok: false;
      code: "imap_error";
      message: string;
    };

const BOUNCE_SENDER_PATTERN =
  /(mailer-daemon|postmaster|mail-delivery|bounce|daemon|autoreply|no-reply@.*(mail|mx|smtp))/i;
const BOUNCE_SUBJECT_PATTERN =
  /(undelivered|undeliverable|delivery status notification|returned mail|failure notice|mail delivery failed|delivery failure|rejected|退信|系统退信|无法送达)/i;
const AUTO_REPLY_SUBJECT_PATTERN =
  /(out of office|automatic reply|auto-reply|自动回复|vacation reply|away from office)/i;
const EMAIL_IN_TEXT_PATTERN = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

/**
 * 纯函数：根据收件箱邮件的发件人与主题，判断是退信（bounce）还是真人回复（reply）。
 */
export function classifyInboxEnvelope({
  fromEmail,
  subject,
  selfEmail,
}: {
  fromEmail: string;
  subject: string;
  selfEmail?: string | null;
}):
  | { kind: "bounce"; extractedEmails: string[]; subject: string }
  | { kind: "reply"; senderEmail: string; senderDomain: string }
  | { kind: "ignore" } {
  const cleanFrom = normalizeEmailAddress(fromEmail);
  const cleanSelf = normalizeEmailAddress(selfEmail);
  const cleanSubject = subject.trim();

  if (!cleanFrom || (cleanSelf && cleanFrom === cleanSelf)) {
    return { kind: "ignore" };
  }

  if (BOUNCE_SENDER_PATTERN.test(cleanFrom) || BOUNCE_SUBJECT_PATTERN.test(cleanSubject)) {
    const matches = cleanSubject.match(EMAIL_IN_TEXT_PATTERN) ?? [];
    const extractedEmails = Array.from(
      new Set(
        matches
          .map((m) => normalizeEmailAddress(m))
          .filter((e) => e && e !== cleanSelf && e !== cleanFrom),
      ),
    );
    return { kind: "bounce", extractedEmails, subject: cleanSubject };
  }

  if (AUTO_REPLY_SUBJECT_PATTERN.test(cleanSubject)) {
    return { kind: "ignore" };
  }

  const domain = extractEmailDomain(cleanFrom);
  if (!domain) {
    return { kind: "ignore" };
  }

  return { kind: "reply", senderEmail: cleanFrom, senderDomain: domain };
}

/**
 * 以严格只读模式（`EXAMINE`）扫描 `INBOX` 最近邮件的元数据（不拉取正文），
 * 识别客户真人回复（Reply）与系统退信（Bounce）。
 */
export async function syncImapInboxSignals(
  config: ImapConfig,
  {
    daysBack = 30,
    maxMessages = 200,
  }: {
    daysBack?: number;
    maxMessages?: number;
  } = {},
): Promise<ImapInboxSyncResult> {
  const client = createReadOnlyImapClient(config);

  try {
    await client.connect();
    const inboxPath = "INBOX";
    const lock = await client.getMailboxLock(inboxPath, { readOnly: true });

    try {
      const safeDays = Math.min(180, Math.max(1, daysBack));
      const safeMax = Math.min(400, Math.max(20, maxMessages));
      const sinceDate = new Date(Date.now() - safeDays * 86_400_000);

      const searchResult = await client.search({ since: sinceDate }, { uid: true });
      const uids = Array.isArray(searchResult) ? searchResult : [];

      const repliedEmails = new Set<string>();
      const repliedDomains = new Set<string>();
      const bouncedEmails = new Set<string>();
      const bouncedSubjects: string[] = [];
      let scannedCount = 0;

      if (uids.length > 0) {
        const targetUids = uids.slice(-safeMax);
        for await (const msg of client.fetch(
          targetUids,
          { uid: true, envelope: true, internalDate: true },
          { uid: true },
        )) {
          scannedCount += 1;
          const envelope = msg.envelope;
          if (!envelope) continue;

          const fromAddr = envelope.from?.[0]?.address ?? "";
          const subject = envelope.subject ?? "";
          const classification = classifyInboxEnvelope({
            fromEmail: fromAddr,
            subject,
            selfEmail: config.user,
          });

          if (classification.kind === "bounce") {
            for (const em of classification.extractedEmails) {
              bouncedEmails.add(em);
            }
            if (classification.subject) {
              bouncedSubjects.push(classification.subject.toLowerCase());
            }
          } else if (classification.kind === "reply") {
            repliedEmails.add(classification.senderEmail);
            if (!isFreeEmailDomain(classification.senderDomain)) {
              repliedDomains.add(classification.senderDomain);
            }
          }
        }
      }

      return {
        ok: true,
        mailbox: inboxPath,
        signals: {
          repliedEmails: Array.from(repliedEmails),
          repliedDomains: Array.from(repliedDomains),
          bouncedEmails: Array.from(bouncedEmails),
          bouncedSubjects: bouncedSubjects.slice(0, 100),
          scannedCount,
        },
      };
    } finally {
      lock.release();
    }
  } catch (error) {
    return {
      ok: false,
      code: "imap_error",
      message: formatImapErrorMessage(error),
    };
  } finally {
    try {
      if (!client.closedByClient && client.usable) {
        await client.logout();
      } else {
        client.close();
      }
    } catch {
      client.close();
    }
  }
}
