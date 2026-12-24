/**
 * CKAN Package (Dataset) tools
 */

import { z } from "zod";
import { ResponseFormat, ResponseFormatSchema, CkanTag, CkanResource, CkanPackage } from "../types.js";
import { makeCkanRequest, formatCkanError } from "../utils/http.js";
import { localize, joinLanguages, noteLanguages } from "../utils/multilingual.js";
import { recordSearchResults, type AccentRetry } from "../utils/search-telemetry.js";
import { readResourceLicense, licenseStatus } from "../utils/license.js";
import { truncateText, truncateJson, formatDate, formatBytes, addDemoFooter, wrapUntrusted, safeUrlText, formatError, jsonToolResult, sanitizeInline, EMPTY_RESULT_NOTE, UNCHECKED_URLS_NOTE } from "../utils/formatting.js";
import { getDatasetSchema, renderSchemaFields, formatFieldsMarkdown, type RenderedField } from "../utils/scheming.js";
import { getDatasetViewUrl, extractSourcePortal } from "../utils/url-generator.js";
import { resolveSearchQuery, normalizeMatchAll, stripAccents, hasAccents, isPlainMultiTermQuery, buildOrQuery, mayNeedTextWrapping, hasExplicitBooleanOperator } from "../utils/search.js";
import { getPortalHvdConfig, getPortalActionBase, requiresMultilingualNormalization } from "../utils/portal-config.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * Session cache for auto-detected parser mode on unknown portals.
 * Key: normalized server URL. Value: true = needs text:(...) wrapping.
 * Populated by probePortalParser() on first call to an unconfigured portal.
 */
const _portalParserCache = new Map<string, boolean>();

/** Terms safe to drop into a probe query verbatim: no Solr syntax. */
const LITERAL_TERM = /^[\p{L}\p{N}_]+$/u;

/**
 * Pick two terms that actually occur in this catalog, for the parser probe below.
 *
 * They must be single words (a multi-word term would need quoting and change the
 * parse) and neither rare nor saturating: a term matching most of the catalog makes
 * `A OR B` indistinguishable from `A`, which is how the previous probe — hardcoded to
 * "data OR dati" — read dati.comune.milano.it as healthy while `aria OR acqua` there
 * returned 0 against 54 and 33 for the single terms.
 *
 * Tag facets first, since tags are in the catalog's own language; frequent title words
 * as a fallback for portals that expose no tag facets (open.canada.ca) or too few
 * (dati.regione.sicilia.it).
 */
async function pickProbeTerms(serverUrl: string): Promise<[string, string] | null> {
  const facetRes = await makeCkanRequest<any>(serverUrl, 'package_search', {
    q: '*:*',
    rows: 0,
    'facet.field': '["tags"]',
    'facet.limit': 100
  }).catch(() => null);

  const total: number = facetRes?.count ?? 0;
  if (!total) return null;

  const items: Array<{ name?: string; count?: number }> =
    facetRes?.search_facets?.tags?.items ?? [];
  const usable = items
    // Letters, digits and underscore only: a tag like `open-data` or one carrying a
    // colon would be read as Solr syntax and skew the very query that measures the
    // parser. Unescaped is the point — the probe must look like an ordinary search.
    .filter(i => typeof i.name === 'string' && LITERAL_TERM.test(i.name))
    .filter(i => (i.count ?? 0) >= total * 0.005 && (i.count ?? 0) <= total * 0.3)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  if (usable.length >= 2) return [usable[0].name!, usable[1].name!];

  const sampleRes = await makeCkanRequest<any>(serverUrl, 'package_search', {
    q: '*:*',
    rows: 25
  }).catch(() => null);
  const titles: string[] = (sampleRes?.results ?? []).map((r: any) => r?.title ?? '');
  const words = titles.map(t => new Set(t.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(w => w.length > 4)));
  const freq = new Map<string, number>();
  for (const set of words) for (const w of set) freq.set(w, (freq.get(w) ?? 0) + 1);

  const ranked = [...freq.entries()]
    .filter(([w]) => LITERAL_TERM.test(w))
    .sort((a, b) => b[1] - a[1]);
  const first = ranked[0]?.[0];
  if (!first) return null;

  // The second term must not be a synonym of the first: if the two always occur in
  // the same titles, `A OR B` equals `A` even when the portal honours OR, and the
  // probe would cache a false negative. Prefer the most frequent word that appears
  // somewhere the first one does not.
  const independent = ranked
    .slice(1)
    .find(([w]) => words.some(set => set.has(w) && !set.has(first)));
  const second = independent?.[0] ?? ranked[1]?.[0];
  return second ? [first, second] : null;
}

/**
 * Does this portal need `text:(...)` wrapping to honour a boolean query?
 *
 * `package_search` hands a colon-free query to Solr's dismax parser with `q.op=AND`
 * (ckan/lib/search/query.py), and dismax has no boolean syntax: `A OR B` collapses to
 * `A AND B`. A colon takes the query off dismax, which is what the wrapper exploits.
 * That is CKAN's own default, so most portals need it — but not all: on
 * data.stadt-zuerich.ch the catch-all `text` field returns 0 for every query, and
 * wrapping there loses everything.
 *
 * So: an `A OR B` that returns fewer hits than `A` or `B` alone is not being honoured,
 * and the wrapper is the fix only if the wrapped form actually returns more.
 * Four rows=0 counts, cached per portal for the session, negative verdicts included.
 * Callers must only reach here for queries that carry a boolean operator — nothing
 * else is ever wrapped, so nothing else needs to pay for this.
 */
async function probePortalParser(serverUrl: string): Promise<boolean> {
  const key = serverUrl.replace(/\/$/, '').toLowerCase();
  if (_portalParserCache.has(key)) return _portalParserCache.get(key)!;

  const terms = await pickProbeTerms(serverUrl).catch(() => null);
  if (!terms) return false;   // could not measure: do not wrap, and do not remember

  let needsText = false;
  let measured = false;
  {
    const [a, b] = terms;
    const count = async (q: string): Promise<number | null> => {
      const res = await makeCkanRequest<any>(serverUrl, 'package_search', { q, rows: 0 })
        .catch(() => null);
      return typeof res?.count === 'number' ? res.count : null;
    };
    const [ca, cb, cOr, cText] = await Promise.all([
      count(a),
      count(b),
      count(`${a} OR ${b}`),
      count(`text:(${a} OR ${b})`)
    ]);

    if (ca !== null && cb !== null && cOr !== null && cText !== null) {
      const booleanIgnored = cOr < Math.max(ca, cb);
      needsText = booleanIgnored && cText > cOr;
      measured = true;
    }
  }

  // A portal that timed out or errored must not be written off for the whole
  // session: an unmeasured verdict is never cached, so the next boolean query on
  // that portal tries again.
  if (measured) _portalParserCache.set(key, needsText);
  return needsText;
}

type RelevanceWeights = {
  /**
   * Bonus for a dataset the portal itself returned with every query term required
   * (`mm=100%`). Solr matches with its own stemming across `qf`, so this is the one
   * signal the local matcher cannot fake — and the reason the right dataset now leads
   * with a margin instead of tying on Solr's order.
   */
  coverage: number;
  title: number;
  notes: number;
  tags: number;
  organization: number;
  /**
   * Weight for dct:rightsHolder (CKAN field `holder_name`) — the actual owner of the dataset.
   * On federated catalogs (e.g. dati.gov.it), `organization` is the harvesting catalog, NOT the
   * data owner. A query like "datasets from Comune di Lecce" must match `holder_name`, otherwise
   * datasets owned by Lecce but harvested via Regione Puglia score 0 on the owner field.
   */
  holder: number;
  /**
   * Weight for dct:publisher (CKAN field `publisher_name`) — the agent who published the dataset.
   * Often equal to holder, but sometimes a technical role (e.g. "Redazione OD"). Kept separate
   * from `holder` so it can be weighted lower to avoid noise.
   */
  publisher: number;
};

type RelevanceBreakdown = {
  coverage: number;
  title: number;
  notes: number;
  tags: number;
  organization: number;
  holder: number;
  publisher: number;
  total: number;
};

const DEFAULT_RELEVANCE_WEIGHTS: RelevanceWeights = {
  coverage: 4,
  title: 4,
  notes: 2,
  tags: 3,
  organization: 1,
  holder: 4,
  publisher: 2
};

const QUERY_STOPWORDS = new Set([
  // Italian: without these, `defibrillatori Comune di Lecce` scored a full holder
  // match against "Provincia Autonoma di Trento" on the strength of "di" alone.
  "di", "del", "dello", "della", "dei", "degli", "delle",
  // elided forms: `dell'aria` tokenises to `dell` + `aria`
  "dell", "nell", "dall", "sull", "all", "coll", "quell",
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una",
  "e", "ed", "per", "con", "su", "da", "dal", "dalla", "nel", "nella", "al", "alla",
  "che", "non", "come", "dove", "sono",
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "from",
  "as",
  "is",
  "was",
  "are",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "can",
  "this",
  "that",
  "these",
  "those"
]);

/** Solr boolean keywords: all-caps by convention, never a term to score on. */
const SOLR_OPERATORS = new Set(["AND", "OR", "NOT"]);

