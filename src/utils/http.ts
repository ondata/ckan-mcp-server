/**
 * HTTP utilities for CKAN API requests
 */

import axios, { AxiosError } from "axios";
import { getPortalApiUrlForHostname, getPortalApiPath, getPortalMigration, stripApiPath } from "./portal-config.js";
import {
  buildCacheKey,
  getCache,
  getCacheConfig,
  getTtlForAction
} from "./cache.js";
import { recordCacheLookup } from "./cache-telemetry.js";
import {
  getRateLimiter,
  getRateLimitConfig
} from "./rate-limiter.js";
import {
  SsrfGuardError,
  readBoundedText,
  readBoundedStream,
  decodePossiblyCompressed,
  createSafeAgents,
  isPrivateHostAllowed as isPrivateHostAllowedIn,
  validateServerUrl as validateServerUrlWith,
  assertRedirectKeepsPrivateExemption as assertRedirectKeepsPrivateExemptionWith,
  createSsrfSafeLookup as createSsrfSafeLookupWith,
  safeFetch as safeFetchWith,
  type DnsLookupModule,
  type UrlGuardSettings
} from "./safe-http.js";

export {
  SsrfGuardError,
  isBlockedIp,
  getSafeDispatcher,
  __setDnsResolverForTests,
  assertHostnameResolvesSafe
} from "./safe-http.js";

// The CKAN_* settings of the HTTP safety layer. They are read here and passed to
// safe-http.ts on every call, which reads no configuration itself. Each is read when
// it was before: the size caps once at load, the others on every call, at every
// redirect hop of safeFetch and at every DNS lookup of the safe agents.

// Response/decompression size caps (DoS prevention — GHSA-q5gv). Generous enough for
// any legitimate CKAN JSON, small enough to stop a decompression bomb from OOM-ing us.
const MAX_RESPONSE_BYTES =
  (typeof process !== "undefined" && Number(process.env?.CKAN_MAX_RESPONSE_BYTES)) || 32 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES =
  (typeof process !== "undefined" && Number(process.env?.CKAN_MAX_DECOMPRESSED_BYTES)) || 64 * 1024 * 1024;

/** `CKAN_PRIVATE_HOSTS`, read on every call; empty when unset or off Node. */
function ckanPrivateHosts(): string {
  return typeof process !== 'undefined' ? (process.env.CKAN_PRIVATE_HOSTS ?? '') : '';
}

/** `CKAN_ALLOWED_DOMAINS` and `CKAN_PRIVATE_HOSTS`, read on every call. */
function ckanUrlGuardSettings(): UrlGuardSettings {
  return {
    allowedDomains: typeof process !== 'undefined' ? (process.env.CKAN_ALLOWED_DOMAINS ?? '') : '',
    privateHosts: ckanPrivateHosts(),
    allowedDomainsName: 'CKAN_ALLOWED_DOMAINS',
    privateHostsName: 'CKAN_PRIVATE_HOSTS'
  };
}

/**
 * Hostnames the administrator has allowed to be private (`CKAN_PRIVATE_HOSTS`,
 * comma-separated, exact match, e.g. "localhost,ckan.intra.example"). Off by default.
 */
export function isPrivateHostAllowed(hostname: string): boolean {
  return isPrivateHostAllowedIn(hostname, ckanPrivateHosts());
}

/**
 * Validate that a server URL is safe to request (SSRF prevention), with the
 * `CKAN_ALLOWED_DOMAINS` and `CKAN_PRIVATE_HOSTS` settings. See safe-http.ts.
 */
export function validateServerUrl(serverUrl: string): void {
  validateServerUrlWith(serverUrl, ckanUrlGuardSettings());
}

/**
 * A redirect may enter a `CKAN_PRIVATE_HOSTS` host only from another listed host, so a
 * public portal cannot answer with a 302 to e.g. `http://localhost:5003/` and have the
 * server follow it. Other hops are checked by `validateServerUrl` as before.
 */
export function assertRedirectKeepsPrivateExemption(fromHostname: string, toUrl: string): void {
  assertRedirectKeepsPrivateExemptionWith(fromHostname, toUrl, ckanUrlGuardSettings());
}

/**
 * The SSRF-safe DNS lookup (see safe-http.ts). With `allowPrivateHosts`, a
 * `CKAN_PRIVATE_HOSTS` host may resolve to a private address; only the CKAN (axios)
 * agents ask for it. The fetch dispatcher used by `sparql_query` does not, so it stays
 * closed to private hosts at connect time.
 */
export function createSsrfSafeLookup(dnsModule: DnsLookupModule, settings: { allowPrivateHosts?: boolean } = {}) {
  return createSsrfSafeLookupWith(dnsModule, settings, ckanPrivateHosts);
}

