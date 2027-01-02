/**
 * CKAN DataStore tools
 */

import { z } from "zod";
import { ResponseFormat, ResponseFormatSchema, CkanField } from "../types.js";
import { makeCkanRequest, formatCkanError, CkanApiError } from "../utils/http.js";
import { truncateText, truncateJson, addDemoFooter, formatError, jsonToolResult, sanitizeInline, safeUrlText, EMPTY_RESULT_NOTE } from "../utils/formatting.js";
import { getDatastoreDumpUrl } from "../utils/portal-config.js";
import { extractSourcePortal } from "../utils/url-generator.js";
import { cleanText } from "../utils/scheming.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const MAX_TABLE_COLUMNS = 8;

/**
 * CKAN internal columns. `_full_text` is only returned by `datastore_search_sql`
 * on `SELECT *`: it repeats the whole row as one concatenated string, so it
 * carries no new information and must not take up a table slot.
 */
const INTERNAL_FIELDS = ['_id', '_full_text'];
const isInternalField = (id: string) => INTERNAL_FIELDS.includes(id);

const MAX_LISTED_OMITTED_COLUMNS = 15;

/**
 * Warn when the record table shows only a subset of the columns, so the model
 * does not read a truncated table as the full set of available columns.
 */
function formatOmittedColumnsNote(allFields: string[], hint: string): string {
  if (allFields.length <= MAX_TABLE_COLUMNS) return '';
  const omitted = allFields.slice(MAX_TABLE_COLUMNS);
  const listed = omitted.slice(0, MAX_LISTED_OMITTED_COLUMNS).map(sanitizeInline).join(', ');
  const rest = omitted.length > MAX_LISTED_OMITTED_COLUMNS
    ? ` and ${omitted.length - MAX_LISTED_OMITTED_COLUMNS} more`
    : '';
  return `\n> **Note**: the table above shows only the first ${MAX_TABLE_COLUMNS} of ${allFields.length} columns. Columns not shown: ${listed}${rest}. They do hold values — ${hint}\n`;
}

/** Whether the table has matching rows past the ones the portal returned. */
function hasMoreRows(result: { records?: unknown[]; total?: number }, offset: number): boolean {
  return (result.total ?? 0) > offset + (result.records?.length ?? 0);
}

export function formatDatastoreSearchMarkdown(
  result: { fields?: { id: string; type: string }[]; records?: Record<string, unknown>[]; total?: number },
  serverUrl: string,
  resourceId: string,
  offset: number,
  limit: number
): string {
  let markdown = `# DataStore Query Results\n\n`;
  markdown += `**Server**: ${serverUrl}\n`;
  markdown += `**Resource ID**: \`${resourceId}\`\n`;
  markdown += `**Total Records**: ${result.total || 0}\n`;
  markdown += `**Returned**: ${result.records ? result.records.length : 0} records\n`;
  if (hasMoreRows(result, offset)) {
    // Up here, not next to the paging hint: the character limit cuts the end of the text.
    markdown += `**Whole table as CSV**: ${safeUrlText(getDatastoreDumpUrl(serverUrl, resourceId))} (all rows, without the filters of this call; not checked: if it does not return CSV, page with \`offset\`)\n`;
  }
  markdown += '\n';

  const declaredFields = (result.fields || []).filter((f: CkanField) => f.id !== '_full_text');
  if (declaredFields.length > 0) {
    markdown += `## Fields\n\n`;
    markdown += declaredFields.map((f: CkanField) => `- **${sanitizeInline(f.id)}** (${sanitizeInline(f.type)})`).join('\n') + '\n\n';
  }

  if (result.records && result.records.length > 0) {
    markdown += `## Records\n\n`;
    const fields = result.fields ? result.fields.map((f: CkanField) => f.id).filter(id => !isInternalField(id)) : [];
    const displayFields = fields.slice(0, MAX_TABLE_COLUMNS);
    markdown += `| ${displayFields.map(sanitizeInline).join(' | ')} |\n`;
    markdown += `| ${displayFields.map(() => '---').join(' | ')} |\n`;
    for (const record of result.records.slice(0, 50)) {
      const values = displayFields.map(field => {
        const val = record[field];
        if (val === null || val === undefined) return '-';
        // Clip first, escape second: escaping after the cut can slice a `\|` in half.
        const raw = String(val);
        return sanitizeInline(raw.length > 80 ? raw.substring(0, 77) + '...' : raw);
      });
      markdown += `| ${values.join(' | ')} |\n`;
    }
    markdown += formatOmittedColumnsNote(fields, 'use the `fields` parameter to select them, or `response_format: "json"` to get every column.');
    if (result.records.length > 50) {
      markdown += `\n... and ${result.records.length - 50} more records\n`;
    }
    markdown += '\n';
  } else if (result.total) {
    markdown += `No rows returned by this call: ${result.total} match.\n\n`;
  } else {
    markdown += 'No records found.\n';
    markdown += `\n> **Note**: ${EMPTY_RESULT_NOTE}\n`;
  }

  if (hasMoreRows(result, offset)) {
    const nextOffset = offset + limit;
    markdown += `**More results available**: Use \`offset: ${nextOffset}\` for next page.\n`;
  }

  return markdown;
}

