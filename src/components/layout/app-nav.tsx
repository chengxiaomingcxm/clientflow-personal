"use client";

import {
  CheckSquare,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useLocale } from "@/components/i18n/locale-provider";
import { isOutreachEnabledClient } from "@/lib/outreach/feature";
import { cn } from "@/lib/utils";

const WORKSPACE_ITEMS = [
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { href: "/ai-intake", key: "aiIntake", icon: Sparkles },
  ...(isOutreachEnabledClient()
    ? ([{ href: "/outreach", key: "outreach", icon: Send }] as const)
    : []),
  { href: "/clients", key: "clients", icon: Users },
  { href: "/projects", key: "projects", icon: FolderKanban },
  { href: "/tasks", key: "tasks", icon: CheckSquare },
] as const;

const ORGANIZATION_ITEMS = [
  { href: "/team", key: "team", icon: ShieldCheck },
  { href: "/billing", key: "billing", icon: CreditCard },
  { href: "/settings", key: "settings", icon: Settings },
] as const;

/**
 * 受保护应用外壳导航组件（支持桌面端左侧边栏与移动端横向导航两种呈现，内置中英文切换）。
 */
export function AppNav({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  const { messages } = useLocale();

  if (variant === "mobile") {
    const allItems = [...WORKSPACE_ITEMS, ...ORGANIZATION_ITEMS];

    return (
      <nav aria-label={messages.common.mainNavLabel} className="flex flex-wrap items-center gap-1">
        {allItems.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors",
                isActive
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {messages.nav[item.key]}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav aria-label={messages.common.mainNavLabel} className="space-y-6">
      <div className="space-y-1">
        <p className="px-2.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {messages.nav.workspaceGroup}
        </p>
        {WORKSPACE_ITEMS.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                isActive
                  ? "bg-primary/10 font-medium text-primary"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{messages.nav[item.key]}</span>
            </Link>
          );
        })}
      </div>

      <div className="space-y-1">
        <p className="px-2.5 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {messages.nav.organizationGroup}
        </p>
        {ORGANIZATION_ITEMS.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                isActive
                  ? "bg-primary/10 font-medium text-primary"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{messages.nav[item.key]}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
