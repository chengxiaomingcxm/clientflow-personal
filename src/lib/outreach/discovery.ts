import "server-only";

import {
  deriveCompanyNameFromDomain,
  isDirectoryDomain,
  normalizeWebsiteUrl,
  type ParsedLeadInput,
} from "@/lib/outreach/parsers";
import type { OutreachLeadSource } from "@/types/database";

/**
 * 官方搜索与地图 API 自动线索发现服务（`server-only`）。
 *
 * 支持：
 *  - `serper`        : Google Search via Serper.dev（`SERPER_API_KEY`）
 *  - `tavily`        : Tavily Web Search（`TAVILY_API_KEY`）
 *  - `google_places` : Google Places API Text Search v1（`GOOGLE_PLACES_API_KEY`）
 *
 * 既支持在 Vercel 个人正式站配置服务端环境变量，也支持前端内存 BYOK 临时传 Key。
 */

export type DiscoveryProvider = "serper" | "tavily" | "google_places";

export type DiscoveryProviderStatus = Record<DiscoveryProvider, boolean>;

export type DiscoveryResult =
  | {
      ok: true;
      provider: DiscoveryProvider;
      leads: ParsedLeadInput[];
    }
  | {
      ok: false;
      code: "not_configured" | "upstream_error";
      message: string;
    };

const DISCOVERY_TIMEOUT_MS = 12_000;

export function getDiscoveryProviderStatus(): DiscoveryProviderStatus {
  return {
    serper: Boolean(process.env.SERPER_API_KEY?.trim()),
    tavily: Boolean(process.env.TAVILY_API_KEY?.trim()),
    google_places: Boolean(process.env.GOOGLE_PLACES_API_KEY?.trim()),
  };
}

function resolveProviderApiKey(provider: DiscoveryProvider, override?: string): string | null {
  const trimmedOverride = override?.trim();
  if (trimmedOverride) return trimmedOverride;

  const envKey =
    provider === "serper"
      ? process.env.SERPER_API_KEY
      : provider === "tavily"
        ? process.env.TAVILY_API_KEY
        : process.env.GOOGLE_PLACES_API_KEY;

  return envKey?.trim() || null;
}

function pushCandidateLead(
  list: ParsedLeadInput[],
  seen: Set<string>,
  candidate: {
    name?: string;
    url?: string;
    source: OutreachLeadSource;
    sourceUrl?: string;
    location?: string;
    notes?: string;
  },
): void {
  if (!candidate.url) return;
  const normalized = normalizeWebsiteUrl(candidate.url);
  if (!normalized || isDirectoryDomain(normalized.normalizedDomain)) {
    return;
  }
  if (seen.has(normalized.normalizedDomain)) {
    return;
  }
  seen.add(normalized.normalizedDomain);

  const rawTitle = (candidate.name ?? "").split(/[|\-–—]/)[0]?.trim() ?? "";
  list.push({
    companyName: (rawTitle || deriveCompanyNameFromDomain(normalized.normalizedDomain)).slice(
      0,
      200,
    ),
    websiteUrl: normalized.websiteUrl,
    normalizedDomain: normalized.normalizedDomain,
    source: candidate.source,
    ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl.slice(0, 500) } : {}),
    ...(candidate.location ? { location: candidate.location.slice(0, 160) } : {}),
    ...(candidate.notes ? { notes: candidate.notes.slice(0, 1000) } : {}),
  });
}

export async function discoverAgencyLeads({
  provider,
  query,
  location,
  maxResults = 20,
  apiKeyOverride,
}: {
  provider: DiscoveryProvider;
  query: string;
  location?: string;
  maxResults?: number;
  apiKeyOverride?: string;
}): Promise<DiscoveryResult> {
  const apiKey = resolveProviderApiKey(provider, apiKeyOverride);
  if (!apiKey) {
    return {
      ok: false,
      code: "not_configured",
      message: `No API key configured for ${provider}. Add the server env var or enter a temporary key in memory.`,
    };
  }

  const limit = Math.min(30, Math.max(5, maxResults));
  const combinedQuery = [query.trim(), location?.trim()].filter(Boolean).join(" ");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);

  try {
    const leads: ParsedLeadInput[] = [];
    const seen = new Set<string>();

    if (provider === "serper") {
      const response = await fetch("https://google.serper.dev/search", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": apiKey,
        },
        body: JSON.stringify({ q: combinedQuery, num: limit }),
      });

      if (!response.ok) {
        return {
          ok: false,
          code: "upstream_error",
          message: `Serper API returned HTTP ${response.status}.`,
        };
      }

      const data = (await response.json()) as {
        organic?: Array<{ title?: string; link?: string; snippet?: string }>;
      };

      for (const item of data.organic ?? []) {
        pushCandidateLead(leads, seen, {
          name: item.title,
          url: item.link,
          source: "serper",
          sourceUrl: item.link,
          location: location?.trim(),
          notes: item.snippet,
        });
      }

      return { ok: true, provider, leads };
    }

    if (provider === "tavily") {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          api_key: apiKey,
          query: combinedQuery,
          search_depth: "basic",
          max_results: limit,
        }),
      });

      if (!response.ok) {
        return {
          ok: false,
          code: "upstream_error",
          message: `Tavily API returned HTTP ${response.status}.`,
        };
      }

      const data = (await response.json()) as {
        results?: Array<{ title?: string; url?: string; content?: string }>;
      };

      for (const item of data.results ?? []) {
        pushCandidateLead(leads, seen, {
          name: item.title,
          url: item.url,
          source: "tavily",
          sourceUrl: item.url,
          location: location?.trim(),
          notes: item.content,
        });
      }

      return { ok: true, provider, leads };
    }

    // google_places
    const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "places.displayName,places.websiteUri,places.formattedAddress,places.googleMapsUri",
      },
      body: JSON.stringify({
        textQuery: combinedQuery,
        maxResultCount: Math.min(20, limit),
      }),
    });

    if (!response.ok) {
      return {
        ok: false,
        code: "upstream_error",
        message: `Google Places API returned HTTP ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      places?: Array<{
        displayName?: { text?: string };
        websiteUri?: string;
        formattedAddress?: string;
        googleMapsUri?: string;
      }>;
    };

    for (const place of data.places ?? []) {
      pushCandidateLead(leads, seen, {
        name: place.displayName?.text,
        url: place.websiteUri,
        source: "google_places",
        sourceUrl: place.googleMapsUri,
        location: place.formattedAddress ?? location?.trim(),
      });
    }

    return { ok: true, provider, leads };
  } catch {
    return {
      ok: false,
      code: "upstream_error",
      message: `Discovery request to ${provider} failed or timed out.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
