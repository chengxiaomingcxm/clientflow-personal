"use client";

import { useSyncExternalStore } from "react";

/**
 * 客户端实时分钟心跳与本地 IANA 时区 Hook（SSR/Hydration 安全）。
 *
 * 使用 `useSyncExternalStore` 并将服务端快照固定为 `null`，避免 Next.js 服务端渲染与
 * 客户端首次水合因当前时间戳或时区不同产生 Hydration mismatch，同时避免在 `useEffect` 内同步 `setState`。
 */

export type ClientClockSnapshot = {
  nowMs: number | null;
  userTimeZone: string | null;
};

const SERVER_SNAPSHOT: ClientClockSnapshot = {
  nowMs: null,
  userTimeZone: null,
};

const listeners = new Set<() => void>();
let clientSnapshot: ClientClockSnapshot | null = null;
let intervalId: ReturnType<typeof setInterval> | null = null;

function readBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

function refreshClientSnapshot() {
  clientSnapshot = {
    nowMs: Date.now(),
    userTimeZone: readBrowserTimeZone(),
  };
  for (const listener of listeners) {
    listener();
  }
}

function handleVisibilityChange() {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    refreshClientSnapshot();
  }
}

function subscribeClock(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window !== "undefined" && intervalId === null) {
    // 对齐分钟变化更新（每 30 秒检查并更新一次），保持轻量且不错过整分钟跳变
    intervalId = setInterval(refreshClientSnapshot, 30_000);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    }
  };
}

function getClientSnapshot(): ClientClockSnapshot {
  if (!clientSnapshot) {
    clientSnapshot = {
      nowMs: Date.now(),
      userTimeZone: readBrowserTimeZone(),
    };
  }
  return clientSnapshot;
}

function getServerSnapshot(): ClientClockSnapshot {
  return SERVER_SNAPSHOT;
}

export function useClientClock(): ClientClockSnapshot {
  return useSyncExternalStore(subscribeClock, getClientSnapshot, getServerSnapshot);
}