/**
 * Fetch that re-validates every redirect hop (see safe-http.ts), with the CKAN settings.
 * Used by `sparql_query` and the other tools that fetch a URL.
 */
export function safeFetch(
  url: string,
  init: RequestInit = {},
  opts: { maxHops?: number; httpsOnly?: boolean } = {}
): Promise<Response> {
  // A direct request is never a cache hit: MQA and SPARQL answers are not cached.
  recordCacheLookup(false);
  return safeFetchWith(url, init, { ...opts, urlGuard: ckanUrlGuardSettings });
}

let _safeAgents: Promise<{ httpAgent: unknown; httpsAgent: unknown } | null> | null = null;

/** Lazily build SSRF-safe http/https Agents (Node only). Returns null off Node/on failure. */
function getSafeAgents(): Promise<{ httpAgent: unknown; httpsAgent: unknown } | null> {
  if (!_safeAgents) {
    _safeAgents = createSafeAgents(ckanPrivateHosts);
  }
  return _safeAgents;
}

/**
 * With the HTTP transport a `CKAN_PRIVATE_HOSTS` host is reachable by every client of
 * the server. Say so at start, like the warning for `CKAN_HTTP_ALLOW_ALL`.
 */
export function warnIfPrivateHostsOverHttp(): void {
  const raw = typeof process !== 'undefined' ? (process.env.CKAN_PRIVATE_HOSTS ?? '') : '';
  const hosts = raw.split(',').map(s => s.trim()).filter(Boolean);
  if (hosts.length === 0) return;
  console.error(
    `[SECURITY WARNING] CKAN_PRIVATE_HOSTS is set with the HTTP transport: ${hosts.join(', ')} ` +
    'can be reached by every client of this server. List only hosts you want all clients to reach.'
  );
}

/**
 * Refuse to run the network-exposed HTTP transport without a domain allowlist.
 * `CKAN_ALLOWED_DOMAINS` (default-deny) is mandatory for HTTP; set
 * `CKAN_HTTP_ALLOW_ALL=true` to explicitly opt out (logs a warning).
 * stdio is unaffected — it stays open so any portal can be queried locally.
 */
export function assertHttpAllowlistConfigured(): void {
  const raw = typeof process !== 'undefined' ? (process.env.CKAN_ALLOWED_DOMAINS ?? '') : '';
  const domains = raw.split(',').map(s => s.trim()).filter(Boolean);
  if (domains.length > 0) return;

  if (typeof process !== 'undefined' && process.env.CKAN_HTTP_ALLOW_ALL === 'true') {
    console.error(
      '[SECURITY WARNING] HTTP transport is running WITHOUT a domain allowlist ' +
      '(CKAN_HTTP_ALLOW_ALL=true). Any client can drive requests to arbitrary hosts. ' +
      'Set CKAN_ALLOWED_DOMAINS to restrict which CKAN hosts can be queried.'
    );
    return;
  }

  throw new Error(
    'Refusing to start HTTP transport without a domain allowlist.\n' +
    'Set CKAN_ALLOWED_DOMAINS="portal1.org,portal2.gov" to restrict which hosts can be queried,\n' +
    'or set CKAN_HTTP_ALLOW_ALL=true to explicitly run without restriction (NOT recommended when network-exposed).'
  );
}

export interface MakeCkanRequestOptions {
  cache?: boolean;
  rateLimit?: boolean;
  /** Send the params as a JSON body. For portals that lose a parameter on GET. */
  post?: boolean;
}

export class CkanApiError extends Error {
  readonly status: number | undefined;
  readonly action: string;
  /** The portal the request went to, as the caller wrote it: lets the hint know its origin. */
  readonly serverUrl: string | undefined;
  /** The reason CKAN itself gave, when the portal answered with a CKAN error body. */
  readonly ckanReason: string | undefined;
  constructor(message: string, status: number | undefined, action: string, serverUrl?: string, ckanReason?: string) {
    super(message);
    this.name = 'CkanApiError';
    this.status = status;
    this.action = action;
    this.serverUrl = serverUrl;
    this.ckanReason = ckanReason;
  }
}

/**
 * A 200 answer that is not a CKAN envelope (no `success` field): an HTML page, a WAF
 * challenge, a site's catch-all route. Usually a wrong `server_url`, not an unsupported
 * action (dati.comune.messina.it answers a SafeLine page on any wrong path).
 */
export class CkanNotApiError extends CkanApiError {
  constructor(message: string, action: string, serverUrl?: string) {
    super(message, undefined, action, serverUrl);
    this.name = 'CkanNotApiError';
  }
}

/**
 * What kind of answer a body is when it is not a CKAN envelope, or null when it is one.
 * Names only the kind, never the content (GHSA-6f9w).
 */
