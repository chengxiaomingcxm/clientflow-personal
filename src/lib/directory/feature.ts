import "server-only";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
export function directoryEnabled() {
  return isOutreachEnabledServer() && process.env.ENABLE_OTI_DIRECTORY === "true";
}