/** SQL results have no total: with `LIMIT 0` (column discovery) or an OFFSET, no rows does not mean no data. */
const sqlMayHideRows = (sql: string) => /\blimit\s+0\b|\boffset\s+[1-9]/i.test(sql);

export function formatDatastoreSqlMarkdown(
  result: { fields?: { id: string; type: string }[]; records?: Record<string, unknown>[] },
  serverUrl: string,
  sql: string
): string {
  const records = result.records || [];
  const fieldIds = (result.fields?.map((field: CkanField) => field.id) || Object.keys(records[0] || {})).filter(id => !isInternalField(id));

  let markdown = `# DataStore SQL Results\n\n`;
  markdown += `**Server**: ${serverUrl}\n`;
  markdown += `**SQL**: \`${sql}\`\n`;
  markdown += `**Returned**: ${records.length} records\n\n`;

  const declaredFields = (result.fields || []).filter((field: CkanField) => field.id !== '_full_text');
  if (declaredFields.length > 0) {
    markdown += `## Fields\n\n`;
    markdown += declaredFields.map((field: CkanField) => `- **${sanitizeInline(field.id)}** (${sanitizeInline(field.type)})`).join('\n') + '\n\n';
  }

  if (records.length > 0 && fieldIds.length > 0) {
    markdown += `## Records\n\n`;
    const displayFields = fieldIds.slice(0, MAX_TABLE_COLUMNS);
    markdown += `| ${displayFields.map(sanitizeInline).join(' | ')} |\n`;
    markdown += `| ${displayFields.map(() => '---').join(' | ')} |\n`;
    for (const record of records.slice(0, 50)) {
      const values = displayFields.map((field) => {
        const value = record[field];
        if (value === null || value === undefined) return '-';
        // Clip first, escape second: escaping after the cut can slice a `\|` in half.
        const raw = String(value);
        return sanitizeInline(raw.length > 80 ? raw.substring(0, 77) + '...' : raw);
      });
      markdown += `| ${values.join(' | ')} |\n`;
    }
    markdown += formatOmittedColumnsNote(fieldIds, 'name them explicitly in the SELECT clause, or use `response_format: "json"` to get every column.');
    if (records.length > 50) {
      markdown += `\n... and ${records.length - 50} more records\n`;
    }
    markdown += '\n';
  } else {
    markdown += 'No records returned by the SQL query.\n';
    markdown += sqlMayHideRows(sql)
      ? '\nThe query has `LIMIT 0` or an `OFFSET`: no rows here does not mean that the table is empty.\n'
      : `\n> **Note**: ${EMPTY_RESULT_NOTE}\n`;
  }

  return markdown;
}

/**
 * Compact datastore result: filter CKAN internal columns from fields and records.
 */
export function compactDatastoreResult(result: any): object {
  const fields = (result.fields || []).filter((f: CkanField) => !isInternalField(f.id));
  const records = (result.records || []).map((record: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => !isInternalField(key)))
  );
  return {
    resource_id: result.resource_id || null,
    fields,
    records,
    total: result.total ?? 0
  };
}

/**
 * Some portals lose the `sql` parameter on GET: donnees.montreal.ca answers 409
 * `sql: Valeur manquante` to any query and runs the same one sent by POST. SQL errors come
 * under `query:`, so a reason under `sql:` is about the parameter, not the query.
 * A query too long for a URL gets 414 on GET and runs the same way.
 */
