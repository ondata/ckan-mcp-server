/**
 * Portal Discovery tool — finds CKAN portals via datashades.info registry
 */

import { z } from "zod";
import { truncateText, cappedStructured, addDemoFooter, jsonToolResult, formatError, sanitizeInline, markdownLink } from "../utils/formatting.js";
import { ResponseFormat, ResponseFormatSchema } from "../types.js";
import { formatCkanError, safeFetch, httpStatusPhrase } from "../utils/http.js";
import { getCache, getCacheConfig } from "../utils/cache.js";
import { recordCacheLookup } from "../utils/cache-telemetry.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const DATASHADES_URL = "https://datashades.info/api/portal/list";

interface DatashadesPortal {
  Href: string;
  SiteInfo: { site_title: string; locale_default: string };
  Coordinates: { country_name: string };
  Version: string;
  Plugins: string[];
  DatasetsNumber: number;
  OrgNumber: number;
  status: string;
}

// The registry is 22 MB and every call downloaded it: 5 s median on the Worker
// (telemetry 2026-10-04 to 2026-11-04). Filters change per call, the list rarely does,
// so the active portals are cached, reduced to the fields this tool reads: 945
// portals weigh ~129 KB, under the default per-entry cap.
const REGISTRY_CACHE_KEY = "datashades-portal-list-v1";
const REGISTRY_TTL_SECONDS = 6 * 3600;
const REGISTRY_LAST_GOOD_KEY = "datashades-portal-list-last-good-v1";
const REGISTRY_LAST_GOOD_TTL_SECONDS = 7 * 24 * 3600;

interface LastGoodPortals {
  fetchedAt: string;
  portals: DatashadesPortal[];
}

let inflightFetch: Promise<DatashadesPortal[]> | null = null;

function slimPortal(p: DatashadesPortal): DatashadesPortal {
  return {
    Href: p.Href,
    SiteInfo: { site_title: p.SiteInfo?.site_title, locale_default: p.SiteInfo?.locale_default },
    Coordinates: { country_name: p.Coordinates?.country_name },
    Version: p.Version,
    Plugins: (p.Plugins || []).includes("datastore") ? ["datastore"] : [],
    DatasetsNumber: p.DatasetsNumber,
    OrgNumber: p.OrgNumber,
    status: p.status
  };
}

async function refreshPortals(): Promise<DatashadesPortal[]> {
  const resp = await safeFetch(DATASHADES_URL, {
    headers: { "User-Agent": "CKAN-MCP-Server/1.0" },
    signal: AbortSignal.timeout(15000)
  }, { httpsOnly: true });
  if (!resp.ok) {
    throw new Error(`datashades.info returned ${resp.status} ${httpStatusPhrase(resp.status)}`);
  }
  const data = await resp.json() as { portals: DatashadesPortal[] };
  // A 200 without a usable list (maintenance page, partial body) must not overwrite
  // the last good copy: throw so the caller falls back to it.
  if (!Array.isArray(data?.portals)) {
    throw new Error("datashades.info returned no portal list");
  }
  const portals = data.portals.filter(p => p && p.status === "active" && p.Href).map(slimPortal);
  if (portals.length === 0) {
    throw new Error("datashades.info returned no active portals");
  }

  const config = getCacheConfig();
  const cache = config.enabled ? getCache() : null;
  const lastGood: LastGoodPortals = {
    fetchedAt: new Date(Date.now()).toISOString().slice(0, 10),
    portals
  };
  if (cache && JSON.stringify(lastGood).length <= config.maxEntryBytes) {
    await Promise.all([
      cache.set(REGISTRY_CACHE_KEY, portals, REGISTRY_TTL_SECONDS),
      cache.set(REGISTRY_LAST_GOOD_KEY, lastGood, REGISTRY_LAST_GOOD_TTL_SECONDS)
    ]);
  }
  return portals;
}

// fetch, not axios: axios's fetch adapter breaks on Workers ("'cache' field ... not implemented")
async function fetchPortals(): Promise<{ portals: DatashadesPortal[]; staleFrom?: string }> {
  const config = getCacheConfig();
  const cache = config.enabled ? getCache() : null;
  if (cache) {
    const cached = await cache.get(REGISTRY_CACHE_KEY);
    if (Array.isArray(cached)) {
      recordCacheLookup(true);
      return { portals: cached as DatashadesPortal[] };
    }
  }
  recordCacheLookup(false);

  if (!inflightFetch) {
    inflightFetch = refreshPortals().finally(() => {
      inflightFetch = null;
    });
  }

  try {
    const portals = await inflightFetch;
    return { portals };
  } catch (error) {
    if (cache) {
      const lastGood = await cache.get(REGISTRY_LAST_GOOD_KEY) as LastGoodPortals | undefined;
      if (lastGood && Array.isArray(lastGood.portals) && typeof lastGood.fetchedAt === "string") {
        return { portals: lastGood.portals, staleFrom: lastGood.fetchedAt };
      }
    }
    throw error;
  }
}

function deduplicateByHostname(portals: DatashadesPortal[]): DatashadesPortal[] {
  const seen = new Map<string, DatashadesPortal>();
  for (const p of portals) {
    try {
      const hostname = new URL(p.Href).hostname;
      const existing = seen.get(hostname);
      if (!existing || p.Href.startsWith("https://")) {
        seen.set(hostname, p);
      }
    } catch { /* skip malformed URLs */ }
  }
  return Array.from(seen.values());
}