export function describeNonCkanBody(body: unknown): string | null {
  if (body !== null && typeof body === 'object' && 'success' in body) return null;
  if (body === null || body === undefined || body === '') return 'an empty answer';
  if (typeof body === 'string') return /^\s*</.test(body) ? 'an HTML page' : 'a non-JSON answer';
  return 'JSON that is not a CKAN response';
}

/**
 * Rewrites for SQL functions CKAN portals commonly refuse in `datastore_search_sql`
 * (403 "Not authorized to call function X"). Each rewrite was checked on
 * donnees.montreal.ca on 2026-12-10, where the function is refused and the rewrite runs.
 * The allowed list is per portal, so these are likely fixes, not guaranteed ones.
 * `FILTER` is a clause, but CKAN names it as a function.
 */
const SQL_FUNCTION_REWRITES: Record<string, string> = {
  filter: 'Instead of `COUNT(*) FILTER (WHERE cond)` write `COUNT(CASE WHEN cond THEN 1 END)`.',
  nullif: 'Instead of `NULLIF(a, b)` write `CASE WHEN a = b THEN NULL ELSE a END`.',
  coalesce: 'Instead of `COALESCE(a, b)` write `CASE WHEN a IS NULL THEN b ELSE a END`.',
  cast: 'Instead of `CAST(x AS float)` write `x::float`: the `::` operator is not a function call.',
  trim: 'Instead of `TRIM(x)` write `btrim(x)`.',
  extract: 'Instead of `EXTRACT(year FROM d)` write `date_part(\'year\', d)`.',
};

const MAX_CKAN_REASON_LENGTH = 300;
/** Error bodies larger than this are not read: a CKAN error is a few hundred bytes. */
const MAX_ERROR_BODY_BYTES = 64 * 1024;

/**
 * The reason CKAN gives for a failed action: `error.message`, or for a validation error
 * (which has none) its fields, `query: column "x" does not exist`. One line, capped,
 * with a notice of how many characters were omitted.
 *
 * Only a CKAN error body counts — an object with `success: false` and an `error` — so a
 * firewall page or any other upstream content is never echoed (GHSA-6f9w).
 */
