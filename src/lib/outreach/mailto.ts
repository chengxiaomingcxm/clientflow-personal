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
  fullTextForClipboard: string;
};

function encodeMailtoParam(value: string): string {
  const crlfNormalized = value.replace(/\r?\n/g, "\r\n");
  return encodeURIComponent(crlfNormalized);
}

export function buildFoxmailMailto({
  to,
  subject,
  body,
}: {
  to?: string | null;
  subject?: string | null;
  body?: string | null;
}): FoxmailMailtoResult {
  const recipient = (to ?? "").trim();
  const cleanSubject = (subject ?? "").trim();
  const cleanBody = (body ?? "").trim();

  const fullHref = buildRawHref(recipient, cleanSubject, cleanBody);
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
        fullTextForClipboard,
      };
    }
  }

  return {
    href: buildRawHref(recipient, cleanSubject, "[Full email copied to clipboard — press Ctrl+V]"),
    exceedsMailtoLimit: true,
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