export const extractQueryTerms = (query: string): string[] => {
  const normalized = query.normalize("NFC");
  const raw = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  // Inside double quotes Solr reads a keyword as a literal, so `"OR"` is a term to
  // score on while a bare `OR` is syntax. Tokenisation has already dropped the quotes,
  // so the quoted tokens are collected first.
  const quoted = new Set<string>();
  // `\"` inside a phrase is a literal quote, not the end of it: `"OR\" AND"` is one phrase.
  for (const m of normalized.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    for (const t of m[1].match(/[\p{L}\p{N}]+/gu) ?? []) quoted.add(t);
  }
  // An all-caps token is an acronym, not an article: the stopword list is there for
  // `defibrillatori Comune di Lecce`, and must not swallow the `UN` of `UN population`
  // on a catalog in another language. Solr's own operators are the exception to the
  // exception — `aria OR acqua` is a query, not a mention of an organisation called OR.
  const terms = raw
    .filter((token) => {
      if (SOLR_OPERATORS.has(token) && !quoted.has(token)) return false;
      const term = token.toLowerCase();
      if (term.length <= 1) return false;
      if (!QUERY_STOPWORDS.has(term)) return true;
      return token.length > 1 && token === token.toUpperCase() && token !== term;
    })
    .map((token) => token.toLowerCase());
  return Array.from(new Set(terms));
};

export const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A term matches a word when they are equal, or when they share a stem: the final
 * vowel stripped from words of five letters or more. `defibrillatori` in the query and
 * `defibrillatore` in a tag were strangers to the old whole-word regex, and the one
 * dataset actually about defibrillators lost its tag score to datasets about patrocini.
 * Whole-word comparison keeps the boundary: `immobilità` still does not match
 * `mobilità`. Accented vowels count, so `qualità` and the slug `qualita` share a stem.
 */
const FINAL_VOWEL = /[aeiouàèéìòù]$/u;
export const stemTerm = (word: string): string =>
  word.length >= 5 ? word.replace(FINAL_VOWEL, "") : word;

const wordsOf = (text: string): string[] =>
  text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const termMatchesWord = (term: string, word: string): boolean =>
  word === term || (term.length >= 5 && word.length >= 5 && stemTerm(word) === stemTerm(term));

export const textMatchesTerms = (text: string | undefined, terms: string[]): boolean =>
  countMatchingTerms(text, terms) > 0;

/** How many of the query's terms this text contains. */
export const countMatchingTerms = (text: string | undefined, terms: string[]): number => {
  if (!text || terms.length === 0) return 0;
  const words = wordsOf(text);
  return terms.filter((term) => words.some((word) => termMatchesWord(term.normalize("NFC"), word))).length;
};

/**
 * Score a field by the share of query terms it carries, not by whether any of them
 * appears. With the all-or-nothing rule a single common word earned the whole field:
 * on `defibrillatori Comune di Lecce`, "Comune di Martina Franca" and "Comune di Lecce"
 * both scored a full holder match, so the catalog's only Lecce dataset could not
 * outrank the others and fell out of the top results.
 */
export const scoreTextField = (text: string | undefined, terms: string[], weight: number): number => {
  const matched = countMatchingTerms(text, terms);
  if (matched === 0) return 0;
  return Math.round((weight * matched / terms.length) * 10) / 10;
};

/**
 * Read a DCAT-AP_IT field (e.g. `holder_name`, `publisher_name`) from a CKAN dataset.
 *
 * On Italian DCAT-AP_IT portals (notably dati.gov.it via ckanext-dcatapit), `package_search`
 * results expose DCAT fields in TWO places that often disagree:
 *
 *   1. Inside `extras[]` as `{ key, value }` pairs → this is the authoritative DCAT-AP_IT
 *      source: `dct:rightsHolder` ends up under `extras[].key === "holder_name"`,
 *      `dct:publisher` under `extras[].key === "publisher_name"`. These are the values the
 *      data publisher set, mapped from the upstream RDF.
 *
 *   2. As root-level fields (`dataset.holder_name`, `dataset.publisher_name`) → on aggregator
 *      catalogs, ckanext-dcatapit "promotes" the organization metadata into these root fields
 *      during harvesting. For datasets harvested via a regional/GAL/Unione catalog, the root
 *      value reflects the HARVESTER, not the data owner. Example on dati.gov.it: dataset
 *      `defibrillatori-esterni` has `extras.holder_name = "Comune di Mesagne"` (correct) but
 *      root `holder_name = "GAL Terra dei Messapi"` (wrong owner — that's the harvester).
 *
 * This helper prefers `extras[]` (DCAT-AP_IT truth) and falls back to the root field only
 * when extras don't carry the key. The fallback is important for non-DCAT-AP_IT CKAN portals
 * (e.g. data.gov, open.canada.ca) where root-level holder/publisher are correct.
 */
export const readDcatExtra = (dataset: CkanPackage, key: "holder_name" | "publisher_name"): string => {
  const extras = Array.isArray(dataset.extras) ? dataset.extras : [];
  for (const e of extras) {
    if (e && typeof e === "object" && (e as { key?: unknown }).key === key) {
      const value = (e as { value?: unknown }).value;
      if (typeof value === "string" && value.length > 0) return value;
    }
  }
  const rootValue = dataset[key];
  return typeof rootValue === "string" ? rootValue : "";
};

export interface TemporalCoverage {
  start: string | null;
  end: string | null;
}

const readExtra = (dataset: CkanPackage, key: string): unknown => {
  const extras = Array.isArray(dataset.extras) ? dataset.extras : [];
  for (const e of extras) {
    if (e && typeof e === "object" && (e as { key?: unknown }).key === key) {
      return (e as { value?: unknown }).value;
    }
  }
  return undefined;
};

const toPeriod = (item: unknown): TemporalCoverage | null => {
  if (!item || typeof item !== "object") return null;
  const { temporal_start, temporal_end } = item as { temporal_start?: unknown; temporal_end?: unknown };
  const start = typeof temporal_start === "string" && temporal_start ? temporal_start : null;
  const end = typeof temporal_end === "string" && temporal_end ? temporal_end : null;
  return start || end ? { start, end } : null;
};

const parseTemporalCoverage = (raw: unknown): TemporalCoverage[] => {
  let value = raw;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return []; }
  }
  const items = Array.isArray(value) ? value : [value];
  return items.map(toPeriod).filter((p): p is TemporalCoverage => p !== null);
};

/**
 * dct:temporal periods as exposed by ckanext-dcat, in the shapes seen on dati.gov.it:
 * root `temporal_coverage` (JSON string or array of {temporal_start, temporal_end}),
 * or the same under extras, or flat extras `temporal_start` / `temporal_end`.
 * Returns every period the portal lists; empty when none.
 */
export const readTemporalCoverage = (dataset: CkanPackage): TemporalCoverage[] => {
  const fromRoot = parseTemporalCoverage(dataset.temporal_coverage);
  if (fromRoot.length > 0) return fromRoot;
  const fromExtra = parseTemporalCoverage(readExtra(dataset, "temporal_coverage"));
  if (fromExtra.length > 0) return fromExtra;
  return parseTemporalCoverage({ temporal_start: readExtra(dataset, "temporal_start"), temporal_end: readExtra(dataset, "temporal_end") });
};

/**
 * True when the period starts on the dataset's issued date and has no end.
 * A factual check, exposed as-is: on dcatapit portals this shape is an export
 * default (dct:temporal emitted with startDate = dct:issued when the publisher
 * left coverage empty), so a third of dati.gov.it datasets with temporal_start
 * carry a publish date rather than a data period. Other portals may mean it.
 */
export const startEqualsIssued = (period: TemporalCoverage, issued: unknown): boolean =>
  period.end === null && typeof issued === "string" && period.start !== null && period.start.slice(0, 10) === issued.slice(0, 10);

export const scoreDatasetRelevance = (
  query: string,
  dataset: CkanPackage,
  weights: RelevanceWeights = DEFAULT_RELEVANCE_WEIGHTS,
  fullCoverage = false
): { total: number; breakdown: RelevanceBreakdown; terms: string[] } => {
  const terms = extractQueryTerms(query);
  const titleText = dataset.title || dataset.name || "";
  const notesText = dataset.notes || "";
  const orgText = dataset.organization?.title || dataset.organization?.name || dataset.owner_org || "";
  const holderText = readDcatExtra(dataset, "holder_name");
  const publisherText = readDcatExtra(dataset, "publisher_name");

  const breakdown = {
    coverage: fullCoverage ? weights.coverage : 0,
    title: scoreTextField(titleText, terms, weights.title),
    notes: scoreTextField(notesText, terms, weights.notes),
    tags: 0,
    organization: scoreTextField(orgText, terms, weights.organization),
    holder: scoreTextField(holderText, terms, weights.holder),
    publisher: scoreTextField(publisherText, terms, weights.publisher),
    total: 0
  };

  if (Array.isArray(dataset.tags) && dataset.tags.length > 0 && terms.length > 0) {
    const tagMatch = dataset.tags.some((tag: CkanTag) => {
      const tagValue = typeof tag === "string" ? tag : tag?.name;
      return textMatchesTerms(tagValue, terms);
    });
    breakdown.tags = tagMatch ? weights.tags : 0;
  }

  // Rounded: the per-field shares are fractions, and summing them raw surfaces
  // binary-float noise in the output — a score printed as 8.299999999999999.
  breakdown.total = Math.round(
    (breakdown.coverage +
      breakdown.title +
      breakdown.notes +
      breakdown.tags +
      breakdown.organization +
      breakdown.holder +
      breakdown.publisher) * 10
  ) / 10;

  return { total: breakdown.total, breakdown, terms };
};