export function extractCkanErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const { success, error } = body as { success?: unknown; error?: unknown };
  if (success !== false || error === undefined || error === null) return null;

  let text: string;
  if (typeof error === 'string') {
    text = error;
  } else if (typeof error === 'object') {
    const fields = error as Record<string, unknown>;
    if (typeof fields.message === 'string') {
      text = fields.message;
    } else {
      text = Object.entries(fields)
        .filter(([key]) => key !== '__type')
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join('; ') : typeof value === 'string' ? value : JSON.stringify(value)}`)
        .join('; ');
    }
  } else {
    return null;
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.length <= MAX_CKAN_REASON_LENGTH) return text;
  // Say what was cut: the full reason is only in the portal's own API answer.
  return `${text.slice(0, MAX_CKAN_REASON_LENGTH)}… [${text.length - MAX_CKAN_REASON_LENGTH} more characters from the portal omitted]`;
}

/** Standard phrases for the statuses a portal or endpoint can answer with (RFC 9110, RFC 6585, RFC 7725). */
const HTTP_STATUS_PHRASES: Record<number, string> = {
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  407: "Proxy Authentication Required",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  511: "Network Authentication Required",
};

/**
 * The standard phrase for a status, for error messages. `statusText` is never quoted: over
 * HTTP/1.1 it is free text of any length, chosen by the server that answers.
 */
export function httpStatusPhrase(status: number): string {
  return HTTP_STATUS_PHRASES[status] ?? "Unknown error";
}

/** Build the error for a non-2xx answer, quoting CKAN's own reason when it gave one. */
function httpError(status: number, body: unknown, action: string, serverUrl: string): CkanApiError | CkanTransportError {
  // Cloudflare answers these itself when it cannot reach the origin, so `fetch` does not
  // throw and the status text is empty or "<none>" (#560). The portal was never reached.
  if ((status >= 520 && status <= 527) || status === 530) {
    return new CkanTransportError(`Network error: Cloudflare could not reach the portal (HTTP ${status})`, serverUrl);
  }
  // CKAN answers an unknown action with a bare JSON string, translated up to the colon. Only
  // the fact is kept and the name is ours: an arbitrary body is never reflected (GHSA-6f9w).
  const reason = extractCkanErrorMessage(body)
    ?? (typeof body === 'string' && body.endsWith(`Action name not known: ${action}`) ? `Action name not known: ${action}` : undefined);
  return new CkanApiError(`CKAN API error (${status}): ${reason ?? httpStatusPhrase(status)}`, status, action, serverUrl, reason);
}

/**
 * A request that never reached CKAN: DNS, socket, or our own 30s timeout.
 *
 * Deliberately not a `CkanApiError`: nothing answered, so there is no status and no
 * upstream message to quote. `formatCkanError` still turns it into a hint, because
 * "Request timeout connecting to X" alone does not tell an LLM whether to retry.
 */
export class CkanTransportError extends Error {
  /** The portal the request went to, as the caller wrote it. */
  readonly serverUrl: string | undefined;

  constructor(message: string, serverUrl?: string) {
    super(message);
    this.name = 'CkanTransportError';
    this.serverUrl = serverUrl;
  }
}

/**
 * The SSRF guards surface inside an `AxiosError` in two shapes: directly in `cause`
 * (connection-time `lookup` refusals) or one level deeper, under axios' own
 * `ERR_FR_REDIRECTION_FAILURE` wrap of the `beforeRedirect` throw (redirect hops).
 * Return the guard error, or null when the failure came from the network itself.
 */
function unwrapSsrfGuardError(axiosError: AxiosError): SsrfGuardError | null {
  if (axiosError.cause instanceof SsrfGuardError) return axiosError.cause;
  const redirected = (axiosError.cause as { cause?: unknown } | null | undefined)?.cause;
  return redirected instanceof SsrfGuardError ? redirected : null;
}

export function formatCkanError(error: unknown, _toolName: string): string {
  if (error instanceof CkanTransportError) {
    const migration = error.serverUrl ? getPortalMigration(error.serverUrl) : null;
    if (migration) {
      return `${error.message}\n→ ${migration.notice} See ${migration.docs_url}`;
    }
    // The request never arrived, so retrying is the first thing to try and the
    // status tool is how the caller finds out whether the portal is up at all. Its
    // own answer can be served from the cache for an hour (see `getTtlForAction`),
    // which is a deliberate TTL rather than an oversight, so the hint says so
    // instead of promising a live check.
    return `${error.message}\n→ Portal unreachable. Retry later, or call \`ckan_status_show\` to check portal health (its answer can come from the cache for up to an hour).`;
  }
  if (!(error instanceof CkanApiError)) {
    return error instanceof Error ? error.message : String(error);
  }
  const { status, action, message, serverUrl } = error;

  // A portal that left CKAN answers every CKAN request the same way — catalog.data.gov
  // returns a bare 404 — so no status-based hint can be right for it. Say what happened
  // and where the data went, whatever the status.
  const migration = serverUrl ? getPortalMigration(serverUrl) : null;
  if (migration) {
    return `${message}\n→ ${migration.notice} See ${migration.docs_url}`;
  }

  // SQL access is optional in CKAN and many portals disable it, answering 404 or 400 on
  // the endpoint itself. The resource_id is usually fine, so pointing at
  // `ckan_package_show` sends the caller round a loop that ends on the same answer.
  const noSqlEndpoint = '→ This portal does not expose the SQL endpoint (optional in CKAN, often disabled). Use `ckan_datastore_search` with `filters`/`sort` instead; the resource_id is probably fine.';
  const actionUnknown = error.ckanReason === `Action name not known: ${action}`;

  let hint = '';
  if (error instanceof CkanNotApiError) {
    hint = '→ Check `server_url` against the portal\'s API documentation. The CKAN API may be under a different path, or the portal may use another platform or block automated clients.';
  } else if (status === 404) {
    if (action === 'datastore_search_sql') {
      hint = noSqlEndpoint;
    } else if (action.startsWith('datastore_search')) {
      hint = '→ Get a valid resource_id first: call `ckan_package_show` on a dataset, then pick a resource where `datastore_active` is true.';
    } else if (action === 'package_search') {
      // A catalogue search, not a lookup by ID: a 404 means the endpoint wasn't found at
      // this address, not that a dataset is missing (and not proof the portal isn't CKAN).
      hint = '→ The CKAN search endpoint was not found at this address. Check `server_url` against the portal\'s API documentation. The CKAN API may be under a different path, or the portal may use another platform.';
    } else if (action === 'package_show') {
      hint = '→ Use `ckan_package_search` to find a valid dataset name or ID.';
    } else if (action === 'organization_show') {
      hint = '→ Use `ckan_organization_list` or `ckan_organization_search` to discover valid organization names.';
    } else if (action === 'group_show') {
      hint = '→ Use `ckan_group_list` or `ckan_group_search` to discover valid group names.';
    }
  } else if (status === 400 && actionUnknown && action === 'datastore_search_sql') {
    hint = noSqlEndpoint;
  } else if (status === 400 && actionUnknown && action === 'datastore_search') {
    hint = '→ This portal has no DataStore, so its tables cannot be queried here. Download the resource through its URL instead (`ckan_package_show` lists them).';
  } else if (status === 400) {
    if (action === 'datastore_search_sql') {
      hint = '→ Invalid SQL syntax or unknown column — check column names with `ckan_datastore_search` before writing SQL.';
    } else if (action.startsWith('datastore_search')) {
      hint = '→ Bad request — likely an invalid field name or filter syntax; check column names with a `SELECT *` query first.';
    }
  } else if (status === 403) {
    if (!error.ckanReason) {
      // No CKAN body: a firewall or bot-protection page (data.forest.go.th answers
      // "Just a moment...", gudang.lokadata.id "Permintaan Ditolak") refused the client.
      hint = '→ The portal\'s firewall or bot protection refused the request (no CKAN answer). It is not a parameter problem and retrying will not help; the portal may be usable only from a browser.';
    } else if (action === 'datastore_search_sql') {
      // CKAN allows a fixed list of SQL functions and no system tables.
      const refused = /call function (\w+)/i.exec(error.ckanReason)?.[1]?.toLowerCase();
      // Own keys only: a name such as `constructor` would read an inherited property.
      const rewrite = refused && Object.hasOwn(SQL_FUNCTION_REWRITES, refused) ? SQL_FUNCTION_REWRITES[refused] : undefined;
      hint = '→ This SQL uses something not permitted on this portal (CKAN accepts a limited list of functions and no system tables such as information_schema). ' +
        (rewrite
          ? `${rewrite} `
          : 'Rewrite the query without it, or use `ckan_datastore_search`. For a type conversion write `"col"::float` instead of `CAST(...)`. ') +
        'Test one query before sending several: they fail the same way.';
    } else if (action === 'package_show') {
      hint = '→ This dataset is not public on this portal: retrying will not help. If the id comes from another portal, read it there.';
    }
  } else if (status === 429) {
    hint = '→ The portal is limiting requests. Wait before retrying, then send calls one at a time, not in parallel.';
  } else if (status === 409 && action === 'datastore_search_sql' && /UndefinedColumn|column "[^"]*" does not exist|SyntaxError|syntax error/i.test(error.ckanReason ?? '')) {
    // Most of these are unquoted column names: PostgreSQL lowercases `Comune` to `comune`
    // and splits `Luogo di nascita` at the spaces (Worker telemetry, 2026-11-19).
    hint = '→ Column names with capital letters, spaces or accents must be in double quotes: `SELECT "Comune", "Luogo di nascita" FROM "<resource_id>"`. Without quotes PostgreSQL lowercases them (`Comune` becomes `comune`) or breaks at the spaces. Get the exact names with `ckan_datastore_search` and `limit: 0`.';
    // An alias without AS on a PostgreSQL keyword gives the same syntax error as an unquoted column.
    if (/SyntaxError|syntax error/i.test(error.ckanReason ?? '')) {
      hint += ' Write aliases with `AS` (`COUNT(*) AS n`): without it, words such as `rows` or `names` are a syntax error.';
    }
  } else if (status === 409 && action === 'datastore_search_sql') {
    hint = '→ The portal rejected the SQL (reason above). Check table and column names with `ckan_datastore_search` (limit 1), then fix the query.';
  } else if (status === 409 && action === 'datastore_search' && /full text search is not supported/i.test(error.ckanReason ?? '')) {
    // ckanext-canada (open.canada.ca) refuses a plain-string q on tables over its row limit;
    // a column-scoped q is not affected.
    // The SQL action is optional in CKAN and off by default; this answer doesn't say whether
    // the portal has it (open.canada.ca doesn't), so SQL is offered only as a maybe.
    hint = '→ This portal refuses full-text search over the whole table on large tables. Search one column with `q: {"column":"word"}`. Use `limit: 0` to find column names, or `filters` for exact matches. If the portal exposes `ckan_datastore_search_sql`, you can also use `WHERE "column" ILIKE \'%word%\'`.';
  } else if (status === 409 || status === 422) {
    hint = '→ Portal rejected the request — parameters may conflict; simplify filters and retry.';
  } else if (status === 503 || status === 502 || status === 504) {
    hint = '→ Portal temporarily unavailable — retry in a few seconds, or call `ckan_status_show` to check portal health (cached up to an hour).';
  } else if (status === 500) {
    hint = '→ Portal internal error — try a different portal or retry later, and call `ckan_status_show` to check portal health (cached up to an hour).';
  } else if (status === undefined) {
    hint = '→ The portal may not support this action, or the endpoint is unavailable.';
  }
  return hint ? `${message}\n${hint}` : message;
}

