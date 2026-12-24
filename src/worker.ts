/**
 * CKAN MCP Server - Cloudflare Workers Entry Point
 *
 * Provides MCP tools via HTTP for global edge deployment.
 */

import { createServer, registerAll, HOSTED_ENDPOINT_INSTRUCTIONS } from "./server.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { collectCacheLookups } from "./utils/cache-telemetry.js";
import { takeSearchResults } from "./utils/search-telemetry.js";
import { summarizeToolError } from "./utils/error-telemetry.js";

interface AnalyticsEngineDataset {
  writeDataPoint(event: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

// Cloudflare Workers Rate Limiting binding (`[[ratelimits]]` in wrangler.toml).
interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env {
  ANALYTICS?: AnalyticsEngineDataset;
  MCP_RATE_LIMITER?: RateLimit;
}

const RATE_LIMITED_MESSAGE =
  "Too many requests from this address to the free hosted instance of CKAN MCP Server " +
  "(limit: 200 per minute). It is meant for interactive use, not bulk work. " +
  "For bulk access install the server locally or call the portal's CKAN API directly: " +
  "https://github.com/ondata/ckan-mcp-server";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Root endpoint - README
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CKAN MCP Server</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
      line-height: 1.6;
      color: #333;
      max-width: 800px;
      margin: 0 auto;
      padding: 2rem;
      background: #f5f5f5;
    }
    .container {
      background: white;
      padding: 2rem;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    h1 {
      color: #2563eb;
      margin-bottom: 0.5rem;
      font-size: 2rem;
    }
    .subtitle {
      color: #666;
      margin-bottom: 2rem;
      font-size: 1.1rem;
    }
    h2 {
      color: #1e40af;
      margin-top: 2rem;
      margin-bottom: 1rem;
      font-size: 1.5rem;
      border-bottom: 2px solid #e5e7eb;
      padding-bottom: 0.5rem;
    }
    .badge {
      display: inline-block;
      padding: 0.25rem 0.75rem;
      background: #10b981;
      color: white;
      border-radius: 4px;
      font-size: 0.875rem;
      font-weight: 600;
      margin-bottom: 1rem;
    }
    code {
      background: #f3f4f6;
      padding: 0.2rem 0.4rem;
      border-radius: 3px;
      font-family: 'Courier New', monospace;
      font-size: 0.9rem;
    }
    pre {
      background: #1f2937;
      color: #f9fafb;
      padding: 1rem;
      border-radius: 6px;
      overflow-x: auto;
      margin: 1rem 0;
    }
    pre code {
      background: none;
      color: inherit;
      padding: 0;
    }
    ul {
      margin-left: 2rem;
      margin-bottom: 1rem;
    }
    li {
      margin-bottom: 0.5rem;
    }
    a {
      color: #2563eb;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
    .endpoints {
      display: grid;
      gap: 1rem;
      margin: 1rem 0;
    }
    .endpoint {
      background: #f9fafb;
      padding: 1rem;
      border-radius: 6px;
      border-left: 4px solid #2563eb;
    }
    .endpoint-method {
      font-weight: 700;
      color: #059669;
    }
    .endpoint-path {
      font-family: 'Courier New', monospace;
      color: #1f2937;
    }
    .footer {
      margin-top: 2rem;
      padding-top: 1rem;
      border-top: 1px solid #e5e7eb;
      color: #666;
      font-size: 0.9rem;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>🌐 CKAN MCP Server</h1>
    <p class="subtitle">Model Context Protocol server for CKAN open data portals</p>
    <div class="badge">✓ Online</div>

    <h2>📡 Available Endpoints</h2>
    <div class="endpoints">
      <div class="endpoint">
        <div><span class="endpoint-method">GET</span> <span class="endpoint-path">/</span></div>
        <div>This page - API documentation</div>
      </div>
      <div class="endpoint">
        <div><span class="endpoint-method">GET</span> <span class="endpoint-path">/health</span></div>
        <div>Health check and server status</div>
      </div>
      <div class="endpoint">
        <div><span class="endpoint-method">POST</span> <span class="endpoint-path">/mcp</span></div>
        <div>MCP protocol endpoint (JSON-RPC 2.0)</div>
      </div>
    </div>

    <h2>🚀 Quick Start</h2>
    <p>Add this server to your Claude Desktop configuration:</p>
    <pre><code>{
  "mcpServers": {
    "ckan": {
      "url": "${url.origin}/mcp"
    }
  }
}</code></pre>

    <h2>🔧 Available Tools</h2>
    <ul>
      <li><code>ckan_status_show</code> - Check CKAN portal status</li>
      <li><code>ckan_package_search</code> - Search datasets with filters</li>
      <li><code>ckan_find_relevant_datasets</code> - Deterministic relevance ranking (weighted lexical scoring)</li>
      <li><code>ckan_package_show</code> - Get dataset details</li>
      <li><code>ckan_list_resources</code> - List resources in a dataset</li>
      <li><code>ckan_datastore_search</code> - Query DataStore data</li>
      <li><code>ckan_datastore_search_sql</code> - Execute SQL queries on DataStore</li>
      <li><code>ckan_organization_list</code> - List organizations</li>
      <li><code>ckan_organization_show</code> - Get organization details</li>
      <li><code>ckan_organization_search</code> - Search organizations</li>
      <li><code>ckan_group_list</code> - List groups</li>
      <li><code>ckan_group_show</code> - Get group details</li>
      <li><code>ckan_group_search</code> - Search groups</li>
      <li><code>ckan_tag_list</code> - List tags</li>
      <li><code>ckan_get_mqa_quality</code> - Get MQA quality metrics for dati.gov.it datasets</li>
      <li><code>ckan_get_mqa_quality_details</code> - Get detailed MQA quality reasons/flags</li>
      <li><code>ckan_analyze_datasets</code> - Analyze datasets across a CKAN portal</li>
      <li><code>ckan_catalog_stats</code> - Get catalog-level statistics</li>
      <li><code>ckan_find_portals</code> - Discover CKAN portals worldwide by country, language, or topic</li>
      <li><code>sparql_query</code> - Execute SPARQL SELECT queries against any public HTTPS endpoint</li>
    </ul>

    <h2>📚 Resources</h2>
    <ul>
      <li><a href="https://github.com/ondata/ckan-mcp-server" target="_blank">GitHub Repository</a></li>
      <li><a href="https://www.npmjs.com/package/@aborruso/ckan-mcp-server" target="_blank">npm Package</a></li>
      <li><a href="https://modelcontextprotocol.io/" target="_blank">MCP Documentation</a></li>
      <li><a href="https://docs.ckan.org/en/latest/api/" target="_blank">CKAN API Reference</a></li>
    </ul>

    <h2>🧪 Test the Health Endpoint</h2>
    <pre><code>curl ${url.origin}/health</code></pre>

    <div class="footer">
      Running on Cloudflare Workers •<a href="https://github.com/ondata/ckan-mcp-server/blob/main/LICENSE" target="_blank">MIT License</a>
    </div>
  </div>
</body>
</html>`, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    // Health check endpoint
    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response(JSON.stringify({
        status: 'ok',
        version: '0.4.155',
        tools: 20,
        resources: 7,
        prompts: 6,
        runtime: 'cloudflare-workers'
      }), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    // MCP protocol endpoint - delegate to transport
    if (url.pathname === '/mcp') {
      // Reject non-POST requests immediately (bots/scanners sending GET)
      if (request.method !== 'POST' && request.method !== 'OPTIONS') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: {
            'Allow': 'POST, OPTIONS',
            'Access-Control-Allow-Origin': '*'
          }
        });
      }

      // Handle CORS preflight
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id',
            'Access-Control-Max-Age': '86400'
          }
        });
      }

      // Per-IP limit (200/min, see wrangler.toml). Measured 2026-11-14/21: assistants peaked
      // at 105 requests/min per IP, bulk scrapers at 465-3,620. Approximate and per
      // Cloudflare location; if the binding is missing or fails, requests go through.
      const clientIp = request.headers.get('CF-Connecting-IP');
      if (env.MCP_RATE_LIMITER && clientIp) {
        let allowed = true;
        try {
          allowed = (await env.MCP_RATE_LIMITER.limit({ key: clientIp })).success;
        } catch { /* fail open */ }
        if (!allowed) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32000, message: RATE_LIMITED_MESSAGE }
          }), {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '60',
              'Access-Control-Allow-Origin': '*'
            }
          });
        }
      }

      try {
        // Create server + transport per request (stateless mode requirement)
        const server = createServer({ instructions: HOSTED_ENDPOINT_INSTRUCTIONS });
        registerAll(server);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,  // Stateless mode
          enableJsonResponse: true
        });
        await server.connect(transport);

        // Clone request to read body for logging (before the call consumes it)
        const clonedRequest = request.clone();
        let logEntry: Record<string, unknown> | null = null;
        try {
          const body = await clonedRequest.json() as { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
          if (body?.method === 'tools/call' && body?.params?.name) {
            const tool = body.params.name;
            const a = body.params.arguments ?? {};
            logEntry = { tool, server: a['server_url'] ?? a['endpoint_url'] ?? '' };
            if (a['q'] !== undefined)             logEntry['q'] = a['q'];
            if (a['fq'] !== undefined)            logEntry['fq'] = a['fq'];
            if (a['query'] !== undefined)         logEntry['query'] = a['query'];
            if (a['id'] !== undefined)            logEntry['id'] = a['id'];
            if (a['name'] !== undefined)          logEntry['name'] = a['name'];
            if (a['pattern'] !== undefined)       logEntry['pattern'] = a['pattern'];
            if (a['resource_id'] !== undefined)   logEntry['resource_id'] = a['resource_id'];
            if (a['format_filter'] !== undefined) logEntry['format_filter'] = a['format_filter'];
            if (a['sort'] !== undefined)          logEntry['sort'] = a['sort'];
            if (a['rows'] !== undefined)          logEntry['rows'] = a['rows'];
            if (a['limit'] !== undefined)         logEntry['limit'] = a['limit'];
            if (a['sql'] !== undefined)           logEntry['sql'] = String(a['sql']).slice(0, 200);
            if (a['country'] !== undefined)       logEntry['country'] = a['country'];
            if (a['language'] !== undefined)      logEntry['language'] = a['language'];
            if (a['has_datastore'] !== undefined) logEntry['has_datastore'] = a['has_datastore'];
            if (a['min_datasets'] !== undefined)  logEntry['min_datasets'] = a['min_datasets'];
            // Paging and filters (since 2026-11-04): without them a repeated call cannot be
            // told from a paged or filtered one. Objects are logged as capped JSON strings.
            // content_recent (since 2026-12-15): searches restricted to recent datasets.
            for (const key of ['page', 'page_size', 'offset', 'distinct', 'content_recent', 'content_recent_days'] as const) {
              if (a[key] !== undefined) logEntry[key] = a[key];
            }
            for (const key of ['filters', 'fields'] as const) {
              if (a[key] !== undefined) {
                const v = a[key];
                logEntry[key] = (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 200);
              }
            }
          }
        } catch { /* ignore parse errors (e.g. non-JSON requests) */ }

        const t0 = Date.now();
        const { result: response, cacheHit } = await collectCacheLookups(() => transport.handleRequest(request));
        const durationMs = Date.now() - t0;

        if (logEntry) {
          if (cacheHit !== null) logEntry['cache_hit'] = cacheHit;
          const searchResults = takeSearchResults(server);
          if (searchResults) Object.assign(logEntry, searchResults);
          logEntry['duration_ms'] = durationMs;

          let callStatus = 'ok';
          try {
            const rj = await response.clone().json() as Record<string, unknown>;
            const result = rj?.result as Record<string, unknown> | undefined;
            if (result?.isError || rj?.error) {
              callStatus = 'error';
              const content = result?.content as { text?: unknown }[] | undefined;
              const rpcError = rj?.error as { message?: unknown } | undefined;
              const text = content?.[0]?.text ?? rpcError?.message;
              if (typeof text === 'string') Object.assign(logEntry, summarizeToolError(text));
            }
          } catch { /* ignore */ }
          logEntry['status'] = callStatus;

          console.log(JSON.stringify(logEntry));

          if (env.ANALYTICS) {
            env.ANALYTICS.writeDataPoint({
              blobs: [
                String(logEntry['tool']    ?? ''),
                String(logEntry['server']  ?? ''),
                String(logEntry['q'] ?? logEntry['query'] ?? logEntry['id'] ?? ''),
                callStatus,
                String(logEntry['country'] ?? ''),
              ],
              doubles: [
                durationMs,
                cacheHit ? 1 : 0,
              ],
              indexes: [String(logEntry['tool'] ?? '')],
            });
          }
        }

        // Add CORS headers and service notices
        const headers = new Headers(response.headers);
        headers.set('Access-Control-Allow-Origin', '*');
        headers.set('X-Service-Notice', 'Demo instance - 100k requests/day shared quota');
        headers.set('X-Recommendation', 'https://github.com/ondata/ckan-mcp-server#installation');

        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      } catch (error) {
        // Log full detail server-side; return a generic message to the caller so
        // internal exception text (hostnames, IPs, stack fragments) is not leaked (GHSA-6f9w).
        console.error('Worker error:', error);
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal error'
          },
          id: null
        }), {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        });
      }
    }

    // 404 for all other routes
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Access-Control-Allow-Origin': '*'
      }
    });
  }
};
