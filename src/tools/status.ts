/**
 * CKAN Status tools
 */

import { z } from "zod";
import { makeCkanRequest, formatCkanError, CkanApiError, CkanTransportError } from "../utils/http.js";
import { truncateText, cappedStructured, addDemoFooter, sanitizeInline } from "../utils/formatting.js";
import { getPortalSparqlConfig, getPortalHvdConfig, getPortalMigration } from "../utils/portal-config.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export function formatStatusMarkdown(result: { ckan_version?: string; site_title?: string; site_url?: string; locale_default?: string }, serverUrl: string, hvdCount?: number): string {
  const sparql = getPortalSparqlConfig(serverUrl);
  const sparqlLine = sparql ? `**SPARQL Endpoint**: ${sparql.endpoint_url}\n` : "";
  const hvdLine = hvdCount !== undefined ? `**HVD Datasets**: ${hvdCount}\n` : "";
  const localeLine = result.locale_default ? `**Portal Locale**: ${sanitizeInline(result.locale_default)}\n` : "";
  return `# CKAN Server Status\n\n` +
    `**Server**: ${serverUrl}\n` +
    `**Status**: ✅ Online\n` +
    `**CKAN Version**: ${sanitizeInline(result.ckan_version || 'Unknown')}\n` +
    `**Site Title**: ${sanitizeInline(result.site_title || 'N/A')}\n` +
    `**Site URL**: ${sanitizeInline(result.site_url || 'N/A')}\n` +
    localeLine +
    sparqlLine +
    hvdLine;
}

/**
 * Status of a portal whose `status_show` is blocked while its search works: data.gov.uk
 * answers an nginx 403 to that one action and 61,365 datasets to `package_search` (#628).
 */
export function formatStatusBlockedMarkdown(serverUrl: string, datasetCount: number, statusError: string): string {
  const sparql = getPortalSparqlConfig(serverUrl);
  const sparqlLine = sparql ? `**SPARQL Endpoint**: ${sparql.endpoint_url}\n` : "";
  return `# CKAN Server Status\n\n` +
    `**Server**: ${serverUrl}\n` +
    `**Status**: ✅ Online (the CKAN API answers searches)\n` +
    `**Datasets**: ${datasetCount}\n` +
    `**Status endpoint**: not available on this portal (${sanitizeInline(statusError)}), so the CKAN version and site details are unknown.\n` +
    sparqlLine;
}

export function registerStatusTools(server: McpServer) {
  /**
   * Check CKAN server status
   */
  server.registerTool(
    "ckan_status_show",
    {
      title: "Check CKAN Server Status",
      description: `Check if a CKAN server is available and get version information.

Useful to verify server accessibility before making other requests.
Also shows the count of High-Value Datasets (HVD) when the portal supports it.

Args:
  - server_url (string): Base URL of CKAN server

Returns:
  Server status, version information, and HVD dataset count (if available)

Typical workflow: ckan_status_show (verify server is up) → ckan_package_search (discover datasets)`,
      inputSchema: z.object({
        server_url: z.string().url().describe("Base URL of the CKAN server")
      }).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async (params) => {
      try {
        const hvdConfig = getPortalHvdConfig(params.server_url);

        const [result, hvdCount] = await Promise.all([
          makeCkanRequest<any>(params.server_url, 'status_show', {}),
          hvdConfig
            ? makeCkanRequest<any>(params.server_url, 'package_search', { fq: `${hvdConfig.category_field}:*`, rows: 0 })
                .then((r) => r.count as number)
                .catch(() => undefined)
            : Promise.resolve(undefined)
        ]);

        const markdown = formatStatusMarkdown(result, params.server_url, hvdCount);

        // Text channel is Markdown, so there is no truncated JSON to derive the structured
        // payload from — cap it on its own. status_show is echoed straight from the portal,
        // so its field lengths are upstream-controlled and not bounded by anything (#39).
        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(markdown)) }],
          structuredContent: cappedStructured(result)
        };
      } catch (error) {
        // A portal that left CKAN is neither offline nor invalid: the migration notice
        // is the whole diagnosis, and the usual prefix would contradict it.
        const migrated =
          (error instanceof CkanApiError || error instanceof CkanTransportError) &&
          error.serverUrl && getPortalMigration(error.serverUrl);
        if (migrated) {
          return { content: [{ type: "text", text: formatCkanError(error, "ckan_status_show") }], isError: true };
        }
        // Some portals block `status_show` alone (data.gov.uk: nginx 403) while the rest of
        // the API works. One search with no rows tells that apart from "no CKAN here".
        if (error instanceof CkanApiError && (error.status === 403 || error.status === 404)) {
          try {
            const probe = await makeCkanRequest<any>(params.server_url, 'package_search', { rows: 0 });
            if (typeof probe?.count === 'number') {
              return {
                content: [{ type: "text", text: truncateText(addDemoFooter(formatStatusBlockedMarkdown(params.server_url, probe.count, error.message))) }],
                structuredContent: cappedStructured({ status_show_available: false, status_show_error: error.message, package_count: probe.count })
              };
            }
          } catch {
            // The search fails too: no CKAN API here, keep the message below.
          }
        }
        // The generic hints send the caller to `ckan_status_show`, which is this tool. Most
        // failures here are a site that is up but is not the CKAN API (open.ottawa.ca is an
        // ArcGIS Hub, data.europa.eu/data answers 404), so say that and point at discovery.
        const detail = error instanceof CkanApiError || error instanceof CkanTransportError
          ? `${error.message}\n→ No CKAN API answered at this address. The site may be up but not run CKAN, ` +
            `or keep its CKAN API on another host. Use \`ckan_find_portals\` to look up the portal's CKAN API URL; ` +
            `retry later only if this address usually works.`
          : formatCkanError(error, "ckan_status_show");
        return {
          content: [{ type: "text", text: `Server appears to be offline or not a valid CKAN instance:\n${detail}` }],
          isError: true
        };
      }
    }
  );
}
