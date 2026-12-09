/**
 * Foxmail / Windows 默认桌面邮件客户端 `mailto:` 链接构造器。
 *
 * 注意事项：
 *  - Windows 桌面客户端（含 Foxmail）在部分版本中对超长 `mailto:` URI（通常 ~2000 字符）会截断正文。
 *  - 因此当组装后的 `mailto:` 超过安全阈值时，返回 `exceedsMailtoLimit: true` 并裁剪 `mailto:` 内正文，
 *    前端同时将完整正文自动写入剪贴板并提示用户直接 Ctrl+V 粘贴兜底。
 */

export const SAFE_MAILTO_URL_LIMIT = 1800;

export type FoxmailMailtoResult = {
  href: string;
  exceedsMailtoLimit: boolean;
  sanitizedAmpersand: boolean;
  fullBodyForClipboard: string;
  fullTextForClipboard: string;
};

/**
 * Windows 版 Foxmail 7.2 在解析 `mailto:` 时会先解码 `%26` 再按 `&` 切分查询参数，
 * 导致正文或主题中只要出现 `&` 其后内容就会被直接丢弃；因此入参前需替换 `&` 以防截断。
 */
export function sanitizeForFoxmailMailto(value: string): string {
  return value.replace(/[ \t]*&[ \t]*/g, " and ").replace(/^ and /gm, "and ");
}

function encodeMailtoParam(value: string): string {
  const crlfNormalized = sanitizeForFoxmailMailto(value).replace(/\r?\n/g, "\r\n");
  return encodeURIComponent(crlfNormalized);
}

export function buildFoxmailMailto({
  to,
  subject,
  body,
  omitBody = false,
}: {
  to?: string | null;
  subject?: string | null;
  body?: string | null;
  omitBody?: boolean;
}): FoxmailMailtoResult {
  const recipient = (to ?? "").trim();
  const cleanSubject = (subject ?? "").trim();
  const cleanBody = (body ?? "").trim();
  const mailtoBody = omitBody ? "" : cleanBody;
  const sanitizedAmpersand = cleanSubject.includes("&") || (!omitBody && cleanBody.includes("&"));

  const fullHref = buildRawHref(recipient, cleanSubject, mailtoBody);
  const fullTextForClipboard = [
    recipient ? `To: ${recipient}` : null,
    cleanSubject ? `Subject: ${cleanSubject}` : null,
    "",
    cleanBody,
  ]
    .filter((line) => line !== null)
    .join("\n");

  if (fullHref.length <= SAFE_MAILTO_URL_LIMIT) {
    return {
      href: fullHref,
      exceedsMailtoLimit: false,
      sanitizedAmpersand,
      fullBodyForClipboard: cleanBody,
      fullTextForClipboard,
    };
  }

  // 超长时截断邮件正文并附加剪贴板提醒，确保 Foxmail 仍能正常唤起且不丢内容
  const noticeSuffix = "\n\n[Full email copied to clipboard — press Ctrl+V if truncated]";
  let truncatedBody = cleanBody;
  while (truncatedBody.length > 80) {
    truncatedBody = truncatedBody.slice(0, Math.floor(truncatedBody.length * 0.75));
    const candidate = buildRawHref(
      recipient,
      cleanSubject,
      `${truncatedBody.trim()}${noticeSuffix}`,
    );
    if (candidate.length <= SAFE_MAILTO_URL_LIMIT) {
      return {
        href: candidate,
        exceedsMailtoLimit: true,
        sanitizedAmpersand,
        fullBodyForClipboard: cleanBody,
        fullTextForClipboard,
      };
    }
  }

  return {
    href: buildRawHref(recipient, cleanSubject, "[Full email copied to clipboard — press Ctrl+V]"),
    exceedsMailtoLimit: true,
    sanitizedAmpersand,
    fullBodyForClipboard: cleanBody,
    fullTextForClipboard,
  };
}

function buildRawHref(recipient: string, subject: string, body: string): string {
  const params: string[] = [];
  if (subject) {
    params.push(`subject=${encodeMailtoParam(subject)}`);
  }
  if (body) {
    params.push(`body=${encodeMailtoParam(body)}`);
  }
  const query = params.join("&");
  return `mailto:${encodeURIComponent(recipient)}${query ? `?${query}` : ""}`;
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function encodeRfc2047Header(rawValue: string): string {
  const singleLine = rawValue.replace(/[\r\n]+/g, " ").trim();
  if (!singleLine) return "";
  if (/^[\x20-\x7E]*$/.test(singleLine)) {
    return singleLine;
  }
  return `=?UTF-8?B?${encodeBase64Utf8(singleLine)}?=`;
}

export type OutreachEmlDraft = {
  filename: string;
  content: string;
};

/**
 * 生成带 `X-Unsent: 1` 的标准 `.eml` 草稿文件内容，双击即可由桌面 Foxmail 直接以写信窗口打开，
 * 100% 保留完整空行段落、`&` 符号及中文字符，彻底绕过 Foxmail 对 `mailto:` 的换行折叠与截断限制。
 */
export function buildOutreachEmlDraft({
  to,
  subject,
  body,
  domain,
}: {
  to?: string | null;
  subject?: string | null;
  body?: string | null;
  domain?: string | null;
}): OutreachEmlDraft {
  const recipient = (to ?? "").replace(/[\r\n]+/g, " ").trim();
  const cleanSubject = (subject ?? "").replace(/[\r\n]+/g, " ").trim();
  const cleanBody = (body ?? "").trim().replace(/\r?\n/g, "\r\n");

  const slug =
    (domain ?? "outreach-draft")
      .trim()
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/[^a-z0-9.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "outreach-draft";

  const headers: string[] = [];
  if (recipient) {
    headers.push(`To: ${recipient}`);
  }
  if (cleanSubject) {
    headers.push(`Subject: ${encodeRfc2047Header(cleanSubject)}`);
  }
  headers.push("X-Unsent: 1");
  headers.push("MIME-Version: 1.0");
  headers.push('Content-Type: text/plain; charset="utf-8"');
  headers.push("Content-Transfer-Encoding: 8bit");

  return {
    filename: `foxmail-${slug}.eml`,
    content: `${headers.join("\r\n")}\r\n\r\n${cleanBody}\r\n`,
  };
}