type AuditLogLevel = 'full' | 'minimal' | 'off';

/**
 * `CKAN_AUDIT_LOG`, read on every call: `full` (default), `minimal` (no `q`, `fq`,
 * `sql` or `id`, which can carry what the user typed) or `off`. Any other value is `full`.
 */
function ckanAuditLog(): AuditLogLevel {
  const raw = typeof process !== 'undefined' ? (process.env.CKAN_AUDIT_LOG ?? '') : '';
  const level = raw.trim().toLowerCase();
  return level === 'minimal' || level === 'off' ? level : 'full';
}

/**
 * The server URL as `minimal` logs it: origin plus path, without the userinfo, query or
 * fragment a caller can put in `server_url`. `validateServerUrl` has parsed it already.
 */
function auditServerUrl(serverUrl: string): string {
  try {
    const url = new URL(serverUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

function auditLog(serverUrl: string, action: string, params: Record<string, any>, cacheHit: boolean): void {
  if (typeof process === 'undefined' || !(process as { versions?: { node?: string } }).versions?.node) return;
  const level = ckanAuditLog();
  if (level === 'off') return;
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    server: level === 'full' ? serverUrl : auditServerUrl(serverUrl),
    action,
    cache_hit: cacheHit
  };
  if (level === 'full') {
    if (params.q !== undefined)    entry.q    = params.q;
    if (params.fq !== undefined)   entry.fq   = params.fq;
    if (params.sql !== undefined)  entry.sql  = String(params.sql).slice(0, 200);
    if (params.id !== undefined)   entry.id   = params.id;
  }
  if (params.rows !== undefined) entry.rows = params.rows;
  if (params.limit !== undefined) entry.limit = params.limit;
  try { process.stderr.write(JSON.stringify(entry) + '\n'); } catch { /* ignore */ }
}

// Default identity: some WAFs (dati.anticorruzione.it) reject anything but a Chrome UA.
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
// Fallback identity: Anubis challenges any UA naming Mozilla, and lets honest bots through.
const HONEST_USER_AGENT = 'CKAN-MCP-Server/1.0';

/**
 * True when the body is an Anubis proof-of-work challenge page (https://anubis.techaro.lol/)
 * instead of CKAN JSON. No fixed User-Agent satisfies both Anubis and Chrome-only WAFs
 * (issue #7), so `makeCkanRequest` retries once with `HONEST_USER_AGENT` when it sees one.
 */
export function isAnubisChallenge(body: unknown): boolean {
  return typeof body === 'string' && body.includes('anubis_challenge');
}

/**
 * Make HTTP request to CKAN API
 */
export async function makeCkanRequest<T>(
  serverUrl: string,
  action: string,
  params: Record<string, any> = {},
  opts: MakeCkanRequestOptions = {}
): Promise<T> {
  const isNode =
    typeof process !== "undefined" &&
    !!(process as { versions?: { node?: string } }).versions?.node;

  validateServerUrl(serverUrl);
  serverUrl = stripApiPath(serverUrl);

  let resolvedServerUrl = serverUrl;
  try {
    const hostname = new URL(serverUrl).hostname;
    const portalApiUrl = getPortalApiUrlForHostname(hostname);
    if (portalApiUrl) {
      resolvedServerUrl = portalApiUrl;
    }
  } catch {
    // Keep provided URL if parsing fails
  }

  // Normalize server URL
  const baseUrl = resolvedServerUrl.replace(/\/$/, '');
  const apiPath = getPortalApiPath(resolvedServerUrl);
  const url = `${baseUrl}${apiPath}/${action}`;

  const cacheConfig = getCacheConfig();
  const cacheEnabled = cacheConfig.enabled && opts.cache !== false;
  const ttl = getTtlForAction(action, cacheConfig.ttlDefault);
  const cache = cacheEnabled && ttl > 0 ? getCache() : null;
  const cacheKey = cache
    // Kept apart: a caller repeats by POST what the portal answered wrongly to GET.
    ? await buildCacheKey(baseUrl, opts.post ? `POST ${action}` : action, params)
    : "";

  if (cache) {
    const cached = await cache.get(cacheKey);
    if (cached !== undefined) {
      recordCacheLookup(true);
      auditLog(serverUrl, action, params, true);
      return cached as T;
    }
  }
  recordCacheLookup(false);

  const rateLimitConfig = getRateLimitConfig();
  const rateLimitEnabled = rateLimitConfig.enabled && opts.rateLimit !== false;
  const acquireRateToken = async (): Promise<void> => {
    if (rateLimitEnabled) {
      const hostname = new URL(resolvedServerUrl).hostname;
      await getRateLimiter().acquire(hostname);
    }
  };
  await acquireRateToken();

  try {
    // One retry, only for Anubis: see isAnubisChallenge.
    const fetchDecoded = async (honest: boolean): Promise<unknown> => {
      if (isNode) {
        const safeAgents = await getSafeAgents();
        // The host the request is currently on, to tell where each redirect comes from.
        let hopHostname = new URL(url).hostname;
        const config = {
          timeout: 30000,
          responseType: "arraybuffer",
          maxRedirects: 5,
          // Re-validate every redirect hop: Node skips the agent's `lookup` for IP
          // literals, so a public host 302-ing to e.g. 169.254.169.254 would otherwise
          // be followed. Also enforces CKAN_ALLOWED_DOMAINS on redirect targets.
          beforeRedirect: (redirectOptions: Record<string, any>) => {
            assertRedirectKeepsPrivateExemption(hopHostname, redirectOptions.href);
            hopHostname = new URL(redirectOptions.href).hostname;
            validateServerUrl(redirectOptions.href);
          },
          // Never route through HTTP_PROXY/HTTPS_PROXY: a proxy would connect to the
          // target itself, bypassing the SSRF-safe lookup pinned in the agents below.
          proxy: false,
          maxContentLength: MAX_RESPONSE_BYTES,
          maxBodyLength: MAX_RESPONSE_BYTES,
          ...(safeAgents
            ? { httpAgent: safeAgents.httpAgent, httpsAgent: safeAgents.httpsAgent }
            : {}),
          headers: {
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'en-US,en;q=0.9,it;q=0.8',
            'Accept-Encoding': 'gzip, deflate, br',
            Connection: 'keep-alive',
            ...(honest
              ? {}
              : {
                  'Sec-CH-UA': '"Chromium";v="120", "Not?A_Brand";v="24", "Google Chrome";v="120"',
                  'Sec-CH-UA-Mobile': '?0',
                  'Sec-CH-UA-Platform': '"Linux"'
                }),
            'User-Agent': honest ? HONEST_USER_AGENT : BROWSER_USER_AGENT
          }
        } as const;
        const response = opts.post
          ? await axios.post(url, params, config)
          : await axios.get(url, { params, ...config });

        return decodePossiblyCompressed(
          response.data,
          response.headers,
          MAX_DECOMPRESSED_BYTES
        );
      } else {
        const searchParams = new URLSearchParams();
        for (const [key, value] of Object.entries(params)) {
          if (value === undefined || value === null) {
            continue;
          }
          searchParams.set(key, String(value));
        }
        const fetchUrl = !opts.post && searchParams.toString()
          ? `${url}?${searchParams.toString()}`
          : url;
        // The timer runs until the body is read, not just the headers: a portal that
        // sent headers and then stalled kept a Worker call open for 134 s
        // (open.canada.ca, 2026-10-31).
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);
        const timeoutError = () => new CkanTransportError(`Request timeout connecting to ${serverUrl}`, serverUrl);
        try {
          let response: Response;
          try {
            // safeFetch re-validates each redirect hop (same guard as the axios branch)
            response = await safeFetch(fetchUrl, {
              method: opts.post ? "POST" : "GET",
              ...(opts.post ? { body: JSON.stringify(params) } : {}),
              signal: controller.signal,
              headers: {
                Accept: "application/json, text/plain, */*",
                "Accept-Encoding": "identity",
                ...(opts.post ? { "Content-Type": "application/json" } : {}),
                "User-Agent": honest ? HONEST_USER_AGENT : BROWSER_USER_AGENT
              }
            }, { maxHops: 5 });
          } catch (error) {
            // Workers has no axios, so this branch is the only place a fetch failure can be
            // classified: a bare `TypeError` reaches `formatCkanError` and the caller gets
            // no retry guidance. The SSRF guards throw `SsrfGuardError` with their own
            // message, and those keep it.
            if (controller.signal.aborted) throw timeoutError();
            if (error instanceof TypeError) {
              throw new CkanTransportError(`Network error: ${error.message}`, serverUrl);
            }
            throw error;
          }

          if (!response.ok) {
            // The body carries CKAN's reason (`Not authorized to call function NULLIF`);
            // the status text alone never said what to fix. Read it only when small.
            let body: unknown = null;
            const errorLength = Number(response.headers.get("content-length"));
            if (!(Number.isFinite(errorLength) && errorLength > MAX_ERROR_BODY_BYTES)) {
              const text = await readBoundedText(response, MAX_ERROR_BODY_BYTES);
              try {
                if (text !== null) body = JSON.parse(text);
              } catch { /* not JSON: fall back to the status phrase */ }
            }
            throw httpError(response.status, body, action, serverUrl);
          }

          const declaredLength = Number(response.headers.get("content-length"));
          if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
            // Release the body, or the portal keeps the connection open after the refusal.
            await response.body?.cancel().catch(() => undefined);
            throw new CkanApiError(`Response too large (${declaredLength} bytes)`, undefined, action, serverUrl);
          }
          // Counted while reading: without a Content-Length (chunked) the check above
          // cannot fire, and the whole body would be in memory before any check after it.
          let bytes: Uint8Array | null;
          try {
            bytes = response.body ? await readBoundedStream(response.body, MAX_RESPONSE_BYTES) : new Uint8Array(0);
          } catch (error) {
            // Past the headers no guard can fire, so any failure here is the connection:
            // Workers reports a dropped one as a plain `Error("Network connection lost.")`.
            if (controller.signal.aborted) throw timeoutError();
            throw new CkanTransportError(
              `Network error: ${error instanceof Error ? error.message : String(error)}`,
              serverUrl
            );
          }
          if (bytes === null) {
            throw new CkanApiError(`Response too large (over ${MAX_RESPONSE_BYTES} bytes)`, undefined, action, serverUrl);
          }
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          const headers: Record<string, string> = {};
          response.headers.forEach((headerValue, headerKey) => {
            headers[headerKey] = headerValue;
          });
          return decodePossiblyCompressed(buffer, headers, MAX_DECOMPRESSED_BYTES);
        } finally {
          clearTimeout(timeoutId);
        }
      }
    };

    let decodedData = await fetchDecoded(false);
    if (isAnubisChallenge(decodedData)) {
      // The retry is a second upstream request: it pays its own rate token.
      await acquireRateToken();
      decodedData = await fetchDecoded(true);
    }

    if (decodedData && (decodedData as { success?: boolean }).success === true) {
      const result = (decodedData as { result: T }).result;
      if (cache) {
        try {
          const serialized = JSON.stringify(result);
          if (serialized.length <= cacheConfig.maxEntryBytes) {
            await cache.set(cacheKey, result, ttl);
          }
        } catch {
          // Non-serializable payload: skip caching silently.
        }
      }
      auditLog(serverUrl, action, params, false);
      return result;
    } else {
      // Do NOT reflect the full upstream body to the caller: if the server was
      // pointed/redirected at a non-CKAN host it could carry internal detail,
      // turning blind SSRF into a return-value channel (GHSA-6f9w). Log it
      // server-side only (truncated) and return a generic, action-scoped error.
      // The body can echo the request parameters, so `CKAN_AUDIT_LOG=minimal` keeps
      // only the action and `off` writes nothing.
      try {
        const level = ckanAuditLog();
        if (typeof process !== "undefined" && level !== "off") {
          const detail = level === "full" ? `: ${JSON.stringify(decodedData).slice(0, 500)}` : "";
          process.stderr.write(`[ckan] success=false action=${action}${detail}\n`);
        }
      } catch { /* ignore logging failures */ }
      const notCkan = describeNonCkanBody(decodedData);
      if (notCkan) {
        throw new CkanNotApiError(
          `The address answered with ${notCkan}, not a CKAN API response, for action "${action}".`,
          action,
          serverUrl
        );
      }
      throw new CkanApiError(
        `CKAN API returned success=false for action "${action}".`,
        undefined,
        action,
        serverUrl
      );
    }
  } catch (error) {
    if (error instanceof CkanApiError) throw error;
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError;
      const guardError = unwrapSsrfGuardError(axiosError);
      if (guardError) throw guardError;
      // The SSRF guards refuse before any connection; axios surfaces the refusal
      // directly in `cause` (connection-time `lookup`) or one level deeper, under
      // its ERR_FR_REDIRECTION_FAILURE wrap of the `beforeRedirect` throw. The
      // guard's verdict must keep its own message — wrapping it in the
      // "Portal unreachable. Retry later" hint would tell the LLM to retry a
      // destination that will never pass, which the fetch branch already avoids.
      if (axiosError.response) {
        // With `responseType: "arraybuffer"` the error body is bytes, possibly compressed:
        // read as an object it never had an `error`, and every 4xx said "Unknown error".
        const { status, data, headers } = axiosError.response;
        let body: unknown = null;
        try {
          body = await decodePossiblyCompressed(data, headers as Record<string, unknown>, MAX_DECOMPRESSED_BYTES);
        } catch { /* undecodable body: fall back to the status phrase */ }
        throw httpError(status, body, action, serverUrl);
      } else if (axiosError.code === 'ECONNABORTED') {
        throw new CkanTransportError(`Request timeout connecting to ${serverUrl}`, serverUrl);
      } else if (axiosError.code === 'ENOTFOUND') {
        throw new CkanTransportError(`Server not found: ${serverUrl}`, serverUrl);
      } else {
        throw new CkanTransportError(`Network error: ${axiosError.message}`, serverUrl);
      }
    }
    throw error;
  }
}