async function runDatastoreSql(serverUrl: string, sql: string): Promise<any> {
  try {
    return await makeCkanRequest<any>(serverUrl, "datastore_search_sql", { sql });
  } catch (error) {
    const lostOnGet = error instanceof CkanApiError &&
      (error.status === 414 || (error.status === 409 && error.ckanReason?.startsWith("sql:")));
    if (lostOnGet) {
      return await makeCkanRequest<any>(serverUrl, "datastore_search_sql", { sql }, { post: true });
    }
    throw error;
  }
}

const tsQuote = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

/**
 * A token as tsquery terms: inside quotes no character is syntax, but the words are required
 * to be adjacent. Right for a phrase, not for `alpha,beta`, which plain text reads as two
 * words: split where PostgreSQL does, and keep whole what it keeps whole (`3.14`, an email, a URL).
 */
function tsTerms(token: string): string[] {
  if (token.startsWith('"')) return /[\p{L}\p{N}]/u.test(token) ? [tsQuote(token.slice(1, -1))] : [];
  const words = /@|:\/\//.test(token) ? [token] : token.split(/[^\p{L}\p{M}\p{N}.\/-]+/u);
  return words.filter((word) => /[\p{L}\p{N}]/u.test(word)).map(tsQuote);
}

/**
 * `gara appalto OR concorso` -> `('gara' & 'appalto') | 'concorso'`, or null when the text
 * has a structure that is not a plain list of words and AND/OR.
 */
