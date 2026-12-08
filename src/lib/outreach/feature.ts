/**
 * 个人正式版专属「外联拓客」功能开关（环境级强隔离）。
 *
 * - 个人正式站（Vercel `clientflow`）：配置 `ENABLE_OUTREACH=true` 与
 *   `NEXT_PUBLIC_ENABLE_OUTREACH=true` 后解锁导航、页面与全部 API。
 * - 客户演示站（Vercel `clientflow-demo`）及默认 CI/测试环境：两项均未设置，
 *   因此导航完全隐藏，`/outreach` 与 `/api/outreach/*` 直接返回 `404`。
 */

export function isOutreachEnabledClient(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_OUTREACH === "true";
}

export function isOutreachEnabledServer(): boolean {
  return (
    process.env.ENABLE_OUTREACH === "true" && process.env.NEXT_PUBLIC_ENABLE_OUTREACH === "true"
  );
}