export const parseAccessServices = (resource: CkanResource): Array<Record<string, unknown>> => {
  if (!resource || resource.access_services == null) return [];
  const raw = resource.access_services;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

export const extractServiceEndpoints = (services: Array<Record<string, unknown>>): string[] => {
  const endpoints: string[] = [];
  for (const service of services) {
    const urls = service.endpoint_url;
    if (Array.isArray(urls)) {
      for (const url of urls) {
        if (typeof url === "string" && url.trim().length > 0) endpoints.push(url.trim());
      }
    } else if (typeof urls === "string" && urls.trim().length > 0) {
      endpoints.push(urls.trim());
    }
  }
  return Array.from(new Set(endpoints));
};

export const resolveDownloadUrl = (resource: CkanResource): string | null => {
  if (!resource) return null;
  const downloadUrl = typeof resource.download_url === "string" ? resource.download_url.trim() : "";
  const accessUrl = typeof resource.access_url === "string" ? resource.access_url.trim() : "";
  const url = typeof resource.url === "string" ? resource.url.trim() : "";
  return downloadUrl || accessUrl || url || null;
};

export const enrichPackageShowResult = (result: CkanPackage): CkanPackage => ({
  ...result,
  metadata_harvested_at: result.metadata_modified ?? null,
  resources: Array.isArray(result.resources)
    ? result.resources.map((resource: CkanResource) => {
      const accessServices = parseAccessServices(resource);
      const accessEndpoints = extractServiceEndpoints(accessServices);
      const effectiveDownloadUrl = resolveDownloadUrl(resource);
      if (accessEndpoints.length === 0 && !effectiveDownloadUrl) return resource;
      return {
        ...resource,
        ...(accessEndpoints.length > 0 ? { access_service_endpoints: accessEndpoints } : {}),
        ...(effectiveDownloadUrl ? { effective_download_url: effectiveDownloadUrl } : {})
      };
    })
    : result.resources
});

export const formatPackageShowMarkdown = (result: CkanPackage, serverUrl: string, schemaFields?: RenderedField[]): string => {
  let markdown = `# Dataset: ${sanitizeInline(result.title || result.name)}\n\n`;
  markdown += `**Server**: ${serverUrl}\n`;
  markdown += `**Link**: ${getDatasetViewUrl(serverUrl, result)}\n`;
  markdown += `**Full JSON metadata**: ${getPortalActionBase(serverUrl)}/package_show?id=${encodeURIComponent(result.id)}\n\n`;

  markdown += `## Basic Information\n\n`;
  markdown += `- **ID**: \`${sanitizeInline(result.id)}\`\n`;
  markdown += `- **Name**: \`${sanitizeInline(result.name)}\`\n`;
  if (result.author) markdown += `- **Author**: ${sanitizeInline(result.author)}\n`;
  if (result.author_email) markdown += `- **Author Email**: ${sanitizeInline(result.author_email)}\n`;
  if (result.maintainer) markdown += `- **Maintainer**: ${sanitizeInline(result.maintainer)}\n`;
  if (result.maintainer_email) markdown += `- **Maintainer Email**: ${sanitizeInline(result.maintainer_email)}\n`;
  markdown += `- **License**: ${sanitizeInline(result.license_title || result.license_id || 'Not specified on the dataset')}\n`;
  markdown += `- **State**: ${sanitizeInline(result.state)}\n`;
  markdown += `- **Created**: ${formatDate(result.metadata_created)}\n`;
  if (result.issued) {
    markdown += `- **Issued**: ${formatDate(result.issued)}\n`;
  } else {
    markdown += `- **Issued**: (missing in CKAN; downstream RDF may default to metadata_created, which is a record timestamp)\n`;
  }
  if (result.modified) markdown += `- **Modified (Content)**: ${formatDate(result.modified)}\n`;
  markdown += `- **Metadata Modified (Record)**: ${formatDate(result.metadata_modified)}\n`;

  // DCAT-AP fields returned natively by package_show but not otherwise surfaced.
  // holder/publisher via readDcatExtra (extras override root on aggregators); the rest read root.
  const holderName = readDcatExtra(result, "holder_name");
  if (holderName) markdown += `- **Rights Holder (dct:rightsHolder)**: ${sanitizeInline(holderName)}\n`;
  const publisherName = readDcatExtra(result, "publisher_name");
  if (publisherName) markdown += `- **Publisher (dct:publisher)**: ${sanitizeInline(publisherName)}\n`;
  const dcatField = (key: string): string =>
    typeof result[key] === "string" ? (result[key] as string) : "";
  const frequency = dcatField("frequency");
  if (frequency) markdown += `- **Update Frequency (dct:accrualPeriodicity)**: ${sanitizeInline(frequency)}\n`;
  const language = dcatField("language");
  if (language) markdown += `- **Language (dct:language)**: ${sanitizeInline(language)}\n`;
  const accessRights = dcatField("access_rights");
  if (accessRights) markdown += `- **Access Rights (dct:accessRights)**: ${sanitizeInline(accessRights)}\n`;
  const periods = readTemporalCoverage(result);
  if (periods.length > 0) {
    const spans = periods.map((p) => {
      const span = `${p.start ? formatDate(p.start) : "?"} → ${p.end ? formatDate(p.end) : "open"}`;
      return startEqualsIssued(p, result.issued) ? `${span} (start equals issued, no end)` : span;
    });
    markdown += `- **Temporal Coverage (dct:temporal)**: ${sanitizeInline(spans.join("; "))}\n`;
  }
  markdown += `\n`;
  const { warning: licenseWarning } = licenseStatus(result);
  if (licenseWarning) markdown += `> **Note**: ${licenseWarning}\n\n`;

  if (result.organization) {
    markdown += `## Organization\n\n`;
    markdown += `- **Name**: ${sanitizeInline(result.organization.title || result.organization.name)}\n`;
    markdown += `- **ID**: \`${sanitizeInline(result.organization.id)}\`\n\n`;
  }

  if (result.notes) {
    markdown += `## Description\n\n${wrapUntrusted(result.notes)}\n\n`;
  }

  if (result.tags && result.tags.length > 0) {
    markdown += `## Tags\n\n`;
    markdown += result.tags.map((t: CkanTag) => `- ${sanitizeInline(t.name)}`).join('\n') + '\n\n';
  }

  if (result.groups && result.groups.length > 0) {
    markdown += `## Groups\n\n`;
    for (const group of result.groups) {
      markdown += `- **${sanitizeInline(group.title || group.name)}** (\`${sanitizeInline(group.name)}\`)\n`;
    }
    markdown += '\n';
  }

  if (result.resources && result.resources.length > 0) {
    markdown += `## Resources (${result.resources.length})\n\n`;
    if (result.resources.some((r: CkanResource) => r.url)) markdown += `> **Note**: ${UNCHECKED_URLS_NOTE}\n\n`;
    for (const resource of result.resources) {
      markdown += `### ${sanitizeInline(resource.name || 'Unnamed Resource')}\n\n`;
      markdown += `- **ID**: \`${sanitizeInline(resource.id)}\`\n`;
      markdown += `- **Format**: ${sanitizeInline(resource.format || 'Unknown')}\n`;
      if (resource.description) markdown += `- **Description**:\n\n${wrapUntrusted(resource.description)}\n\n`;
      markdown += `- **URL**: ${safeUrlText(resource.url)}\n`;
      const { license, license_url } = readResourceLicense(resource);
      if (license) markdown += `- **License**: ${sanitizeInline(license)}${license_url ? ` (${sanitizeInline(license_url)})` : ''}\n`;
      const accessServices = parseAccessServices(resource);
      const accessEndpoints = extractServiceEndpoints(accessServices);
      if (accessEndpoints.length > 0) {
        markdown += `- **Access Service Endpoints**: ${accessEndpoints.map(safeUrlText).join(', ')}\n`;
      }
      const effectiveDownloadUrl = resolveDownloadUrl(resource);
      if (effectiveDownloadUrl) {
        markdown += `- **Effective Download URL**: ${safeUrlText(effectiveDownloadUrl)}\n`;
      }
      if (resource.size) {
        const formatBytes = (bytes: number) => {
          if (!bytes || bytes === 0) return '0 B';
          const k = 1024;
          const sizes = ['B', 'KB', 'MB', 'GB'];
          const i = Math.floor(Math.log(bytes) / Math.log(k));
          return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
        };
        markdown += `- **Size**: ${formatBytes(resource.size)}\n`;
      }
      if (resource.mimetype) markdown += `- **MIME Type**: ${sanitizeInline(resource.mimetype)}\n`;
      markdown += `- **Created**: ${formatDate(resource.created)}\n`;
      if (resource.last_modified) markdown += `- **Modified**: ${formatDate(resource.last_modified)}\n`;
      if (resource.datastore_active === true) {
        markdown += `- **DataStore**: ✅ Available\n`;
      } else if (resource.datastore_active === false) {
        markdown += `- **DataStore**: ❌ Not available\n`;
      } else {
        markdown += `- **DataStore**: ❓ Not reported by portal\n`;
      }
      markdown += `- **Full JSON metadata**: ${getPortalActionBase(serverUrl)}/resource_show?id=${encodeURIComponent(resource.id)}\n`;
      markdown += '\n';
    }
  }

  if (schemaFields && schemaFields.length > 0) {
    markdown += `## Fields (from the portal's metadata schema)\n\n`;
    markdown += formatFieldsMarkdown(schemaFields) + '\n';
  }

  if (result.extras && result.extras.length > 0) {
    markdown += `## Extra Fields\n\n`;
    for (const extra of result.extras) {
      markdown += `- **${sanitizeInline(extra.key)}**: ${sanitizeInline(extra.value)}\n`;
    }
    markdown += '\n';
  }

  return markdown;
};

export function resolvePageParams(
  page: number | undefined,
  pageSize: number,
  start: number,
  rows: number
): { effectiveStart: number; effectiveRows: number } {
  if (page !== undefined) {
    return { effectiveStart: (page - 1) * pageSize, effectiveRows: pageSize };
  }
  return { effectiveStart: start, effectiveRows: rows };
}

/**
 * Resolve a single Solr NOW expression to an ISO 8601 datetime string.
 * Handles: NOW, NOW±Nunit, NOW/DAY, NOW/MONTH.
 * Used to convert date math for CKAN extra fields (issued, modified) that
 * are not native Solr fields and do not support NOW syntax.
 */
function resolveNowExpr(nowExpr: string): string {
  const upper = nowExpr.toUpperCase();
  const now = new Date();
  if (upper === 'NOW') return now.toISOString();
  const floorMatch = upper.match(/^NOW\/(DAY|MONTH)$/);
  if (floorMatch) {
    if (floorMatch[1] === 'DAY') now.setUTCHours(0, 0, 0, 0);
    else { now.setUTCDate(1); now.setUTCHours(0, 0, 0, 0); }
    return now.toISOString();
  }
  const arithMatch = upper.match(/^NOW([+-])(\d+)(YEARS?|MONTHS?|DAYS?|HOURS?|MINUTES?|SECONDS?)$/);
  if (arithMatch) {
    const sign = arithMatch[1] === '+' ? 1 : -1;
    const n = parseInt(arithMatch[2]);
    const unit = arithMatch[3].replace(/S$/, '');
    switch (unit) {
      case 'YEAR':   now.setUTCFullYear(now.getUTCFullYear() + sign * n); break;
      case 'MONTH':  now.setUTCMonth(now.getUTCMonth() + sign * n); break;
      case 'DAY':    now.setUTCDate(now.getUTCDate() + sign * n); break;
      case 'HOUR':   now.setUTCHours(now.getUTCHours() + sign * n); break;
      case 'MINUTE': now.setUTCMinutes(now.getUTCMinutes() + sign * n); break;
      case 'SECOND': now.setUTCSeconds(now.getUTCSeconds() + sign * n); break;
    }
    return now.toISOString();
  }
  return nowExpr;
}

/**
 * Convert NOW date math to ISO dates for CKAN extra fields (issued, modified).
 * These fields are not native Solr date fields and do not support NOW syntax.
 * Leaves metadata_modified and metadata_created untouched (they are native Solr fields).
 */
function convertNowForExtraFields(str: string): string {
  return str.replace(
    /\b(issued|modified):\[([^\]]*)\]/gi,
    (_match, field, range) => {
      const converted = range.replace(
        /\bNOW(?:[+-]\d+(?:YEARS?|MONTHS?|DAYS?|HOURS?|MINUTES?|SECONDS?)|\/(?:DAY|MONTH))?\b/gi,
        (now: string) => resolveNowExpr(now)
      );
      return `${field}:[${converted}]`;
    }
  );
}