function filterPortals(
  portals: DatashadesPortal[],
  params: {
    country?: string;
    query?: string;
    min_datasets?: number;
    language?: string;
    has_datastore?: boolean;
    limit: number;
  }
): DatashadesPortal[] {
  const filtered = portals
    .filter(p => p.status === "active" && p.Href)
    // The registry has active portals with null fields (locale_default on 3 of 945, 2026-11-15)
    .filter(p => !params.country || (p.Coordinates?.country_name ?? "").toLowerCase().includes(params.country.toLowerCase()))
    .filter(p => !params.query || (p.SiteInfo?.site_title ?? "").toLowerCase().includes(params.query.toLowerCase()))
    .filter(p => params.min_datasets === undefined || p.DatasetsNumber >= params.min_datasets)
    .filter(p => !params.language || (p.SiteInfo?.locale_default ?? "").toLowerCase().startsWith(params.language.toLowerCase()))
    .filter(p => !params.has_datastore || (p.Plugins || []).includes("datastore"));

  return deduplicateByHostname(filtered)
    .sort((a, b) => b.DatasetsNumber - a.DatasetsNumber)
    .slice(0, params.limit);
}

function formatMarkdown(portals: DatashadesPortal[], total: number, staleFrom?: string): string {
  const staleSuffix = staleFrom ? `\n\n(portal list from ${staleFrom}, datashades.info did not answer)` : "";
  if (portals.length === 0) return `No CKAN portals found matching the given filters.${staleSuffix}`;

  const rows = portals.map(p =>
    `| ${markdownLink(p.SiteInfo.site_title || p.Href, p.Href)} | ${sanitizeInline(p.Coordinates.country_name)} | ${sanitizeInline(p.Version)} | ${(p.DatasetsNumber ?? 0).toLocaleString()} | ${sanitizeInline(p.SiteInfo.locale_default ?? "")} | ${(p.Plugins || []).includes("datastore") ? "✅" : "❌"} |`
  ).join("\n");

  const sourceLine = staleFrom
    ? `**Source**: [datashades.info](https://datashades.info/portals) — portal list from ${staleFrom}, datashades.info did not answer (${total} active portals)`
    : `**Source**: [datashades.info](https://datashades.info/portals) — live registry of ${total} active portals`;

  return `# CKAN Portals

${sourceLine}
**Showing**: ${portals.length} of ${total} (filtered, sorted by dataset count)

| Portal | Country | CKAN | Datasets | Locale | DataStore |
|--------|---------|------|----------|--------|-----------|
${rows}

---
💡 Use the portal URL as \`server_url\` in any CKAN tool.`;
}

export function registerPortalDiscoveryTools(server: McpServer) {
  server.registerTool(
    "ckan_find_portals",
    {
      title: "Find CKAN Portals",
      description: `Search the live datashades.info registry of ~950 CKAN portals worldwide.

Use this tool to discover which CKAN portals exist for a country, language, or topic
before querying them with other CKAN tools.

**IMPORTANT — country parameter**: always pass country name in English.
If the user writes in another language (e.g. "Italia", "España", "Brasil"),
translate to English ("Italy", "Spain", "Brazil") before calling this tool.

Args:
  - country (string): Country name in English (e.g. "Italy", "Brazil", "France")
  - query (string): Keyword to match against portal title (e.g. "transport", "health")
  - min_datasets (number): Minimum number of datasets (e.g. 100)
  - language (string): Portal default locale code (e.g. "it", "en", "pt_BR", "fr")
  - has_datastore (boolean): If true, return only portals with DataStore enabled (supports SQL queries)
  - limit (number): Max results to return (default 10, max 50)
  - response_format ('markdown' | 'json'): Output format (default: 'markdown')

Returns:
  Ranked list of matching portals with URL, country, CKAN version, dataset count, and DataStore status.

Typical workflow: ckan_find_portals (discover portal URL) → ckan_status_show (verify) → ckan_package_search (search datasets)`,
      inputSchema: z.object({
        country: z.string().optional().describe("Country name in English (e.g. 'Italy', 'Brazil'). Translate from any language before passing."),
        query: z.string().optional().describe("Keyword matched against portal title (case-insensitive)"),
        min_datasets: z.coerce.number().int().min(0).optional().describe("Minimum number of datasets"),
        language: z.string().optional().describe("Portal default locale code (e.g. 'it', 'en', 'pt_BR')"),
        has_datastore: z.boolean().optional().describe("If true, return only portals with DataStore plugin (required for SQL queries)"),
        limit: z.coerce.number().int().min(1).max(50).optional().default(10).describe("Max results (default 10, max 50)"),
        response_format: ResponseFormatSchema
      }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
    async (params) => {
      try {
        const { portals: all, staleFrom } = await fetchPortals();
        const active = all.filter(p => p.status === "active");
        const results = filterPortals(all, {
          country: params.country,
          query: params.query,
          min_datasets: params.min_datasets,
          language: params.language,
          has_datastore: params.has_datastore,
          limit: params.limit
        });

        const portals = results.map(p => ({
          url: p.Href,
          title: p.SiteInfo.site_title,
          country: p.Coordinates.country_name,
          version: p.Version,
          datasets: p.DatasetsNumber,
          locale: p.SiteInfo.locale_default,
          has_datastore: (p.Plugins || []).includes("datastore")
        }));

        const payload: { portals: typeof portals; note?: string } = { portals };
        if (staleFrom) {
          payload.note = `portal list from ${staleFrom}, datashades.info did not answer`;
        }

        if (params.response_format === ResponseFormat.JSON) {
          return jsonToolResult(payload);
        }

        const markdown = formatMarkdown(results, active.length, staleFrom);

        // Text channel is Markdown, so cap the structured payload on its own. The 50-result
        // limit bounds the number of entries, not their size: titles and URLs come from
        // datashades.info and have no length bound (#39).
        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(markdown)) }],
          structuredContent: cappedStructured(payload)
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(`Could not fetch portal list from datashades.info:\n${formatCkanError(error, "ckan_find_portals")}`, params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );
}
