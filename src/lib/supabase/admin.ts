import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getPublicEnvOrNull } from "@/lib/env";
import type { Database } from "@/types/database";

/**
 * 服务端专用 Supabase Admin 客户端（使用 `SUPABASE_SERVICE_ROLE_KEY`）。
 *
 * 用于验签后的 Stripe Webhook 和个人账号受限的 OTI 搜索任务，严禁在任何用户直连页面或浏览器端导入。
 */
export function createServiceRoleSupabaseClient(): SupabaseClient<Database> | null {
  const publicEnv = getPublicEnvOrNull();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!publicEnv || !serviceRoleKey) {
    return null;
  }

  return createClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