/**
 * Normalize a package from portals with non-standard field structure (e.g. data.europa.eu).
 * Falls back to translation fields when title/name are null, and handles organization.title
 * as a multilingual object.
 */
function normalizePackage(pkg: CkanPackage): CkanPackage {
  const translation = pkg.translation as Record<string, Record<string, string>> | undefined;

  if (!pkg.title && translation) {
    pkg = { ...pkg, title: translation.en?.title || Object.values(translation)[0]?.title };
  }
  if (!pkg.name) {
    pkg = { ...pkg, name: pkg.id };
  }
  if (pkg.organization?.title && typeof pkg.organization.title === 'object') {
    const titleObj = pkg.organization.title as Record<string, string>;
    pkg = { ...pkg, organization: { ...pkg.organization, title: titleObj.en || Object.values(titleObj)[0] } };
  }
  if (pkg.tags) {
    pkg = { ...pkg, tags: pkg.tags.map((t: CkanTag) => t.name ? t : { ...t, name: t.id || t['display-name'] || '' }) };
  }
  return pkg;
}

/**
 * Compact JSON representation of package_search results.
 * Keeps only essential fields to reduce token usage (~80% reduction).
 *
 * `effective_query` appears only when the server rewrote the caller's query — the
 * markdown format has always shown it, and a JSON caller had no way to tell which
 * query actually ran.
 */
export function compactSearchResult(result: any, serverUrl?: string, effectiveQuery?: string): object {
  return {
    count: result.count,
    ...(effectiveQuery ? { effective_query: effectiveQuery } : {}),
    results: (result.results || []).map((rawPkg: CkanPackage) => {
      const pkg = serverUrl && requiresMultilingualNormalization(serverUrl) ? normalizePackage(rawPkg) : rawPkg;
      return {
      id: pkg.id,
      name: pkg.name,
      title: pkg.title || pkg.name,
      notes: pkg.notes ? pkg.notes.substring(0, 200) + (pkg.notes.length > 200 ? '...' : '') : null,
      organization: pkg.organization?.title || pkg.organization?.name || null,
      tags: (pkg.tags || []).map((t: CkanTag) => t.name),
      num_resources: pkg.num_resources ?? 0,
      metadata_modified: pkg.metadata_modified,
      ...(serverUrl ? { view_url: getDatasetViewUrl(serverUrl, pkg) } : {})
      };
    }),
    ...(result.facets && Object.keys(result.facets).length > 0 ? { facets: result.facets } : {}),
    ...(result.search_facets && Object.keys(result.search_facets).length > 0 ? { search_facets: result.search_facets } : {})
  };
}

/**
 * Compact JSON representation of package_show results.
 * Keeps metadata + slim resources, drops extras/relationships/tracking.
 */
/** Dataset fields every output carries, Markdown and JSON alike. */
const SHOWN_EVERYWHERE = [
  "title", "notes", "organization", "tags", "resources", "state", "license_id", "license_title",
  "metadata_created", "metadata_modified", "issued", "modified", "author", "maintainer"
];

/**
 * Root fields of the dataset that the Markdown or JSON output of this tool already carries,
 * so the schema section does not repeat them. Mirrors `formatPackageShowMarkdown` and
 * `compactPackageShow`; a field they only show under some condition counts only then.
 */
export const shownFieldNames = (result: CkanPackage, format: ResponseFormat): Set<string> => {
  const shown = new Set(SHOWN_EVERYWHERE);
  const hasPeriods = readTemporalCoverage(result).length > 0;
  if (format === ResponseFormat.JSON) {
    for (const key of ["frequency", "language", "publisher_name", "holder_name", "hvd_category", "applicable_legislation"]) shown.add(key);
    if (hasPeriods) shown.add("temporal_coverage");
    return shown;
  }
  for (const key of ["author_email", "maintainer_email", "groups"]) shown.add(key);
  if (readDcatExtra(result, "holder_name")) shown.add("holder_name");
  if (readDcatExtra(result, "publisher_name")) shown.add("publisher_name");
  for (const key of ["frequency", "language", "access_rights"]) if (typeof result[key] === "string" && result[key]) shown.add(key);
  if (hasPeriods) shown.add("temporal_coverage");
  // the "Extra Fields" section lists these by key
  for (const extra of result.extras ?? []) if (extra && typeof extra.key === "string") shown.add(extra.key);
  return shown;
};

export function compactPackageShow(result: CkanPackage, serverUrl?: string): object {
  const { license_declared, warning } = licenseStatus(result);
  const notes = [warning, (result.resources || []).some((r: CkanResource) => r.url) ? UNCHECKED_URLS_NOTE : null].filter(Boolean);
  return {
    id: result.id,
    name: result.name,
    title: result.title || result.name,
    notes: result.notes || null,
    organization: result.organization ? {
      name: result.organization.name,
      title: result.organization.title
    } : null,
    tags: (result.tags || []).map((t: CkanTag) => t.name),
    state: result.state,
    license_title: result.license_title || result.license_id || null,
    license_declared,
    metadata_created: result.metadata_created,
    metadata_modified: result.metadata_modified,
    issued: result.issued || null,
    modified: result.modified || null,
    author: result.author || null,
    maintainer: result.maintainer || null,
    frequency: result.frequency || null,
    language: result.language || null,
    publisher_name: result.publisher_name || null,
    holder_name: result.holder_name || null,
    hvd_category: result.hvd_category || null,
    applicable_legislation: result.applicable_legislation || null,
    temporal_coverage: readTemporalCoverage(result).map((p) => ({ ...p, start_equals_issued: startEqualsIssued(p, result.issued) })),
    resources: (result.resources || []).map((r: CkanResource) => ({
      id: r.id,
      name: r.name || null,
      format: r.format || null,
      url: r.url || null,
      ...readResourceLicense(r),
      size: r.size || null,
      datastore_active: r.datastore_active ?? null,
      created: r.created || null,
      last_modified: r.last_modified || null,
      ...(serverUrl ? { api_json_url: `${getPortalActionBase(serverUrl)}/resource_show?id=${r.id}` } : {})
    })),
    ...(notes.length > 0 ? { _note: notes.join(' ') } : {}),
    ...(serverUrl ? {
      view_url: getDatasetViewUrl(serverUrl, result),
      api_json_url: `${getPortalActionBase(serverUrl)}/package_show?id=${result.id}`
    } : {})
  };
}