function toTsQuery(text: string): string | null {
  if (/[()]/.test(text) || (text.match(/"/g) ?? []).length % 2) return null;
  const tokens: string[] = text.match(/"[^"]*"|[^\s"]+/g) ?? [];
  if (tokens.includes("NOT")) return null;
  const alternatives: string[][] = [[]];
  for (const token of tokens) {
    if (token === "OR") alternatives.push([]);
    else if (token !== "AND") alternatives.at(-1)!.push(...tsTerms(token));
  }
  if (alternatives.some((a) => a.length === 0)) return null;
  const several = alternatives.length > 1;
  return alternatives.map((a) => (several && a.length > 1 ? `(${a.join(" & ")})` : a.join(" & "))).join(" | ");
}

/**
 * The `q` to send. CKAN reads it as plain text, where OR is one more word and every word is
 * required: on openga.giustizia-amministrativa.it `appalto` has 54 rows, `concorso` 1460,
 * `appalto OR concorso` 0 (2027-01-02). With an uppercase OR the text goes as a PostgreSQL
 * tsquery (`plain: false`), 1514 rows; anything else is sent as written.
 */
function buildTextQuery(q: string | Record<string, string>): { q: string; plain?: false } {
  const texts = typeof q === "string" ? [q] : Object.values(q);
  const asWritten = { q: typeof q === "string" ? q : JSON.stringify(q) };
  if (!texts.some((text) => /(^|\s)OR(\s|$)/.test(text))) return asWritten;

  const converted = texts.map(toTsQuery);
  if (converted.includes(null)) return asWritten;
  if (typeof q === "string") return { q: converted[0]!, plain: false };
  return { q: JSON.stringify(Object.fromEntries(Object.keys(q).map((column, i) => [column, converted[i]]))), plain: false };
}

/**
 * CKAN repeats in its answer the `filters` it applied. donnees.montreal.ca loses them on
 * GET and answers with the whole table, as if it were the filtered result; the same query
 * by POST works. Checked on 2026-12-24: 14 of 15 portals apply and repeat them on GET.
 */
async function runDatastoreSearch(serverUrl: string, apiParams: Record<string, any>, filtered: boolean): Promise<any> {
  const lost = (result: any) => filtered && !result?.filters;
  let result = await makeCkanRequest<any>(serverUrl, "datastore_search", apiParams);
  if (lost(result)) {
    result = await makeCkanRequest<any>(serverUrl, "datastore_search", apiParams, { post: true });
    if (lost(result)) {
      throw new Error("The portal ignored `filters` and returned unfiltered rows, so they are not shown.\n→ Try `q: {\"column\":\"word\"}`, or a WHERE clause with `ckan_datastore_search_sql` if the portal has it.");
    }
  }
  return result;
}

const MAX_FILE_URL_LENGTH = 2000;

/**
 * The message for a 404 on a resource that exists, or null when the usual one applies.
 * The resource can be a file outside the DataStore, or one the portal marks
 * `datastore_active: true` without having its table (58 of 385 on dati.comune.messina.it,
 * 2026-12-24): there, "pick a resource where `datastore_active` is true" leads nowhere.
 */
async function describeMissingTable(error: unknown, serverUrl: string, resourceId: string): Promise<string | null> {
  // Without a reason of its own the 404 is not CKAN's: the address is wrong, not the resource.
  if (!(error instanceof CkanApiError) || error.status !== 404 || !error.ckanReason) return null;
  let resource: { datastore_active?: unknown; format?: unknown; url?: unknown };
  try {
    resource = await makeCkanRequest(serverUrl, "resource_show", { id: resourceId });
  } catch {
    return null;
  }
  const flag = resource.datastore_active === true ? ", although the portal marks it `datastore_active: true`" : "";
  const format = typeof resource.format === "string" && resource.format ? ` (${sanitizeInline(cleanText(resource.format, 40))})` : "";
  const usable = typeof resource.url === "string" && resource.url.length <= MAX_FILE_URL_LENGTH && /^https?:\/\//i.test(resource.url.trim());
  const file = usable
    ? `File${format}: ${safeUrlText(resource.url)} (link not checked).`
    : "The portal gives no usable file link for it.";
  // A harvested resource keeps its source's flag, not its table. Not probed: the host comes
  // from the portal's data, and `ckan_list_resources` contacts it only on request.
  const source = usable ? extractSourcePortal(resource.url as string, serverUrl) : null;
  const elsewhere = source
    ? ` It comes from another portal, which may have the table: try \`ckan_datastore_search\` with server_url \`${source.portalUrl}\` and resource_id \`${source.resourceId}\`.`
    : "";
  return `${error.message}\n→ The resource exists but has no table in the DataStore${flag}, so it cannot be queried here.${elsewhere} ${file}`;
}

export function registerDatastoreTools(server: McpServer) {
  /**
   * DataStore search
   */
  server.registerTool(
    "ckan_datastore_search",
    {
      title: "Search CKAN DataStore",
      description: `Query data from a CKAN DataStore resource.

The DataStore allows SQL-like queries on tabular data. Not all resources have DataStore enabled.

The response always includes a Fields section listing all available column names and types.
Use limit=0 to discover column names without fetching data — do this before using filters
to avoid guessing column names and getting HTTP 400 errors.

When more rows exist than returned, the response gives the URL of the whole table as CSV
(full_table_csv_url in JSON). If you need all rows, download that file instead of paging:
it ignores the filters of the call.

Returns:
  DataStore records matching query, always including available column names and types

Examples:
  - { server_url: "...", resource_id: "abc-123", limit: 0 }  ← discover columns first
  - { server_url: "...", resource_id: "abc-123", limit: 50 }
  - { server_url: "...", resource_id: "...", filters: { "regione": "Sicilia" } }
  - { server_url: "...", resource_id: "...", sort: "anno desc", limit: 100 }

Typical workflow: ckan_package_search → ckan_package_show (find resource_id with datastore_active=true) → ckan_datastore_search (limit=0 to get columns) → ckan_datastore_search (with filters)`,
      inputSchema: z.object({
        server_url: z.string().url().describe("Base URL of the CKAN server (e.g., https://dati.gov.it/opendata)"),
        resource_id: z.string().min(1).describe("UUID of the DataStore resource (from ckan_package_show resource.id where datastore_active is true)"),
        q: z.union([z.string(), z.record(z.string())]).optional().describe("Full-text search: a string searches all fields; an object { \"column\": \"word\" } searches only that column (accepted by some portals that refuse full-text search on large tables). All words are required; uppercase OR separates alternatives, double quotes make a phrase with it: `gara appalto OR concorso`"),
        filters: z.record(z.any()).optional().describe("Key-value filters for exact matches (e.g., { \"regione\": \"Sicilia\", \"anno\": 2023 })"),
        limit: z.coerce.number().int().min(0).max(32000).optional().default(100).describe("Max rows to return (default 100, max 32000); use 0 to get only column names without data"),
        offset: z.coerce.number().int().min(0).optional().default(0).describe("Pagination offset"),
        fields: z.array(z.string()).optional().describe("Specific field names to return; omit to return all fields"),
        sort: z.string().optional().describe("Sort expression (e.g., 'anno desc', 'nome asc')"),
        distinct: z.boolean().optional().default(false).describe("Return only distinct rows"),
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
        const apiParams: Record<string, any> = {
          resource_id: params.resource_id,
          limit: params.limit,
          offset: params.offset,
          distinct: params.distinct
        };

        if (params.q && Object.keys(params.q).length > 0) Object.assign(apiParams, buildTextQuery(params.q));
        if (params.filters) apiParams.filters = JSON.stringify(params.filters);
        if (params.fields) apiParams.fields = params.fields.join(',');
        if (params.sort) apiParams.sort = params.sort;

        const filtered = Object.keys(params.filters ?? {}).length > 0;
        const result = await runDatastoreSearch(params.server_url, apiParams, filtered);

        if (params.response_format === ResponseFormat.JSON) {
          // `limit: 0` or an offset past the end return no rows of a table that has some.
          const emptyTable = !result.records?.length && !result.total;
          const compact = {
            ...compactDatastoreResult(result),
            ...(hasMoreRows(result, params.offset)
              ? { full_table_csv_url: getDatastoreDumpUrl(params.server_url, params.resource_id) }
              : {}),
            ...(emptyTable ? { _note: EMPTY_RESULT_NOTE } : {})
          };
          return {
            content: [{ type: "text", text: truncateJson(compact) }]
          };
        }

        const markdown = formatDatastoreSearchMarkdown(result, params.server_url, params.resource_id, params.offset, params.limit);
        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(markdown)) }]
        };
      } catch (error) {
        const message = await describeMissingTable(error, params.server_url, params.resource_id)
          ?? formatCkanError(error, "ckan_datastore_search");
        return {
          content: [{ type: "text", text: formatError(message, params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );

  /**
   * DataStore SQL search
   */
  server.registerTool(
    "ckan_datastore_search_sql",
    {
      title: "Search CKAN DataStore with SQL",
      description: `Run SQL queries on a CKAN DataStore resource.

This endpoint is only available on CKAN portals with DataStore enabled and SQL access exposed.
Use it for aggregates, GROUP BY, ranges and expressions; for exact-match filters, sorting and paging
use ckan_datastore_search, which works on more portals.

Each portal allows its own list of SQL functions. Often refused: TRIM, NULLIF, COALESCE, CAST and the
FILTER clause. Safer: btrim(x), CASE WHEN ... END, x::float, COUNT(CASE WHEN cond THEN 1 END).

Returns:
  SQL query results from DataStore

Examples:
  - { server_url: "...", sql: "SELECT * FROM \"abc-123\" LIMIT 10" }
  - { server_url: "...", sql: "SELECT COUNT(*) AS total FROM \"abc-123\"" }

Typical workflow: ckan_package_show (get resource_id) → ckan_datastore_search_sql (run SQL on it)

Security note: SQL queries are forwarded directly to the CKAN DataStore API. The CKAN server enforces its own access controls and read-only permissions. No local database is exposed. Queries are limited to public DataStore resources on the target portal.`,
      inputSchema: z.object({
        server_url: z.string().url().describe("Base URL of the CKAN server (e.g., https://dati.gov.it/opendata)"),
        sql: z.string().min(1).describe("SQL SELECT query; resource_id is the table name, must be double-quoted (e.g., SELECT * FROM \"abc-123\" LIMIT 10). Column names with capitals, spaces or accents must be double-quoted too (SELECT \"Comune\" ...)"),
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
        // CKAN wraps the query in a subquery, where a final `;` is a syntax error.
        const sql = params.sql.replace(/[;\s]+$/, "");
        const result = await runDatastoreSql(params.server_url, sql);

        if (params.response_format === ResponseFormat.JSON) {
          const compact = compactDatastoreResult(result);
          return jsonToolResult(result.records?.length || sqlMayHideRows(sql) ? compact : { ...compact, _note: EMPTY_RESULT_NOTE });
        }

        const markdown = formatDatastoreSqlMarkdown(result, params.server_url, sql);
        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(markdown)) }]
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(formatCkanError(error, "ckan_datastore_search_sql"), params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );
}