export function registerPackageTools(server: McpServer) {
  /**
   * Search for datasets on a CKAN server
   */
  server.registerTool(
    "ckan_package_search",
    {
      title: "Search CKAN Datasets",
      description: `Search for datasets (packages) on a CKAN server using Solr query syntax.

Supports full Solr search capabilities including filters, facets, and sorting.
Use this to discover datasets matching specific criteria.

Note on parser behavior:
Some CKAN portals use a restrictive default query parser that can break long OR queries.
For those portals, this tool may force the query into 'text:(...)' based on per-portal config.
You can override with 'query_parser' to force or disable this behavior per request.

Important - Date field semantics:
  - issued: publisher's content publish date when available (best proxy for "created/published")
  - modified: publisher's content update date when available
  - metadata_created: CKAN record creation timestamp (publish time on source portals,
    harvest time on aggregators; fallback for "created" if issued missing)
  - metadata_modified: CKAN record update timestamp (publish time on source portals,
    harvest time on aggregators; use for "updated/modified in last X")

Natural language mapping (important for tool callers):
  - "created"/"published" -> prefer issued; fallback to metadata_created
  - "updated"/"modified" -> prefer modified; fallback to metadata_modified
  - For "recent in last X", consider using content_recent (issued with metadata_created fallback)

Content-recent helper:
  - content_recent: if true, rewrites the query to use issued with a fallback to
    metadata_created when issued is missing.
  - content_recent_days: window for content_recent (default 30 days).

Args:
  - server_url (string): Base URL of CKAN server (e.g., "https://dati.gov.it/opendata")
  - q (string): Search query using Solr syntax (default: "*:*" for all)
  - fq (string): Filter query (e.g., "organization:comune-palermo")
    IMPORTANT — Solr fq syntax rules:
    1. OR inside a single field: use field:(val1 OR val2), NOT field:val1 OR field:val2.
       Wrong: fq=type:"A" OR type:"B"  → silently ignored, returns entire catalog.
       Right:  fq=type:("A" OR "B")
    2. CKAN extras fields are indexed as extras_fieldname, not fieldname.
       e.g. to filter on extra field "hvd_category" use fq=extras_hvd_category:"<value>"
  - rows (number): Number of results to return (default: 10, max: 1000)
  - start (number): Offset for pagination (default: 0)
  - page (number): Page number (1-based); alias for start. Overrides start if provided.
  - page_size (number): Results per page when using page (default: 10, max: 1000)
  - sort (string): Sort field and direction (e.g., "metadata_modified desc")
  - facet_field (array): Fields to facet on (e.g., ["organization", "tags"])
  - facet_limit (number): Max facet values per field (default: 50)
  - include_drafts (boolean): Include draft datasets (default: false)
  - query_parser ('default' | 'text'): Override search parser behavior
  - response_format ('markdown' | 'json'): Output format

Returns:
  Search results with:
  - count: Number of results found
  - results: Array of dataset objects
  - facets: Facet counts (if facet_field specified)
  - search_facets: Detailed facet information

Query Syntax (parameter q):
  Boolean operators:
    - AND / &&: "water AND climate"
    - OR / ||: "health OR sanità"
    - NOT / !: "data NOT personal"
    - +required -excluded: "+title:water -title:sea"
    - Grouping: "(title:water OR title:climate) AND tags:environment"

  Wildcards:
    - *: "title:environment*" (matches environmental, environments, etc.)
    - Note: Left truncation (*water) not supported

  Fuzzy search (edit distance):
    - ~: "title:rest~" or "title:rest~1" (finds "test", "best", "rest")

  Proximity search (words within N positions):
    - "phrase"~N: "title:\"climate change\"~5"

  Range queries:
    - Inclusive [a TO b]: "num_resources:[5 TO 10]"
    - Exclusive {a TO b}: "num_resources:{0 TO 100}"
    - One side open: "metadata_modified:[2024-01-01T00:00:00Z TO *]"

  Date math:
    - NOW-1YEAR, NOW-6MONTHS, NOW-7DAYS, NOW-1HOUR
    - NOW/DAY, NOW/MONTH (round down)
    - Combined: "metadata_modified:[NOW-2MONTHS TO NOW]"
    - Example: "metadata_created:[NOW-1YEAR TO *]"
    - IMPORTANT: NOW syntax works on metadata_modified and metadata_created fields
    - For 'modified' and 'issued' fields, NOW syntax is auto-converted to ISO dates
    - Manual ISO dates always work: "modified:[2026-01-15T00:00:00Z TO *]"

  Field existence:
    - Exists: "field:*" or "field:[* TO *]"
    - Not exists: "NOT field:*" or "-field:*"

  Boosting (relevance scoring):
    - Boost term: "title:water^2 OR notes:water" (title matches score higher)
    - Constant score: "title:water^=1.5"

Examples:
  - Search all: { q: "*:*" }
  - By tag: { q: "tags:sanità" }
  - Boolean: { q: "(title:water OR title:climate) AND NOT title:sea" }
  - Wildcard: { q: "title:environment*" }
  - Fuzzy: { q: "title:health~2" }
  - Proximity: { q: "notes:\"open data\"~3" }
  - Date range: { q: "metadata_modified:[2024-01-01T00:00:00Z TO 2024-12-31T23:59:59Z]" }
  - Date math: { q: "metadata_modified:[NOW-6MONTHS TO *]" }
  - Date math (auto-converted): { q: "modified:[NOW-30DAYS TO NOW]" }
  - Published in 2025 (content date): { fq: "issued:[2025-01-01T00:00:00Z TO 2025-12-31T23:59:59Z]" }
  - First appeared on portal in 2025: { fq: "metadata_created:[2025-01-01T00:00:00Z TO 2025-12-31T23:59:59Z]" }
  - Recent content (issued w/ fallback): { q: "*:*", content_recent: true, content_recent_days: 180 }
  - Field exists: { q: "organization:* AND num_resources:[1 TO *]" }
  - Boosting: { q: "title:climate^2 OR notes:climate" }
  - Filter org: { fq: "organization:regione-siciliana" }
  - Filter extras field (correct): { fq: "extras_hvd_category:\"http://data.europa.eu/bna/c_ac64a52d\"" }
  - Filter extras OR (correct): { fq: "extras_hvd_category:(\"http://data.europa.eu/bna/c_ac64a52d\" OR \"http://data.europa.eu/bna/c_dd313021\")" }
  - Get facets: { facet_field: ["organization"], rows: 0 }

Query language:
  Before searching a portal, check its locale via ckan_status_show (field: "Portal Locale" / locale_default).
  Translate query terms to the portal's language — searching in English on a non-English portal returns 0 results.
  Examples: locale "it" → Italian terms; "uk_UA" → Ukrainian (Cyrillic); "fr_FR" → French.
  Exception: multilingual portals (e.g. data.europa.eu, open.canada.ca) accept EN + native terms joined with OR.

Typical workflow: ckan_status_show (check locale) → ckan_package_search (query in portal's language) → ckan_package_show (get full metadata + resource IDs) → ckan_datastore_search (query tabular data)`,
      inputSchema: z.object({
        server_url: z.string()
          .url("Must be a valid URL")
          .describe("Base URL of the CKAN server"),
        q: z.string()
          .optional()
          .default("*:*")
          .describe("Search query in Solr syntax"),
        fq: z.string()
          .optional()
          .describe("Filter query in Solr syntax; applied after scoring, does not affect relevance. CKAN extras fields use prefix 'extras_' (e.g. extras_hvd_category). For OR on same field use field:(val1 OR val2), never field:val1 OR field:val2 (silently breaks). Examples: 'organization:comune-palermo', 'res_format:CSV', 'extras_hvd_category:(\"uri1\" OR \"uri2\")'."),
        rows: z.coerce.number()
          .int()
          .min(0)
          .max(1000)
          .optional()
          .default(10)
          .describe("Number of results to return"),
        start: z.coerce.number()
          .int()
          .min(0)
          .optional()
          .default(0)
          .describe("Offset for pagination"),
        sort: z.string()
          .optional()
          .describe("Sort field and direction (e.g., 'metadata_modified desc')"),
        facet_field: z.array(z.string())
          .optional()
          .describe("Fields to facet on"),
        facet_limit: z.coerce.number()
          .int()
          .min(1)
          .optional()
          .default(50)
          .describe("Maximum facet values per field"),
        page: z.coerce.number()
          .int()
          .min(1)
          .optional()
          .describe("Page number (1-based); alias for start. Overrides start if provided."),
        page_size: z.coerce.number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .default(10)
          .describe("Results per page when using page (default: 10)"),
        include_drafts: z.boolean()
          .optional()
          .default(false)
          .describe("Include draft datasets"),
        content_recent: z.boolean()
          .optional()
          .default(false)
          .describe("Use issued date with fallback to metadata_created for recent content"),
        content_recent_days: z.coerce.number()
          .int()
          .min(1)
          .optional()
          .default(30)
          .describe("Day window for content_recent (default 30)"),
        query_parser: z.enum(["default", "text"])
          .optional()
          .describe("Override search parser ('text' forces text:(...) on non-fielded queries)"),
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
        params.q = normalizeMatchAll(params.q);
        const userQuery = params.q;
        let query = userQuery;
        let effectiveSort = params.sort;

        if (params.content_recent) {
          const days = params.content_recent_days ?? 30;
          const daysAgo = new Date();
          daysAgo.setUTCDate(daysAgo.getUTCDate() - days);
          const daysAgoIso = daysAgo.toISOString();
          const nowIso = new Date().toISOString();
          const recentClause = `(issued:[${daysAgoIso} TO ${nowIso}]) OR (-issued:* AND metadata_created:[NOW-${days}DAYS TO NOW])`;
          query = userQuery && userQuery !== "*:*" ? `(${userQuery}) AND (${recentClause})` : recentClause;
          if (!effectiveSort) effectiveSort = "issued desc, metadata_created desc";
        }

        // Only a boolean query can benefit from text:(...) wrapping, so only a boolean
        // query pays for the probe. Every portal is probed, configured ones included:
        // the values that used to live in portals.json went stale.
        let parserOverride = params.query_parser;
        if (!parserOverride && mayNeedTextWrapping(query)) {
          const needsText = await probePortalParser(params.server_url);
          if (needsText) parserOverride = "text";
        }

        let { effectiveQuery } = resolveSearchQuery(
          params.server_url,
          query,
          parserOverride
        );

        const { effectiveRows, effectiveStart } = resolvePageParams(params.page, params.page_size, params.start, params.rows);

        const apiParams: Record<string, any> = {
          q: convertNowForExtraFields(effectiveQuery),
          rows: effectiveRows,
          start: effectiveStart
        };

        // Only when asked for: podatki.gov.si answers 400 to the parameter, even to `false`.
        if (params.include_drafts) apiParams.include_private = true;
        if (params.fq) apiParams.fq = convertNowForExtraFields(params.fq);
        if (effectiveSort) apiParams.sort = effectiveSort;
        if (params.facet_field && params.facet_field.length > 0) {
          apiParams['facet.field'] = JSON.stringify(params.facet_field);
          apiParams['facet.limit'] = params.facet_limit;
        }

        let result = localize(await makeCkanRequest<any>(
          params.server_url,
          'package_search',
          apiParams
        ));

        let accentFallbackUsed = false;
        let accentRetry: AccentRetry | undefined;
        if (result.count === 0 && hasAccents(params.q)) {
          // From `query`, not `params.q`: the retry must keep the content_recent date clause.
          const strippedQuery = stripAccents(query);
          const { effectiveQuery: strippedEffective } = resolveSearchQuery(
            params.server_url,
            strippedQuery,
            // parserOverride, not params.query_parser: the probe's verdict must
            // survive the retry, or an accented boolean query is re-sent to the
            // parser that ignores booleans.
            parserOverride
          );
          const fallbackResult = localize(await makeCkanRequest<any>(
            params.server_url,
            'package_search',
            { ...apiParams, q: convertNowForExtraFields(strippedEffective) }
          ));
          if (fallbackResult.count > 0) {
            result = fallbackResult;
            accentFallbackUsed = true;
            effectiveQuery = strippedEffective;
          }
          accentRetry = accentFallbackUsed ? "used" : "empty";
        }

        if (params.response_format === ResponseFormat.JSON) {
          const compact = compactSearchResult(
            result,
            params.server_url,
            effectiveQuery !== params.q ? effectiveQuery : undefined
          );
          // `rows: 0` or a page past the end return no rows of a search that matched.
          const text = truncateJson(noteLanguages(result.count ? compact : { ...compact, _note: EMPTY_RESULT_NOTE }, result));
          recordSearchResults(server, result.count ?? 0, effectiveStart, result.results ?? [], text, accentRetry);
          return {
            content: [{ type: "text", text }]
          };
        }

        // HVD note: only on synthesis queries (q=*:* + facets or rows=0) in markdown mode
        let hvdNote = '';
        const isSynthesisQuery = (params.q === '*:*' || params.q === undefined) &&
          (effectiveRows === 0 ||
            (params.facet_field && params.facet_field.some((f) =>
              ['organization', 'tags', 'groups', 'res_format'].includes(f)
            )));
        if (isSynthesisQuery) {
          const hvdConfig = getPortalHvdConfig(params.server_url);
          if (hvdConfig) {
            try {
              const hvdResult = await makeCkanRequest<any>(
                params.server_url,
                'package_search',
                { q: `${hvdConfig.category_field}:*`, rows: 0 }
              );
              if (hvdResult.count > 0) {
                hvdNote = `> **High Value Datasets (HVD)**: This portal contains **${hvdResult.count} datasets** classified as High Value Datasets under EU Regulation 2023/138.\n\n`;
              }
            } catch {
              // silently skip if HVD query fails
            }
          }
        }

        // Markdown format
        let markdown = `# CKAN Package Search Results

**Server**: ${params.server_url}
**Query**: ${userQuery}
${params.content_recent ? `**Content Recent**: last ${params.content_recent_days ?? 30} days (issued with metadata_created fallback)\n` : ''}
${effectiveQuery !== userQuery ? `**Effective Query**: ${effectiveQuery}\n` : ''}
${accentFallbackUsed ? `**Note**: Original query returned 0 results; retried with accent-stripped query "${stripAccents(params.q)}".\n` : ''}
${params.fq ? `**Filter**: ${params.fq}\n` : ''}
**Total Results**: ${result.count}
**Showing**: ${result.results.length} results (from ${effectiveStart})

${hvdNote}`;

        // Show facets if available
        if (result.facets && Object.keys(result.facets).length > 0) {
          markdown += `## Facets\n\n`;
          for (const [field, values] of Object.entries(result.facets)) {
            markdown += `### ${sanitizeInline(field)}\n\n`;
            const facetValues = values as Record<string, number>;
            const sorted = Object.entries(facetValues)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10);
            for (const [value, count] of sorted) {
              markdown += `- **${sanitizeInline(value)}**: ${count}\n`;
            }
            if (Object.keys(facetValues).length > sorted.length) {
              markdown += `\nNote: showing top ${sorted.length} only. Use \`response_format: json\` or increase \`facet_limit\`.\n`;
            } else {
              markdown += `\nNote: showing top ${sorted.length} only. Use \`response_format: json\` for full list.\n`;
            }
            markdown += '\n';
          }
        }

        // Show results
        if (result.results && result.results.length > 0) {
          markdown += `## Datasets\n\n`;
          for (const rawPkg of result.results) {
            const pkg = requiresMultilingualNormalization(params.server_url) ? normalizePackage(rawPkg) : rawPkg;
            markdown += `### ${sanitizeInline(pkg.title || pkg.name)}\n\n`;
            markdown += `- **ID**: \`${sanitizeInline(pkg.id)}\`\n`;
            markdown += `- **Name**: \`${sanitizeInline(pkg.name)}\`\n`;
            if (pkg.organization) {
              markdown += `- **Organization**: ${sanitizeInline(pkg.organization.title || pkg.organization.name)}\n`;
            }
            if (pkg.notes) {
              const notes = pkg.notes.substring(0, 200);
              markdown += `- **Description**: ${sanitizeInline(notes)}${pkg.notes.length > 200 ? '...' : ''}\n`;
            }
            if (pkg.tags && pkg.tags.length > 0) {
              const tags = pkg.tags.slice(0, 5).map((t: CkanTag) => t.name).join(', ');
              markdown += `- **Tags**: ${sanitizeInline(tags)}${pkg.tags.length > 5 ? ', ...' : ''}\n`;
            }
            markdown += `- **Resources**: ${pkg.num_resources || 0}\n`;
            markdown += `- **Modified**: ${formatDate(pkg.metadata_modified)}\n`;
            markdown += `- **Link**: ${getDatasetViewUrl(params.server_url, pkg)}\n\n`;
          }
        } else if (result.count > 0) {
          markdown += `No datasets on this page: ${result.count} match the query.\n`;
        } else {
          markdown += `No datasets found matching your query.\n`;
          markdown += `\n> **Note**: ${EMPTY_RESULT_NOTE}\n`;
          if (isPlainMultiTermQuery(params.q)) {
            // CKAN's dismax applies mm='2<-1 5<80%', so a plain multi-term query is
            // already a partial match: spelling out OR relaxes it the rest of the way
            // and, on portals that ignore boolean operators, switches parser too.
            markdown += `\n> **Tip**: With several terms the portal requires most of them to match. Spelling out OR broadens the search:\n`;
            markdown += `> \`q: ${JSON.stringify(buildOrQuery(params.q))}\`\n`;
          }
        }

        if (result.count > effectiveStart + effectiveRows) {
          if (params.page !== undefined) {
            markdown += `\n---\n**More results available**: Use \`page: ${params.page + 1}\` to see next page.\n`;
          } else {
            const nextStart = effectiveStart + effectiveRows;
            markdown += `\n---\n**More results available**: Use \`start: ${nextStart}\` to see next page.\n`;
          }
        }

        const text = truncateText(addDemoFooter(noteLanguages(markdown, result)));
        recordSearchResults(server, result.count ?? 0, effectiveStart, result.results ?? [], text, accentRetry);
        return {
          content: [{ type: "text", text }]
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(formatCkanError(error, "ckan_package_search"), params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );

  /**
   * Find relevant datasets with weighted scoring
   */
  server.registerTool(
    "ckan_find_relevant_datasets",
    {
      title: "Find Relevant CKAN Datasets",
      description: `Find and rank datasets by relevance to a query using weighted fields.

Use this instead of ckan_package_search when you want relevance-ranked results with
explicit scoring across title, notes, tags, and organization fields.
Use ckan_package_search instead when you need Solr filter syntax, facets, or pagination.

Uses package_search for discovery and applies a local scoring model.

Args:
  - server_url (string): Base URL of CKAN server (e.g., "https://dati.gov.it/opendata")
  - query (string): Natural language or keyword query (e.g., "mobilità urbana", "air quality")
  - limit (number): Number of datasets to return (default: 10)
  - weights (object): Field weights for scoring — higher weight = more influence on rank
    Default: title=4, tags=3, notes=2, organization=1, holder=4, publisher=2, coverage=4
    coverage: bonus for datasets the portal returned with every query term required
    (Solr mm=100%); these are fetched first, the rest fills in when they are fewer than limit
    Note on holder vs organization: on federated catalogs (e.g. dati.gov.it), \`organization\`
    is the harvesting catalog (e.g. Regione Puglia), while \`holder\` (DCAT-AP_IT dct:rightsHolder)
    is the actual data owner (e.g. Comune di Lecce). Queries like "datasets from a specific Comune"
    match \`holder\` correctly; matching only \`organization\` misses datasets harvested via
    aggregators. \`publisher\` (dct:publisher) is scored separately at lower weight as it can
    contain technical roles ("Redazione OD") rather than the institutional owner.
  - query_parser ('default' | 'text'): Override search parser behavior
  - response_format ('markdown' | 'json'): Output format

Returns:
  Ranked datasets with relevance scores and per-field score breakdowns

Examples:
  - { server_url: "https://dati.gov.it/opendata", query: "mobilità" }
  - { server_url: "...", query: "trasporti", limit: 5, weights: { title: 5, notes: 2 } }
  - { server_url: "...", query: "defibrillatori Comune di Lecce", weights: { holder: 5 } }

Typical workflow: ckan_find_relevant_datasets → ckan_package_show (inspect top results) → ckan_datastore_search (query data)`,
      inputSchema: z.object({
        server_url: z.string()
          .url()
          .describe("Base URL of the CKAN server (e.g., https://dati.gov.it/opendata)"),
        query: z.string()
          .min(2)
          .describe("Natural language or keyword query to match against dataset title, notes, tags, organization, holder and publisher"),
        limit: z.coerce.number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .default(10)
          .describe("Number of datasets to return"),
        weights: z.object({
          title: z.coerce.number().min(0).optional().describe("Weight for title match (default 4)"),
          notes: z.coerce.number().min(0).optional().describe("Weight for description match (default 2)"),
          tags: z.coerce.number().min(0).optional().describe("Weight for tag match (default 3)"),
          organization: z.coerce.number().min(0).optional().describe("Weight for organization (CKAN catalog / harvester) match (default 1)"),
          holder: z.coerce.number().min(0).optional().describe("Weight for holder_name match — DCAT-AP_IT dct:rightsHolder, the actual data owner (default 4)"),
          publisher: z.coerce.number().min(0).optional().describe("Weight for publisher_name match — DCAT-AP_IT dct:publisher (default 2)"),
          coverage: z.coerce.number().min(0).optional().describe("Bonus for datasets the portal returned with every query term required (default 4)")
        }).optional().describe("Per-field scoring weights; unspecified fields use defaults"),
        query_parser: z.enum(["default", "text"])
          .optional()
          .describe("Override search parser ('text' forces text:(...) on non-fielded queries)"),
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
        const weights = {
          ...DEFAULT_RELEVANCE_WEIGHTS,
          ...(params.weights ?? {})
        };

        // At least 50 candidates to score: the local ranking only sees what Solr
        // returns first, and a small limit used to shrink the window to 15 — enough
        // when a search returned a handful of results, not enough now that it returns
        // hundreds.
        const rows = Math.min(Math.max(params.limit * 5, 50), 100);

        // Same probe as ckan_package_search: without it this tool sends a boolean
        // query to the parser that ignores booleans. On dati.comune.milano.it
        // `aria OR acqua` returned 0 here against 87 there.
        let parserOverride = params.query_parser;
        if (!parserOverride && mayNeedTextWrapping(params.query)) {
          const needsText = await probePortalParser(params.server_url);
          if (needsText) parserOverride = "text";
        }

        const { effectiveQuery } = resolveSearchQuery(
          params.server_url,
          params.query,
          parserOverride
        );

        // Strict pass first: `mm=100%` asks Solr for datasets carrying every query term,
        // matched with its own stemming across `qf`. No local re-ranking can surface a
        // dataset the portal never returned — on dati.gov.it none of the top 50 for
        // `qualità dell'aria Milano` mentioned Milano — so the window is the lever, not
        // the score. A fielded, wrapped or boolean query carries its own logic and is
        // sent as written: a colon leaves dismax, and `mm` with it. When the strict pass
        // comes up short, the default pass fills in.
        const strictEligible =
          !effectiveQuery.includes(":") && !hasExplicitBooleanOperator(params.query);
        const fetchCandidates = (extra: Record<string, unknown>) =>
          makeCkanRequest<any>(params.server_url, 'package_search', { q: effectiveQuery, rows, start: 0, ...extra });

        // `mm` is on CKAN's parameter whitelist, but a portal that rejects it must not
        // take the whole tool down: the strict pass is an improvement, not a dependency.
        const strictResult = strictEligible ? await fetchCandidates({ mm: "100%" }).catch(() => null) : null;
        const strictHits: CkanPackage[] = strictResult?.results ?? [];
        // The default pass always runs, so `total_results` keeps its meaning — the whole
        // catalog match, not the strict subset. When the strict pass already filled the
        // limit only the count is needed, and rows=0 makes that request tiny.
        const fillResult = await fetchCandidates(strictHits.length >= params.limit ? { rows: 0 } : {});
        const seen = new Set(strictHits.map((d) => d.id));
        const fillHits: CkanPackage[] = (fillResult?.results ?? []).filter((d: CkanPackage) => !seen.has(d.id));

        const scoreOne = (dataset: CkanPackage, fullCoverage: boolean) => {
          // On every language: the query may not be in the one shown.
          const { total, breakdown } = scoreDatasetRelevance(params.query, joinLanguages(dataset), weights, fullCoverage);
          return { dataset, score: total, breakdown };
        };
        const scored = [
          ...strictHits.map((d) => scoreOne(d, true)),
          ...fillHits.map((d) => scoreOne(d, false))
        ];
        const searchResult = fillResult;

        scored.sort((a, b) => b.score - a.score);

        const best = scored.slice(0, params.limit);
        const shown = localize(best.map((item) => item.dataset));
        const top = best.map((item, i) => {
          const dataset = shown[i];
          return {
            id: dataset.id,
            name: dataset.name,
            title: dataset.title || dataset.name,
            organization: dataset.organization?.title || dataset.organization?.name || dataset.owner_org,
            tags: Array.isArray(dataset.tags) ? dataset.tags.map((tag: CkanTag) => tag.name) : [],
            metadata_modified: dataset.metadata_modified,
            score: item.score,
            breakdown: item.breakdown
          };
        });

        const payload = {
          query: params.query,
          terms: extractQueryTerms(params.query),
          weights,
          total_results: searchResult.count ?? 0,
          all_terms_results: strictResult ? (strictResult.count ?? 0) : null,
          returned: top.length,
          results: top,
          ...(top.length === 0 ? { _note: EMPTY_RESULT_NOTE } : {})
        };

        if (params.response_format === ResponseFormat.JSON) {
          const jsonResult = jsonToolResult(noteLanguages(payload, shown));
          recordSearchResults(server, payload.total_results, 0, top, jsonResult.content[0].text);
          return jsonResult;
        }

        let markdown = `# Relevant CKAN Datasets\n\n`;
        markdown += `**Server**: ${params.server_url}\n`;
        markdown += `**Query**: ${params.query}\n`;
        markdown += `**Terms**: ${payload.terms.length > 0 ? payload.terms.join(', ') : 'n/a'}\n`;
        markdown += `**Total Results**: ${payload.total_results}\n`;
        markdown += `**Returned**: ${payload.returned}\n\n`;

        markdown += `## Weights\n\n`;
        markdown += `- **Title**: ${weights.title}\n`;
        markdown += `- **Notes**: ${weights.notes}\n`;
        markdown += `- **Tags**: ${weights.tags}\n`;
        markdown += `- **Organization**: ${weights.organization}\n`;
        markdown += `- **Holder**: ${weights.holder}\n`;
        markdown += `- **Publisher**: ${weights.publisher}\n\n`;

        if (top.length === 0) {
          markdown += 'No datasets matched the query terms.\n';
          markdown += `\n> **Note**: ${EMPTY_RESULT_NOTE}\n`;
          if (isPlainMultiTermQuery(params.query)) {
            // Same tip as ckan_package_search: one or two absent terms are enough to
            // fail `mm`. On dati.comune.milano.it `popolazione residente cittadinanza
            // cinese Cina` returned 0, its OR form 630.
            markdown += `\n> **Tip**: With several terms the portal requires most of them to match. Spelling out OR broadens the search:\n`;
            markdown += `> \`query: ${JSON.stringify(buildOrQuery(params.query))}\`\n`;
          }
        } else {
          markdown += `## Results\n\n`;
          markdown += `| Rank | Dataset | Score | Title | Org | Tags |\n`;
          markdown += `| --- | --- | --- | --- | --- | --- |\n`;

          top.forEach((dataset, index) => {
            const tags = dataset.tags.slice(0, 3).join(', ');
            markdown += `| ${index + 1} | ${sanitizeInline(dataset.name)} | ${dataset.score} | ${sanitizeInline(dataset.title)} | ${sanitizeInline(dataset.organization || '-')} | ${sanitizeInline(tags || '-')} |\n`;
          });

          markdown += `\n### Score Breakdown\n\n`;
          top.forEach((dataset, index) => {
            markdown += `**${index + 1}. ${sanitizeInline(dataset.title)}**\n`;
            markdown += `- Title: ${dataset.breakdown.title}\n`;
            markdown += `- Notes: ${dataset.breakdown.notes}\n`;
            markdown += `- Tags: ${dataset.breakdown.tags}\n`;
            markdown += `- Organization: ${dataset.breakdown.organization}\n`;
            markdown += `- Holder: ${dataset.breakdown.holder}\n`;
            markdown += `- Coverage (every term, per the portal): ${dataset.breakdown.coverage}\n`;
            markdown += `- Publisher: ${dataset.breakdown.publisher}\n`;
            markdown += `- Total: ${dataset.breakdown.total}\n\n`;
          });
        }

        const text = truncateText(addDemoFooter(noteLanguages(markdown, shown)));
        recordSearchResults(server, payload.total_results, 0, top, text);
        return {
          content: [{ type: "text", text }]
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(formatCkanError(error, "ckan_find_relevant_datasets"), params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );

  /**
   * Get details of a specific dataset
   */
  server.registerTool(
    "ckan_package_show",
    {
      title: "Show CKAN Dataset Details",
      description: `Get complete metadata for a specific dataset (package).

Returns full details including resources, organization, tags, and all metadata fields.

Notes:
  - metadata_modified is a CKAN record timestamp (publish time on source portals,
    harvest time on aggregators), not the content date.
  - issued/modified are content dates when provided by the publisher.
  - JSON output adds metadata_harvested_at (same as metadata_modified).

Args:
  - server_url (string): Base URL of CKAN server
  - id (string): Dataset ID or name (machine-readable slug)
  - include_tracking (boolean): Include view/download statistics (default: false)
  - response_format ('markdown' | 'json'): Output format

On portals that use ckanext-scheming the schema's other root fields are added as "fields"
([{field, label, value}]), each with the label the schema gives it and the value as stored.
Portals without scheming are unaffected.

Returns (JSON format):
  id, name, title, notes, organization, tags, state, license_title,
  metadata_created, metadata_modified, issued, modified,
  author, maintainer,
  frequency, language, publisher_name, holder_name,
  hvd_category, applicable_legislation,
  temporal_coverage (array of {start, end, start_equals_issued} from dct:temporal; empty if absent;
    start_equals_issued=true when start = issued and no end: on dcatapit portals an export default, not a data period),
  resources (id, name, format, url, size, datastore_active, created, last_modified, api_json_url),
  view_url, api_json_url

Examples:
  - { server_url: "https://dati.gov.it/opendata", id: "dataset-name" }
  - { server_url: "...", id: "abc-123-def", include_tracking: true }

Typical workflow: ckan_package_show → pick a resource with datastore_active=true → ckan_datastore_search (query its data)`,
      inputSchema: z.object({
        server_url: z.string()
          .url()
          .describe("Base URL of the CKAN server (e.g., https://dati.gov.it/opendata)"),
        id: z.string()
          .min(1)
          .describe("Dataset ID (UUID) or machine-readable name slug (e.g., 'raccolta-differenziata-comuni')"),
        include_tracking: z.boolean()
          .optional()
          .default(false)
          .describe("Include tracking statistics"),
        response_format: ResponseFormatSchema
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
        const result = localize(await makeCkanRequest<any>(
          params.server_url,
          'package_show',
          {
            id: params.id,
            include_tracking: params.include_tracking
          }
        ));

        const schema = await getDatasetSchema(params.server_url, result.type || 'dataset');

        if (params.response_format === ResponseFormat.JSON) {
          const compact = compactPackageShow(enrichPackageShowResult(result), params.server_url);
          const jsonFields = schema ? renderSchemaFields(result, schema, shownFieldNames(result, ResponseFormat.JSON)) : [];
          return jsonToolResult(noteLanguages(jsonFields.length > 0 ? { ...compact, fields: jsonFields } : compact, result));
        }

        const markdownFields = schema ? renderSchemaFields(result, schema, shownFieldNames(result, ResponseFormat.MARKDOWN)) : [];
        const markdown = formatPackageShowMarkdown(result, params.server_url, markdownFields);
        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(noteLanguages(markdown, result))) }]
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(formatCkanError(error, "ckan_package_show"), params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );

  async function checkSourceDatastore(portalUrl: string, resourceId: string): Promise<boolean> {
    try {
      await makeCkanRequest(portalUrl, 'datastore_search', { resource_id: resourceId, limit: 0 }, { cache: false });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * List resources in a dataset with a compact summary
   */
  server.registerTool(
    "ckan_list_resources",
    {
      title: "List CKAN Dataset Resources",
      description: `List all resources in a dataset with a compact summary.

Returns a focused table of resources showing format, size, DataStore availability, and download URL.
Use this to quickly assess what files a dataset contains before deciding how to access the data.

Args:
  - server_url (string): Base URL of CKAN server
  - id (string): Dataset ID or name
  - format_filter (string): Filter resources by format, case-insensitive (e.g., "CSV", "json", "XLSX")
  - response_format ('markdown' | 'json'): Output format

Returns:
  Compact resource summary with name, ID, format, size, DataStore flag, and URL

Examples:
  - { server_url: "https://dati.gov.it/opendata", id: "dataset-name" }
  - { server_url: "...", id: "dataset-name", format_filter: "CSV" }

Typical workflow: ckan_package_search → ckan_list_resources (assess available files) → ckan_datastore_search (for resources with DataStore=true)

When a resource has DataStore=false but its download URL belongs to a different (source) portal,
the tool can probe the source portal for DataStore availability and report
source_datastore_active and source_portal_url so you can query the data there instead.
This probing is OFF by default (it issues extra HTTP requests to hosts taken from the
dataset's own resource URLs); set check_source_portal=true to enable it.`,
      inputSchema: z.object({
        server_url: z.string()
          .url()
          .describe("Base URL of the CKAN server"),
        id: z.string()
          .min(1)
          .describe("Dataset ID or name"),
        format_filter: z.string()
          .optional()
          .describe("Filter resources by format, case-insensitive (e.g., 'CSV', 'json', 'XLSX')"),
        check_source_portal: z.boolean()
          .optional()
          .describe("Opt-in (default false): when true, probes the source portal for DataStore availability when a resource URL points to a different CKAN instance. Issues extra HTTP requests to hosts taken from the dataset's resource URLs."),
        response_format: ResponseFormatSchema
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
        const result = localize(await makeCkanRequest<any>(
          params.server_url,
          'package_show',
          { id: params.id }
        ));

        const resources = Array.isArray(result.resources) ? result.resources : [];
        const formatFilter = params.format_filter?.toUpperCase();
        const doSourceCheck = params.check_source_portal === true;

        const summary: {
          name: string;
          id: string;
          format: string;
          size: string | null;
          datastore_active: boolean;
          url: string | null;
          license: string | null;
          license_url?: string;
          source_datastore_active?: boolean;
          source_portal_url?: string | null;
        }[] = resources
          .filter((r: CkanResource) => !formatFilter || (r.format || "").toUpperCase() === formatFilter)
          .map((r: CkanResource) => {
            const effectiveUrl = resolveDownloadUrl(r);
            return {
              name: r.name || "Unnamed Resource",
              id: r.id,
              format: r.format || "Unknown",
              size: r.size ? formatBytes(r.size) : null,
              datastore_active: r.datastore_active === true,
              url: effectiveUrl,
              ...readResourceLicense(r)
            };
          });

        if (doSourceCheck) {
          // Cap the number of outbound probes so one call cannot fan out to an
          // attacker-chosen number of requests (GHSA-3369 amplification).
          const MAX_SOURCE_PROBES = 10;
          const probes = summary
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => !item.datastore_active && extractSourcePortal(item.url, params.server_url))
            .slice(0, MAX_SOURCE_PROBES);
          await Promise.all(
            probes.map(async ({ item, idx }) => {
              const extracted = extractSourcePortal(item.url, params.server_url);
              if (!extracted) return;
              const active = await checkSourceDatastore(extracted.portalUrl, extracted.resourceId);
              summary[idx].source_datastore_active = active;
              summary[idx].source_portal_url = active ? extracted.portalUrl : null;
            })
          );
        }

        const { license_declared, warning: licenseWarning } = licenseStatus(result);

        if (params.response_format === ResponseFormat.JSON) {
          const notes = resources.length === 0
            ? [EMPTY_RESULT_NOTE]
            : [licenseWarning, summary.some((r) => r.url) ? UNCHECKED_URLS_NOTE : null].filter(Boolean);
          const payload = {
            dataset_id: result.id,
            dataset_name: result.name,
            dataset_title: result.title || result.name,
            total_resources: resources.length,
            filtered_resources: summary.length,
            format_filter: formatFilter ?? null,
            license_title: result.license_title || result.license_id || null,
            license_declared,
            resources: summary,
            ...(notes.length > 0 ? { _note: notes.join(' ') } : {})
          };
          return jsonToolResult(noteLanguages(payload, result));
        }

        let markdown = `# Resources: ${sanitizeInline(result.title || result.name)}\n\n`;
        markdown += `**Server**: ${params.server_url}\n`;
        markdown += `**Dataset**: \`${sanitizeInline(result.name)}\` (\`${sanitizeInline(result.id)}\`)\n`;
        markdown += `**Total Resources**: ${resources.length}`;
        if (formatFilter) {
          markdown += ` (showing ${summary.length} ${sanitizeInline(formatFilter)})`;
        }
        markdown += `\n**Dataset License**: ${sanitizeInline(result.license_title || result.license_id || 'Not specified on the dataset')}\n\n`;
        if (licenseWarning && resources.length > 0) markdown += `> **Note**: ${licenseWarning}\n\n`;

        if (summary.length === 0 && resources.length > 0) {
          markdown += `No resource has format ${sanitizeInline(formatFilter)}: the dataset has ${resources.length} in other formats.\n`;
        } else if (summary.length === 0) {
          markdown += `No resources found in this dataset.\n`;
          markdown += `\n> **Note**: ${EMPTY_RESULT_NOTE}\n`;
        } else {
          markdown += `| Name | Format | Size | DataStore | License | ID |\n`;
          markdown += `| --- | --- | --- | --- | --- | --- |\n`;

          // Neutralize portal-controlled names so they cannot break the table
          // structure or inject markdown (GHSA-c499).
          const cell = sanitizeInline;
          for (const r of summary) {
            const clipped = r.name.length > 40 ? r.name.substring(0, 37) + '...' : r.name;
            const ds = r.datastore_active ? 'Yes' : 'No';
            const size = r.size || '-';
            const license = r.license ? cell(r.license_url ? `${r.license} (${r.license_url})` : r.license) : '-';
            markdown += `| ${cell(clipped)} | ${cell(r.format)} | ${size} | ${ds} | ${license} | \`${sanitizeInline(r.id)}\` |\n`;
          }

          const dsResources = summary.filter((r) => r.datastore_active);
          if (dsResources.length > 0) {
            markdown += `\n**DataStore-enabled resources** (queryable with \`ckan_datastore_search\`):\n`;
            for (const r of dsResources) {
              markdown += `- **${cell(r.name)}** (${cell(r.format)}): \`${sanitizeInline(r.id)}\`\n`;
            }
          }

          const sourceResources = summary.filter((r) => r.source_datastore_active && r.source_portal_url);
          if (sourceResources.length > 0) {
            markdown += `\n**Available on source portal** (use \`ckan_datastore_search\` with the source portal URL):\n`;
            for (const r of sourceResources) {
              markdown += `- **${cell(r.name)}** (${cell(r.format)}): \`${sanitizeInline(r.id)}\` on ${safeUrlText(r.source_portal_url)}\n`;
            }
          }
        }

        return {
          content: [{ type: "text", text: truncateText(addDemoFooter(noteLanguages(markdown, result))) }]
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: formatError(formatCkanError(error, "ckan_list_resources"), params.response_format === ResponseFormat.JSON) }],
          isError: true
        };
      }
    }
  );
}
