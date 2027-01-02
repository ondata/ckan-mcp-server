# LOG

## 2027-01-02

### v0.4.158

Released the same day as #667 and #668 by explicit decision (seventh exception to the release cadence rule). What changes for a caller: `OR` searches no longer come back empty when the portal has the data, for datasets (#667) and inside DataStore tables (#668); the prompt `ckan-analyze-dataset` names an existing tool (#668); all 20 tools declare `openWorldHint: true` (#663). Gate: tests 1194 passed, smoke 21/21.

### `ckan_datastore_search`: `OR` in `q` means "or" (released in 0.4.158)

CKAN reads `q` as plain text, where `OR` is one more word and every word is required: on openga.giustizia-amministrativa.it `appalto` has 54 rows, `concorso` 1,460, `appalto OR concorso` 0, with no error. Seen in 16 calls since 2026-10-27. With an uppercase `OR`, `q` is now sent as a PostgreSQL tsquery (`plain: false`), every word quoted so that no character is syntax, and words joined by punctuation (`alpha,beta`) split as in plain text; also in a column-scoped `q`. Parentheses, `NOT`, an open quote and any text without `OR` go as written. Live: openga 0 -> 1,514, data.boston.gov 0 -> 44, data.virginia.gov 0 -> 3. The prompt `ckan-analyze-dataset` named `ckan_resource_show`, a tool that does not exist: now `ckan_list_resources`, and a test checks every tool named in the prompts.

### `OR` searches: no more false zeros (released in 0.4.158)

`ckan_package_search` and `ckan_find_relevant_datasets` answered 0 to some `OR` queries on portals that have the datasets (Worker telemetry). Two causes. The probe that decides on the `text:(...)` wrapper compared two frequent tags: on datos.gob.cl they are `Dipres` and `dipres`, on data.gov.lv two tags of the same datasets, so `OR` looked honoured; opendata-ajuntament.barcelona.cat answers 503 to its parallel requests. Now it sends one catalogue term `OR` a made-up word, bare and wrapped, one request at a time. And alternatives of several words are grouped: `building permits OR housing starts` becomes `(building AND permits) OR (housing AND starts)`; queries with their own parentheses, `AND`/`NOT` or `-term` stay as written. Live on Node and `wrangler dev`, before and after: Chile 0 -> 53, Latvia 0 -> 20, Barcelona 0 -> 5, British Columbia 0 -> 42; Zürich, which must not be wrapped, unchanged (8). The skill suggested the failing form (`qualità aria OR air quality`): corrected, with what to do on a 0. Tests: 1175 passed, smoke 21/21 (2 new cases).

## 2026-12-27

### Smoke case: place name in the query

New `ckan_find_relevant_datasets` case in `tests/smoke/cases.json`: `bonifica siti contaminati Piemonte` on dati.gov.it must return the Piemonte register of contaminated sites first. In the portal's own order, which `ckan_package_search` keeps, a Trento dataset comes first.

### `openWorldHint: true` on all 20 tools (#663, closes #30, released in 0.4.158)

Ten tools that query a portal chosen by the caller, such as `ckan_package_show` and `ckan_datastore_search`, still declared `openWorldHint: false`. Now all 20 declare `true`. Only the metadata in `tools/list` changes, not what the tools do. A new test (`tests/integration/tool-annotations.test.ts`) checks the hint on every tool with a `server_url`; it fails on the previous code. External contribution by @ramizwebti. Tests: 1161 passed.

## 2026-12-25

### v0.4.157

Released the same day as #660 and #661 by explicit decision (sixth exception to the release cadence rule). What changes for a caller: when `ckan_datastore_search` finds no table for an existing resource, the error gives the file and, for a resource copied from another CKAN portal, the portal and id to try there (#659); the text a client loads for the 20 tools is 21% shorter, `tools/list` from 47,847 to 37,971 characters, with the same tools and parameters (#660, #661). Gate: tests 1160 passed, smoke 18/18. Checked on Node HTTP: catalogodatos.gub.uy `f24ef6f0-...` points to datos.ose.com.uy, whose table answers with 90 rows. Live: npm `latest` 0.4.157 with provenance (tarball downloadable about 7 minutes after the workflow, after the version was already listed), GitHub release (DXT + skill), Worker `/health` 0.4.157 (version `3556fb23`), MCP Registry 0.4.157 `isLatest`. Checked on the production Worker: the Uruguay case above, 20 tools with 14,996 characters of descriptions. The `.dxt` note in the release now says versions before 0.4.155 are affected by advisories (0.4.147 was out of date). PR #662 merged (squash `61ad434`).

### `ckan_package_search`: description from 5,453 to 2,346 characters (#32, released in 0.4.157)

Second step after #660; from the 6,562 of 0.4.156 it is -64%. All 20 descriptions: 24,514 -> 14,996 (-39%); whole `tools/list`: 47,847 -> 37,971 characters (-21%), 18,347 -> about 14,200 input tokens on Claude Haiku 5.5. What went: repeated Solr examples, and long sections on syntax hardly used (in 4,054 searches since 2026-10-01: fuzzy 0, boost 0, proximity 1), now one line. Kept: locale first, which date field, the `fq` OR rule (checked live on dati.gov.it: the wrong form returns all 77,778 datasets, the right one 57,284). `EXAMPLES.md` gains publisher and portal dates, `content_recent`, extras. Schemas unchanged, tests 1160 passed.

First tool call compared on 21 questions with the descriptions of 0.4.156, #660 and this change: Claude Haiku 5.5 60, 63, 63 of 63. Claude Sonnet 5.6, on the draft before a last rewording of the locale note: 40, 42, 42 of 42. All the misses of 0.4.156 are SQL queries with `TRIM`, which many portals refuse: the note added in #660 removes them. On the translation question, 20 runs with Haiku: 20, 20, 19. Only the first call is measured, not the final answer (#605).

### Shorter tool descriptions: no more `Args` lists (part of #32, released in 0.4.157)

Tool descriptions repeated every parameter in an `Args` list, already described in the input schema that clients receive with them. Removed from the 18 tools that had one: descriptions go from 24,514 to 18,103 characters (-26%), the whole `tools/list` from 47,847 to 41,237 (-14%). What was only in `Args` stays as short prose: the `fq` rules of `ckan_package_search`, holder against organization in `ckan_find_relevant_datasets`. Added: which tool to use for `ckan_datastore_search` / `ckan_datastore_search_sql` and `ckan_package_show` / `ckan_list_resources`, and the SQL functions portals often refuse, with a rewrite (checked live on opendata.cro.ie: `TRIM(x)` refused, `btrim(x)` accepted). `tools/list` compared before and after: only the descriptions change. Tests 1160 passed. Still to do for #32: the Solr syntax and examples of `ckan_package_search` (5,453 characters).

## 2026-12-24

### `ckan_datastore_search`: a resource without a table points to its file (released in 0.4.157)

106 of these searches answered 404 since 2026-10-28, and in 100 cases the resource exists: a file outside the DataStore, or a resource the portal marks `datastore_active: true` without having its table (58 of 385 on dati.comune.messina.it, also catalogodatos.gub.uy and data.amerigeoss.org). The old hint said to pick a resource where that flag is true. Now, only on a 404 given by CKAN itself, one `resource_show` (cached) tells the two cases apart and the error gives format and file URL, not checked. When the file comes from another CKAN portal, the error also names that portal and its resource id: catalogodatos.gub.uy copies the flag from datos.ose.com.uy, which does have the two tables asked for. The usual hint stays when the resource does not exist. Reported to Messina: ComuneDiMessina/opendata#38, corrected there the same day (checked 2026-12-25: all 332 flagged resources have a table).

### v0.4.156

Released the same day as #649-#657 by explicit decision (fifth exception to the release cadence rule): the published version returns unfiltered rows for filtered searches on donnees.montreal.ca. What changes for a caller: filters on donnees.montreal.ca tables work instead of being ignored (#656); dataset search works on podatki.gov.si (#649); portals with one text per language, such as opendata.swiss, show readable titles and two failing calls work (#657); the license is read from each resource, with a warning when none is declared (#655); partial DataStore results give the CSV link of the whole table (#651); `ckan_find_portals` answers in well under a second from a daily list (#653); JSON says when nothing was found and that resource URLs were not checked (#654); hints for 429, private datasets and SQL aliases (#649). Internal: type-check run by `npm test` (#650), `cache_hit` in the Worker telemetry (#652). Gate: tests 1147 passed, smoke 18/18. Live: npm `latest` 0.4.156 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.156 (version `33fe0ebd`), MCP Registry 0.4.156 `isLatest`. Checked on the production Worker: Montréal `type = Restaurant` 17,213 rows with the CSV link, podatki.gov.si `vozila` 54, opendata.swiss readable titles, `ckan_find_portals` 0.37 s on the first call. PR #658 merged (squash `7ee6311`).

### Portals with one text per language (opendata.swiss) (released in 0.4.156)

opendata.swiss stores `title: {de, en, fr, it}`. Markdown showed `[object Object]` for titles, organizations and resource names; JSON gave the dictionary where `docs/JSON-OUTPUT.md` promises a string; `ckan_find_relevant_datasets` and `ckan_group_list` with `all_fields` failed (`text.normalize is not a function`). The new `localize()` (`src/utils/multilingual.ts`) reduces these texts to one string, English else the first with a value, right after the request. The response lists the languages left out, and `ckan_find_relevant_datasets` scores all of them. It looks at the value, not at the portal, so no `portals.json` entry is needed. The dataset `description` keeps every language in `fields`.

### `ckan_datastore_search`: filters lost by the portal no longer give wrong rows (released in 0.4.156)

donnees.montreal.ca drops `filters` on GET and answers with the whole table as if it were the filtered result: `type = Restaurant` on `28a4957d-...` gave 55,094 rows of every type, 17,213 by POST. CKAN repeats in its answer the filters it applied, so when they were sent and are not there the query is sent again by POST; if they are lost there too, the tool fails instead of showing unfiltered rows. Checked on 15 portals from the telemetry: only Montréal loses them; column-scoped `q` works everywhere it is supported. GET and POST now have separate cache entries, or the second request would read back the wrong answer. Checked: tests 1099 passed, smoke 18/18, live on Montréal, Québec (same table, same 17,213 rows) and Toronto with Node HTTP and `wrangler dev`.

### License read from the resources; Markdown "no data" note only when nothing is found (#604, released in 0.4.156)

DCAT puts the license on the distribution (mandatory in DCAT-AP_IT and DCAT-AP.de), but the server showed only CKAN's dataset field: every dataset of govdata.de and opendata.swiss looked unlicensed, and so did 895 on dati.gov.it. `ckan_package_show` and `ckan_list_resources` now show the license of each resource, `license_declared`, and a warning when neither level declares a known one. If `license_id` and `license` differ both are shown (20 resources in a sample of 200 datasets on dati.gov.it: CC BY 4.0 against CC BY-SA 2.0). New `src/utils/license.ts`. In Markdown, an empty page of a result that has data (`rows: 0`, `limit: 0`, SQL `LIMIT 0`, a format filter) no longer says that no data was found.

### `ckan_find_portals` reads a small daily list (released in 0.4.156)

It downloaded the whole datashades.info registry, 22 MB without compression: 41 of 63 calls on the Worker took over 1 s, about 5 s median, and the 6 h cache rarely helped (14 of 15 calls slow when the previous one was 1 to 6 hours earlier). A daily GitHub Action (`update-portal-list.yml`) now writes `data/ckan_portals.json`, 945 active portals in 30 KB compressed, and the tool reads it from `raw.githubusercontent.com`. Order: daily copy up to 7 days old, registry, last good list in the cache, older copy. The answer gives the date of the list (`list_date` in JSON). The script refuses an empty or halved registry. For a host listed more than once the kept entry no longer depends on the order: one with datasets, then https, then more datasets (sorting the copy had turned catalogue.data.wa.gov.au from 2,933 datasets into a wrong address with 0). OpenSpec change `add-portal-list-snapshot`. The two injection tests for this tool now build a new `Response` per request: one of them would have passed on an error message.

### Explicit absence: `_note` in JSON, unchecked resource URLs (#604, released in 0.4.156)

An empty result in JSON now carries `_note`, the text the Markdown already had, in seven tools; not when the page is empty but the total is not (`rows: 0`, `limit: 0`). `ckan_package_show` and `ckan_list_resources` say that resource URLs were not checked. The undeclared-license part of #604 waits: on dati.gov.it 895 of the 948 datasets without `license_id` declare a license on a resource, so the resource license has to be shown first.

### Worker telemetry: `cache_hit` describes the call it is logged with (released in 0.4.156)

The value came from one module-level variable holding the last lookup of the isolate. `ckan_package_show` therefore logged the schema lookup that follows the dataset (1,534 "hits" out of 1,829 in two weeks, at 213 ms median), `ckan_find_portals` a value left by an earlier call, and concurrent calls could swap values. Lookups are now collected per call with `AsyncLocalStorage` (`src/utils/cache-telemetry.ts`): `true` when all came from the cache, `false` when at least one went out, absent when the call needed neither. Direct requests (`safeFetch`: MQA, SPARQL) count as sent out (Greptile finding). `getLastCacheHit()` removed; `node:async_hooks` is external in the Worker build (`nodejs_compat` provides it). Answers to callers do not change. Archived records keep the old values: `data/README.md` says so.

### `ckan_datastore_search` gives the whole-table CSV link (released in 0.4.156)

From the Worker telemetry: 584 of 1,309 `ckan_datastore_search` calls in two weeks were paging, 380 in one day on one Montréal table, while CKAN serves the table at `/datastore/dump/{id}`. When more rows exist than returned, the output now gives that URL: a line at the top in Markdown, `full_table_csv_url` in JSON. It is built locally, not checked, and the text says so. It never carries the call's filters: donnees.montreal.ca ignores them on this endpoint without an error and returns every row (Toronto and open.canada.ca apply them). Of 15 portals tried, 12 return CSV; not catalogue.data.gov.bc.ca (HTML), opendata.transport.vic.gov.au (403), dados.recife.pe.gov.br (no answer). Tool description, `ckan-mcp` skill and `docs/JSON-OUTPUT.md` updated. OpenSpec change `add-datastore-dump-url`. Checked: tests 1053 passed, smoke 18/18, links followed on Montréal, Québec, open.canada.ca and Milano on Node HTTP and `wrangler dev`.

### Type-check that works: `npm run typecheck`, run by `npm test` (released in 0.4.156)

`tsc` ran out of memory and was avoided as a WSL limit. Cause: `moduleResolution: "node"` with zod 3.25 and the MCP SDK (one `registerTool` call with one string field exhausts a 1 GB heap; same file with `"bundler"` 0.7 s). `tsconfig.json` now uses `bundler`: 2.3 s, about 250 MB. The check then showed 44 type errors that had piled up unseen; none changed behaviour at runtime: declarations too narrow (`CkanPackage`, `PortalConfig`, `formatDate`), `structuredContent` typed `unknown`, Workers globals undeclared, an unused parameter, `br` passed to `DecompressionStream`, which never accepted it (the plain-text fallback already handled it). New `npm run typecheck`, run before `npm test` through `pretest`, so also in the release workflow. `build:tsc` no longer asks for 8 GB. Docs updated.

### `include_private` only on request; hints for 429, private datasets, SQL aliases (released in 0.4.156)

From the Worker telemetry (2026-12-10 to 2026-12-24, 5,795 calls, 303 errors). `ckan_package_search` never worked on podatki.gov.si: it always sent `include_private`, and that portal answers 400 to the parameter, even to `false`; now it is sent only with `include_drafts: true`. New hints: 429 from the portal (46 events, all Québec) says to wait and send calls one at a time, and so does our own rate limiter; a 403 on `package_show` with CKAN's own reason (39 events, same ids retried three times) says the dataset is not public there; SQL syntax errors also say to write aliases with `AS` (`COUNT(*) rows` fails). Checked: tests 1039 passed, smoke 18/18; Node HTTP and `wrangler dev`: podatki.gov.si `vozila` 54 (400 before), dati.gov.it `ambiente` 16,382 as on the portal, 403 and alias hints on Québec. The 429 hint is covered by unit tests only.

## 2026-12-23

### GHSA-pc6h-vm24-c8cf published

Medium (CVSS 5.3, `A:L`; reported as High 7.5, the reporter agreed with Medium), reported by Aditay Kumar (adityasunny06): on the fetch branch of `makeCkanRequest` (Workers) the 32 MiB cap was enforced only after the whole body was buffered, so a chunked response without `Content-Length` was read in full first (incomplete fix of GHSA-q5gv). Range `< 0.4.155`, fixed by #647 in 0.4.155. Fix developed in the advisory's private fork (PR #1 there, closed after the public merge; fork deleted on publication). Published 2026-12-23 08:35 UTC. CVE requested, not yet assigned. `SECURITY.md` updated.

### v0.4.155

What changes for a caller: on the hosted Worker (and any non-Node runtime) a portal response is cut off at the 32 MiB cap while it is read, also when the portal sends no `Content-Length`, and the decompressed output is counted against the 64 MiB cap while decompressing (#647). Node is unchanged. Gate: tests 1031 passed, smoke 18/18. Live: npm `latest` 0.4.155 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.155 (version `6d5eb4a8`), MCP Registry 0.4.155 `isLatest`. npm: 0.4.154 deprecated with the usual message (141 of 142 deprecated; only 0.4.155 is not). PR #648 merged (squash `4ad7151`).

### Response size cap enforced while reading on fetch (GHSA-pc6h-vm24-c8cf)

On the fetch branch of `makeCkanRequest` (Workers) the 32 MiB cap was checked on the declared `Content-Length` and after `response.arrayBuffer()`, so a chunked body without a length was buffered in full first; the Workers decompression in `decodeArrayBufferText` likewise decompressed everything before comparing with the 64 MiB cap. Both now read through `readBoundedStream()` (`src/utils/safe-http.ts`), which stops and cancels the stream past the cap; `readBoundedText()` is built on it. A body refused on its declared length is now cancelled. Node branch not affected (axios enforces `maxContentLength` while reading). PR #647 merged (squash `b8d77ed`); Greptile: no findings. Checked: new `tests/unit/fetch-body-cap.test.ts` (6 tests; on the unfixed code the chunked case exhausts the test worker's memory), 1031 passed, smoke 18/18; `wrangler dev`: package search, DataStore and organization list on dati.gov.it, Messina and open.canada.ca.

### GHSA-f8r8 updated, issue #644 closed

GHSA-f8r8-9xc2-vf2c description updated via API: links to Traqula's GHSA-8cxp-rjmh-f2jq and now names the triggering inputs (blanks or CRLF comments after `DELETE`/`INSERT`, codepoint escapes, long name runs without `:`), left out until Traqula was fixed at the reporter's request; Fix and Workarounds mention 0.4.154. Title, severity and patched version (0.4.153) unchanged. Issue #644 answered and closed.

### v0.4.154

What changes for a caller: nothing visible. `sparql_query` now runs on Traqula 1.7.0, which fixes upstream the super-linear lexing behind GHSA-f8r8 (#645); the 0.4.153 checks stay. Gate: tests 1025 passed, smoke 18/18. Live: npm `latest` 0.4.154 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.154 (version `d3e28c52`, live Wikidata SELECT ok), MCP Registry 0.4.154 `isLatest`. npm: 0.4.153 deprecated with the usual message (140 of 141 deprecated; only 0.4.154 is not). PR #646 merged (squash `03b9448`).

### Traqula 1.7.0 (GHSA-8cxp-rjmh-f2jq)

Issue #644 (bjornhagstrom): Traqula 1.7.0, released 2026-12-22, fixes the super-linear lexing behind GHSA-f8r8 (upstream advisory GHSA-8cxp-rjmh-f2jq, High, `@traqula/rules-sparql-1-1 < 1.7.0`; reported by bjornhagstrom, fix by a Traqula maintainer). `@traqula/parser-sparql-1-1` `^1.6.0` to `^1.7.0`, which brings `rules-sparql-1-1` 1.7.0; `core` stays 1.6.0 (no newer release). The 0.4.153 checks (shortened copy, escape refusal, 6,000-character cap) stay as a second layer. Checked: the 637 real queries from Worker telemetry (`tmp/sparql-fix/queries.jsonl`) give the same verdict and the same message as with 1.6.0 (621 accepted, 16 refused); tests 1025 passed, `sparql-parse-cost` 162 passed, smoke 18/18; Node HTTP and `wrangler dev`: Wikidata SELECT returns rows, updates and escapes refused. Worker bundle 818 KB minified. PR #645 merged (squash `f1d66a5`); Greptile: no findings.

## 2026-12-17

### GHSA-vqff-r82h-9crc: community improvement merged

github/advisory-database#12762 merged by GitHub on 2026-12-17 20:42 UTC. The global record now lists the fix commit `3b827af` and the tag `v0.4.112` among its references. Global DB still holds 7 advisories for `@aborruso/ckan-mcp-server`.

### GHSA-f8r8-9xc2-vf2c published

High, reported by bjornhagstrom: since 0.4.152 the SELECT check of `sparql_query` could take super-linear time on some short queries (regression of the GHSA-2j83 fix, root cause in the SPARQL parser). Fixed by #641 in 0.4.153; the reporter reviewed the fix in the advisory's private fork. The advisory leaves out the triggering inputs until the parser is fixed upstream, at the reporter's request; the reporter filed the root cause with the parser's maintainers. CVE requested via API before publication, not yet assigned. `SECURITY.md` updated.

### v0.4.153

What changes for a caller: `sparql_query` answers the SELECT check in bounded time. A query longer than 6,000 characters, counting each run of blanks as one, is refused with a message giving the limit, and so is one with codepoint escapes (`\uXXXX`, `\UXXXXXXXX`), with a hint to write the character itself; every other query is checked and sent as before (#641). Gate: tests 1025 passed, smoke 18/18. Live: npm `latest` 0.4.153 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.153 (version `7fd5c932`). MCP Registry: 0.4.153 `isLatest`. npm: 0.4.152 deprecated with the usual message (139 of 140 deprecated; only 0.4.153 is not).

### `sparql_query`: bounded SELECT check

`validateSelectQuery()` parses a shortened copy of the query: each run of blanks becomes one character (a newline if the run holds a line break), codepoint escapes (`\uXXXX`, `\UXXXXXXXX`) are refused with a message asking for the character itself, and a copy over 6,000 characters (`SPARQL_MAX_PARSE_LENGTH`) is refused before parsing. The caller's query is still the one sent. The limit is stated in the tool and `query` descriptions. Checked: new `tests/unit/sparql-parse-cost.test.ts`, 892 passed, smoke 18/18, `tsc` clean; 637 real queries from Worker telemetry give the same verdict as 0.4.152 (longest about 3,150 characters, none with escapes); Node HTTP and `wrangler dev`. PR #641 merged (squash `34a867e`); 1 Greptile finding (test file style: double quotes, `.js` import) fixed and thread resolved. Not released yet.

## 2026-12-16

### GHSA-vqff-r82h-9crc: community improvement approved

github/advisory-database#12762, opened by ranjiGT, adds the fix commit `3b827af` and the tag `v0.4.112` as references to the global advisory (CVE-2026-76894, DataStore Table UI postMessage origin). Checked: `3b827af` changes `src/resources/datastore-table-ui.ts` and is first contained in `v0.4.112`. Confirmed in a PR comment and approved as maintainer at the author's request. Merge is up to GitHub's Security Curation Team.

### GHSA-2j83-v84p-hjfq published

High, reported by 0xluk3 (Lukasz Mikula, Monethic): `sparql_query` is advertised as read-only and SELECT-only, but only checked that the word `SELECT` appeared, so a SPARQL Update with a `SELECT` subquery passed and was sent to the endpoint. Fixed by #639 in 0.4.152 (Traqula parser, only a single SELECT accepted); the reporter reviewed the fix. CVE requested via API before publication, not yet assigned. `SECURITY.md` updated. npm: versions 0.4.130 to 0.4.151 deprecated with the same message as on 2026-11-08 (138 deprecated in all; only 0.4.152, `latest`, is not).

### v0.4.152

What changes for a caller: `sparql_query` parses the query and accepts only a single `SELECT`; CONSTRUCT, ASK, DESCRIBE and SPARQL Update are rejected with "Only SELECT queries are supported", invalid SPARQL with the parser's message (#639). Gate: tests 863 passed, smoke 18/18. Live: npm `latest` 0.4.152 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.152 (version `fbddaf88`). Checked on the production Worker: the update with a SELECT subquery is rejected, a Wikidata SELECT with undeclared prefixes returns results. MCP Registry `isLatest` 0.4.152.

## 2026-12-15

### `sparql_query`: the query is parsed, only SELECT is accepted

`validateSelectQuery()` now parses the query with Traqula (`@traqula/parser-sparql-1-1` 1.6.0) and accepts only a single `SELECT` query: CONSTRUCT, ASK, DESCRIBE, any SPARQL Update and text that is not SPARQL 1.1 are rejected, and a parse error carries the parser's message. Prefixes that endpoints predefine and queries use undeclared (`wd:`, `wdt:`, `bif:`, `rdfs:`) are declared with a placeholder IRI and the parse retried, up to 32. The parser is built once, on first use (building takes 30-50 ms, parsing a few). Traqula rather than `sparqljs`: same results, but `sparqljs` is deprecated on npm and its repository archived since February 2026, pointing to Traqula. Checked: 9 new tests, 863 passed; HTTP e2e on Node and `wrangler dev` (Wikidata SELECT ok, update rejected); 637 distinct real queries from Worker telemetry, 4 previously accepted now rejected, all invalid SPARQL (3 with `&lt;` for `<`, 1 two queries concatenated). Worker bundle 575 to 835 KB minified. Traqula is a devDependency: esbuild bundles it, so installs never fetch it and its Node engine range (`^20.19.0 || >=22.12.0`) does not reach users; the bundled parser runs on Node 20.5.1. PR #639 merged (squash `b112658`); 1 Greptile finding (Traqula engine range vs `>=18.17.0`) fixed by making Traqula a devDependency. Not released yet.

### Worker telemetry: `content_recent` and accent retry

The Worker log line now carries `content_recent` and `content_recent_days` when a call passes them, and `ckan_package_search` records `accent_retry`: `used` when the accent-stripped retry found results, `empty` when it found nothing too, absent when no retry ran. The archiver keeps the three fields in `data/worker_events_flat.jsonl`. Purpose: count searches restricted to recent datasets and measure whether the accent retry ever helps (question open on #636). Checked with `wrangler dev`: `università` 7 days -> `empty`, `identità` on dati.lazio.it -> `used`, `città` -> absent. Tests 854 passed, Python 10 passed. PR #638 merged (squash `8f2c6ba`); 1 Greptile finding (field definitions in `data/README.md`) fixed. Worker deployed (version `6d2919ad`, npm unchanged at 0.4.151); `wrangler tail` on production shows `content_recent`, `content_recent_days` and `accent_retry` (`empty` for `università` 7 days, `used` for `identità` on dati.lazio.it). First archived records at the next archiver run.

### v0.4.151

Released the same day as #636 by explicit decision (fourth exception to the release cadence rule). What changes for a caller: a `ckan_package_search` with `content_recent` and an accented `q` that finds nothing no longer returns all-dates results through the accent-stripped retry; the retry keeps the date clause, and `effective_query` (JSON) and **Effective Query** (markdown) report the query that ran (#635, #636). Gate: tests 851 passed, smoke 18/18. Live: npm `latest` 0.4.151 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.151 (version `4f8b0ec1`), MCP Registry `isLatest` 0.4.151. Checked on the production Worker: `città`, `content_recent_days: 1` gives 0 (was 3483), plain `città` 3483. First registry publish failed (exit 1) a minute after npm publish, before npm served the version; second run ok.

### #636 merged: accent fallback keeps the `content_recent` clause

Fixes #635, reported and fixed by bjornhagstrom. When a `content_recent` search with an accented `q` found nothing, the accent-stripped retry was built from the bare `q`, dropped the date clause and returned all-dates results. The retry now strips accents from the composed query, applies `convertNowForExtraFields` like the first request, and JSON `effective_query` / markdown report the query that ran. New test `tests/integration/package-search-accent-fallback.test.ts`. Checked: tests 851 passed, HTTP e2e on dati.gov.it (`città`, 1 day: 0, was 3483). Squash `1daefce`. Not released yet.

## 2026-12-10

### GHSA-cgp2-8vrx-jghw published

Low, reported by bjornhagstrom: the HTTP reason phrase sent by an upstream server was reflected whole in tool error messages (incomplete fix of GHSA-6f9w). Fixed by #633 in 0.4.150; the reported proof of concept, run against the npm package, no longer reflects the phrase. No CVE requested. `SECURITY.md` updated.

### v0.4.150

Released the same day as #633, v0.4.148 and v0.4.149, by explicit decision (third exception to the release cadence rule on 2026-12-10). What changes for a caller: when a portal, SPARQL endpoint, the MQA API or datashades.info answers an HTTP error, the message names the standard phrase for the status instead of the server's own text (#633); CKAN's and the SPARQL endpoint's reasons are unchanged. Gate: tests 845 passed, smoke 18/18. Live: npm `latest` 0.4.150 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.150 (version `a7ae4d5a`), MCP Registry `isLatest` 0.4.150. Checked on the production Worker: www.istat.it 404 and Wikidata 400 with the standard phrase, dati.gov.it search normal.

### Standard status phrases in error messages (PR #633, merged `7c327d3`)

When a portal, SPARQL endpoint, the MQA API or datashades.info answers a non-2xx status, the error names the standard phrase for that status (`httpStatusPhrase` in `src/utils/http.ts`) instead of the one the server sent; an unassigned status reads "Unknown error". CKAN's own error reason and the SPARQL endpoint's reason are unchanged. Checked: 8 new tests (red before), 845 passed; Node HTTP and `wrangler dev` on www.istat.it (404), dati.gov.it (missing dataset and a normal search) and Wikidata (400).

### README: `.dxt` install and update note

The README had no section on the Claude Desktop extension file, though `openspec/specs/dxt-packaging` requires one. Added under Claude Desktop: download from the latest release, double-click; the extension runs the bundled server (`manifest.json`: `${__dirname}/server/index.js`), so it never updates itself, and versions before 0.4.147 are covered by published advisories. Prompted by the advisory review: for the 11 advisories still outside GitHub's database, a `.dxt` user gets no alert from anywhere.

### Advisories pointing at unreleased versions

agent-audit-kit PR #1316 (a security scanner adding a rule for CVE-2026-76812) noted that GHSA-vmrr-v4xp-42cx gives 0.4.110 as patched, a version never published. Checked all 18 published advisories against npm: 8 of those published on 2026-07-09 gave 0.4.109, 0.4.110 or 0.4.111, none of which exists (no tag, nothing on npm; 0.4.108 is followed by 0.4.112). Patched via the API to `< 0.4.112` / `0.4.112`: GHSA-vmrr, 38f8, q5gv, 3369, c499, v3j5, 83x6, 78x9. GitHub's reviewers had already set 0.4.112 for 83x6 and 78x9 in the global database; the other six are still in the review queue. Severity, CVE and state unchanged; all 18 now give a version that exists on npm. `SECURITY.md` updated to match, with a note on the gap.

### Weekly GitHub usage report (`scripts/github_usage.sh`)

New script: code changed in the last N days (default 7) that contains strings only this project has (npm package, MCP Registry name, Worker URL, User-Agent `CKAN-MCP-Server/1.0`, `escapeForTextWrapping`), issues and PRs mentioning it, new forks with their own commits. Vulnerability databases citing the advisories are counted, not listed; failed or capped searches are listed under "Incomplete" and the script exits 1. Greptile review: PRs were missing without `--include-prs`, and the old 100-result limit cut the package search (155 hits). First run (2026-12-03 to 2026-12-10): openTdataCH/swiss-transport-mcp#10 asks to port the DataStore tools from this server; nt-neil/shentu#418 is an MCP benchmark PR; two forks with no own commits; no copies of the source found.

### v0.4.149

Released the same day as #629 and #630 and as v0.4.148, by explicit decision (second exception to the release cadence rule on 2026-12-10). What changes for a caller: when a portal refuses a SQL function in `ckan_datastore_search_sql`, the hint names its rewrite (`FILTER` → `COUNT(CASE WHEN ...)`, `NULLIF`/`COALESCE` → `CASE WHEN`, `CAST` → `::`, `TRIM` → `btrim`, `EXTRACT` → `date_part`) and asks to test one query before a batch (#629); `ckan_status_show` reports a portal online, with its dataset count, when only `status_show` is blocked, as on data.gov.uk (#630). Gate: tests 837 passed, smoke 18/18. Live: npm `latest` 0.4.149 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.149 (version `178c92ca`), MCP Registry `isLatest` 0.4.149. Checked on the production Worker: Montréal `FILTER` refused with the `COUNT(CASE WHEN ...)` rewrite, which returns 16,966 (#629); data.gov.uk online with 61,365 datasets, dati.gov.it normal status (#630).

### `ckan_status_show` when only `status_show` is blocked (issue #628, PR #630, merged `294145e`, not released)

data.gov.uk answers an nginx 403 to `status_show` alone while `package_search` works (61,365 datasets); the tool called it "offline or not a valid CKAN instance". On a 403 or 404 from `status_show` it now makes one `package_search` with `rows: 0`: if that answers, the portal is reported online with its dataset count and a note that the status endpoint is unavailable (not an error); if it fails too, the old message stays. Migration notices keep precedence; other statuses are not probed. Checked: tests 825 passed; Node HTTP and `wrangler dev` on data.gov.uk (online, 61,365), example.com (not CKAN, unchanged), dati.gov.it (normal status, unchanged).

### Rewrite hints for refused SQL functions (issue #627, PR #629, merged `dbe5bc2`, not released)

Worker telemetry: 70 `Not authorized to call function X` on `datastore_search_sql` since 2026-10-27 on 6 portals, often in parallel batches (24 `trim` in 4 s on Montréal). The 403 hint now names the rewrite for the function in the error: `FILTER` → `COUNT(CASE WHEN ... THEN 1 END)` (not `SUM`, which gives NULL on no rows; Greptile finding), `NULLIF`/`COALESCE` → `CASE WHEN`, `CAST` → `::`, `TRIM` → `btrim`, `EXTRACT` → `date_part`, each checked live on donnees.montreal.ca (refused, rewrite runs), and asks to test one query before a batch. Unknown functions keep the generic advice. Checked: tests 829 passed; Node HTTP and `wrangler dev` on Montréal.

### v0.4.148

Released the same day as #622, #623 and #625, by explicit decision (exception to the release cadence rule; #617 had waited since 2026-11-26). What changes for a caller: a `server_url` ending in `/api/3/action`, `/api/3` or `/api` now works instead of answering 404 (#617); a wrong address gets a hint to check `server_url`, both when it answers 404 to `package_search` (#623) and when it answers 200 with something that is not CKAN, such as an HTML or WAF page (#625, replaces the generic "success=false"); on the full-text row limit (open.canada.ca) SQL `ILIKE` is offered only if the portal exposes it (#622). Gate: tests 821 passed, smoke 18/18. Live: npm `latest` 0.4.148 with provenance (visible about 5 minutes after the workflow), GitHub release (DXT + skill), Worker `/health` 0.4.148 (version `d020f1a1`), MCP Registry `isLatest` 0.4.148. Checked on the production Worker: Messina with `/api/3/action` 114 results (#617), www.istat.it 404 hint (#623), Messina wrong path HTML hint (#625), open.canada.ca 409 conditional SQL hint (#622).

### Non-CKAN 200 answers (issue #624, PR #625, merged `f6df426`, not released)

A 200 answer without the CKAN `success` field (HTML page, WAF challenge, non-JSON, other JSON, empty) no longer reports "CKAN API returned success=false". New `CkanNotApiError` in `makeCkanRequest` names only the kind of answer (`describeNonCkanBody`, never the body: GHSA-6f9w), and `formatCkanError` points at `server_url`, another platform or a block on automated clients. Real CKAN `success: false`, the Anubis retry and portal migration notices are unchanged; a second Anubis challenge now reads as an HTML page. Checked: tests 821 passed; live Node HTTP and `wrangler dev` on dati.comune.messina.it with a wrong path (SafeLine page) get the new hint, the right path and the www.istat.it 404 are unchanged. Error telemetry still classes it as `other`.

### Error hints: conditional SQL and `package_search` 404 (PRs #622 and #623, merged `0dc8ce9` and `17196f1`, not released)

First contributions by brevitywithorion (AI-assisted, disclosed). #622 (fixes #614): on the full-text row limit (409, open.canada.ca) the hint leads with column-scoped `q`, `limit: 0` and `filters`, and offers SQL `ILIKE` only "if the portal exposes `ckan_datastore_search_sql`" (open.canada.ca answers "Action name not known"). #623 (fixes #615): a 404 on `package_search` now says the CKAN search endpoint was not found at this address and to check `server_url`; it applies to every tool calling that action. Checked both merged together: tests 816 passed, live Node HTTP on open.canada.ca (409 hint) and www.istat.it (404 hint, markdown and JSON, also `ckan_find_relevant_datasets`). The 404 hint only shows on hosts outside `src/portals.json`, since registered hosts are remapped to their API URL. Not covered: a host answering 200 with a non-CKAN page (e.g. dati.comune.messina.it with a wrong path) still gets the generic "success=false" hint (#624).

## 2026-11-26

### `server_url` with the API path (PR #617, merged `fead8c9`, not released)

Found in Worker telemetry: since 2026-11-01, 6 calls passed `.../api/3/action`, `.../api/3` or `.../api/` as `server_url`, and 5 got a 404 because the path was appended twice. New `stripApiPath` drops that suffix in `makeCkanRequest`, `getPortalActionBase` and `normalizePortalUrl` (dataset and organization links). Checked live on Node HTTP and `wrangler dev`: Messina with `/api/3/action` 404 before, 3 results after (same as the plain URL); opendata.swiss with `/api` 26. Greptile found that configured portals lost their link template (`getPortalConfig` now strips the path too); tests 815 passed. Other telemetry follow-ups of the same analysis in `docs/future-ideas.md` (local file).

### v0.4.147

Released the same day as the fix, by explicit decision (exception to the release cadence rule). Live: npm `latest` 0.4.147 with provenance (visible on npm about 5 minutes after the workflow, two registry publishes rejected with 404 in between), GitHub release (DXT + skill), Worker `/health` 0.4.147 (version `8aaf8a14`, `sparql_query`, `ckan_find_portals`, `ckan_package_search` with facets checked live), MCP Registry `isLatest` 0.4.147. Both advisories published 2026-11-26 07:27 UTC (Medium, package `@aborruso/ckan-mcp-server`), CVEs requested and not yet assigned; added to SECURITY.md. The Workers fetch-branch cap moved to "when next touching `makeCkanRequest`" (low impact, no advisory).

### Security fixes for GHSA-3x8h and GHSA-r5rr (PR #616, merged `55e6f57`)

Two reports by adityasunny06help-coder, both verified in the v0.4.146 code. GHSA-3x8h: `sparql_query` read the endpoint's answer with an unbounded `response.json()`; now it rejects a declared `Content-Length` over 8 MiB and streams the decoded body with the same cap, so a gzip bomb stops too (tested with real undici fetch and a gzip body under 1 MiB that inflates to 16 MiB). GHSA-r5rr: incomplete fix of CVE-2026-76895. `sanitizeInline` now covers `ckan_package_search` notes and facets, `ckan_status_show` fields, `ckan_organization_list` names, SPARQL variables and cells, and, found in the sweep, `ckan_package_show` mimetype and access-service endpoints and `ckan_analyze_datasets` errors. New `markdownLink` for the `ckan_find_portals` table: brackets escaped in the text, http(s) only, parentheses percent-encoded in the target (portal URLs now end with `/`). Greptile review (PR #616) found three more, fixed in `68c5846`: the refused SPARQL body is now cancelled, `markdownLink` escapes backslashes (before `sanitizeInline`, so its `\|` stays intact) and encodes `|` in the target. Gate: tests 806 passed, smoke 18/18, live Node HTTP and `wrangler dev`. Not touched: the Workers fetch path in `makeCkanRequest` buffers the whole body before its size check when `Content-Length` is missing.

## 2026-11-23

### v0.4.146

Ships #611. For callers: when datashades.info does not answer, `ckan_find_portals` answers from the last good portal list (up to 7 days old) with the line "portal list from <date>, datashades.info did not answer" (`note` in JSON), instead of failing; concurrent calls share one download of the 22 MB registry. Released the same day as the merge and as v0.4.145, by explicit decision (exception to the release cadence rule). Gate: tests 792 passed, smoke 18/18. Live: npm `latest` 0.4.146 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.146 (version `292854da`); `ckan_find_portals` on the public Worker answers from the live registry (945 active portals, Markdown and JSON); MCP Registry `isLatest` 0.4.146. Still open from #610: the fallback on the Worker (7-day entry across isolates) can only be seen when datashades.info fails; watch telemetry for the stale-date line.

### #611 merged: last good portal list (closes #610)

By effectustasi. `ckan_find_portals` keeps a second cache entry (`datashades-portal-list-last-good-v1`, 7 days) and serves it, with the line "portal list from <date>, datashades.info did not answer", when a refresh fails; concurrent calls share one refresh. Greptile P1 confirmed and fixed on the branch (`7e30e43`): a 200 without a `portals` array, or with no active portal, now throws instead of overwriting the last good copy with an empty list (3 tests, failing without the fix). Squash-merged as `856e8ce`; on main tests 792 passed. Not released. Open from #610: after deploy, check on the Worker that the 7-day entry survives across isolates, and a live check.

### v0.4.145

Ships #603, #606, #607, #608, #609. For callers: `CKAN_AUDIT_LOG` (`full` default, `minimal`, `off`) trims or turns off the stderr audit lines, by Nathan Storey (#606, closes #602); `ckan_datastore_search` accepts a column-scoped `q` object and hints at it on the full-text row limit (#603); a DataStore SQL error on an unquoted column says to double-quote it, and a bare `*` in package search becomes `*:*` (#608); the hosted Worker sends fair-use `instructions` (#607) and limits `/mcp` to 200 requests per minute per IP (#609). Released the same day as the #606 merge, by explicit decision (exception to the release cadence rule), since Nathan moves his pin to it. #611 (last good portal list) not included. Gate: tests 786 passed, smoke 18/18. Live: npm `latest` 0.4.145 with provenance, GitHub release (DXT + skill), Worker `/health` 0.4.145 (version `e9767a47`, rate limit binding listed), MCP Registry `isLatest` 0.4.145.

### #606 merged (`CKAN_AUDIT_LOG`)

Checked on the branch at `dbdd526` before merge: build ok, tests 786 passed; Node HTTP against dati.gov.it with `server_url` `https://user:pass@www.dati.gov.it/opendata?x=segreto#frag`: `full` logs the URL as given with `q`, `minimal` logs `https://www.dati.gov.it/opendata` without `q`, `off` writes no line. The `success=false` line was not seen live (dati.gov.it answers 404 for a missing dataset), only in unit tests. Greptile re-review on `dbdd526`: no findings. Both Copilot threads answered and resolved. 17 `claude.yml` runs awaiting approval (fork PR events, job would skip without `@claude`) deleted. Squash-merged as `63deb9b`.

## 2026-11-21

### Next release waits for #606

No release today (one-day rule, #608 merged today). v0.4.145 goes out after #606 (`CKAN_AUDIT_LOG`, Nathan Storey) is merged, with #603 and #608: Nathan moves his pinned copy to the release that carries the setting.

### Hosted endpoint: per-IP rate limit

`/mcp` on the Worker now allows 200 requests per minute per IP (`CF-Connecting-IP`), through the Workers Rate Limiting binding (`[[ratelimits]]` `MCP_RATE_LIMITER` in `wrangler.toml`); beyond that it answers HTTP 429 with a JSON-RPC error that points to a local install or the CKAN API. Fails open if the binding is missing or throws. Threshold from the Observability API, 2026-11-14/21, ~138k requests counted per IP per minute: assistants peaked at 105 (Claude Desktop), claude.ai connectors at 14 per IP over 97 IPs; abuse at 465 (`curl` script), 764 (daily scanner) and 3,620 (the 2026-11-20 scraper). Count is approximate and per Cloudflare location. Tests: `tests/integration/worker-rate-limit.test.ts` (4). `wrangler dev`: 210 requests from one IP → 200 ok, 10 × 429; another IP still 200. README fair-use paragraph mentions the limit. Deployed (version `42cba9f5`): the deploy lists `env.MCP_RATE_LIMITER (200 requests/60s)`, so the free plan has the binding. Live: 300 parallel requests in 3 s all passed; a following 800 in 13 s gave 563 × 200 and 237 × 429, so the count lags and a burst can pass well over 200 before it bites (Cloudflare: counts are eventually consistent). Also live: `q: "*"` on dati.gov.it 74,694 results, the SQL quoting hint on dati.regione.umbria.it.

### SQL column quoting hint, bare `*` in package search

From Worker telemetry (2026-11-18/21). `ckan_datastore_search_sql`: a 409 whose reason is `UndefinedColumn` or a syntax error now says to double-quote column names with capitals, spaces or accents, and to read the exact names with `limit: 0`; 23 such errors in three days, almost all unquoted columns (`SELECT Comune`, `SELECT Luogo di nascita`). The tool description says it too. `ckan_package_search`: `q` of `*` or empty becomes `*:*` (`normalizeMatchAll`), since a bare `*` returns 0 on CKAN (dati.gov.it, open.canada.ca, datos.gob.cl). Tests 770 passed. Live with Node HTTP: `q: "*"` on dati.gov.it 74,694 results (was 0); unquoted `Sezione` and `Denominazione struttura` on dati.regione.umbria.it get the new hint, quoted `"Sezione"` answers.

### Hosted endpoint: fair-use MCP instructions

The Worker now sends MCP `instructions` at initialize (`HOSTED_ENDPOINT_INSTRUCTIONS` in `src/server.ts`, passed by `src/worker.ts` to `createServer`): shared instance for interactive use, no bulk downloads, catalog crawling or parallel batches, suggest a local install or the CKAN API for bulk access. stdio and Node HTTP send none. It is advice to the model, not a limit: a script like the 2026-11-20 one ignores it. Tests 757 passed (2 new in `tests/unit/server-instructions.test.ts`). Checked with `wrangler dev` (instructions present, search still answers) and Node HTTP (`instructions` null).

### Hosted endpoint: fair-use note

On 2026-11-20, 13:30-16:37 UTC, one client (`Go-http-client/2.0`, a single residential network) crawled dati.puglia.it through the public Worker: in about 40 seconds, 1,317 `ckan_datastore_search` and 608 `ckan_list_resources` calls, one resource or dataset each. 1,466 requests hit the free-plan CPU limit (10-14 ms each), and Cloudflare sent the "CPU time limit" email. None since then (Observability API, last 48 h). README and `.readme-npm.md` now say the hosted endpoint is for trying the server and interactive use, not bulk work. Open: the archive has no tool calls for 13-16 UTC that day although the API shows successful requests from the same client, to check in the archiver.

## 2026-11-18

### Issue #574: column-scoped `q` in `ckan_datastore_search`

The portal's error message already reached the caller since #578 (existing tests on axios and fetch green). New: `q` also accepts an object `{"column": "word"}`, sent to CKAN as JSON, which restricts full-text search to one column; when a portal answers 409 "Full text search is not supported" (open.canada.ca, ckanext-canada row limit) the hint suggests that form first, then `filters` or SQL `ILIKE`. Tests 755 passed (3 new in `tests/integration/datastore-q-column.test.ts`). Live on open.canada.ca resource `027ee7f8-...`, Node HTTP and `wrangler dev`: string `q` → 409 with message and new hint; column `q` → 31,481 records.

## 2026-11-17

### v0.4.144

Ships #600. For callers: a CKAN tool pointed at data.europa.eu (any of its URLs) now says it is not a CKAN portal and to use `sparql_query` on `https://data.europa.eu/sparql`, instead of a bare 404; `ckan_find_portals` accepts `response_format: "json"`. Released the same day as the change, by explicit decision (exception to "Release Cadence"). Tests 752 passed, smoke 18/18. Live: npm `latest` 0.4.144 with provenance, MCP Registry `isLatest`, GitHub release (DXT + skill), Worker `/health` 0.4.144; on the public Worker `https://data.europa.eu/data` returns the not-CKAN notice and `ckan_find_portals` returns JSON.

### Worker telemetry: data.europa.eu, find_portals response_format

From telemetry 2026-11-13/17 (1,638 calls, 135 errors). `src/portals.json` marks data.europa.eu as not CKAN (`migrated` notice): CKAN tools on any of its URLs now say so and point to `sparql_query` with `endpoint_url https://data.europa.eu/sparql`, instead of a bare 404 or `success=false` (15+ failures). `ckan_find_portals` accepts `response_format` (`json` returns `{portals}`, errors stay JSON); it was the only tool without it, and 2 calls were rejected. Tests 752 passed, smoke 18/18 (17/18 on a first run, not reproduced); e2e on Node HTTP and `wrangler dev`.

## 2026-11-15

### v0.4.143

Ships #598. For callers: `ckan_find_portals` accepts a `language` filter again (it failed for every language); data.gov.au works through any of its URLs, and Data.NSW (`data.nsw.gov.au`) is configured; "Full JSON metadata" links and `api_json_url` point at the API the request really used. Tests 743 passed, smoke 18/18. Live: npm `latest` 0.4.143 with SLSA provenance, MCP Registry `isLatest`, GitHub release (DXT + skill), Worker `/health` 0.4.143; on the public Worker `language: "it"` lists portals and `https://data.gov.au` returns 908 results for `bushfire`.

### find_portals language filter, data.gov.au API path

From the Worker telemetry (2026-11-12 to 2026-11-15, ~900 calls), each reproduced live. `ckan_find_portals` failed on every `language` filter with `Cannot read properties of null (reading 'toLowerCase')`, reported as "Could not fetch portal list": 3 of 945 active datashades.info portals have no `locale_default`; the filters now read null fields as empty. data.gov.au was unreachable through any URL: requests are routed by hostname and `portals.json` pointed at `https://data.gov.au`, whose `/api/3` answers 404; the API is under `/data` (6 failed calls by one client on 2026-11-14). `api_url` is now `https://data.gov.au/data`, and Data.NSW (`data.nsw.gov.au/data`) is added. The "Full JSON metadata" links and `api_json_url` are built on the routed base (`getPortalActionBase`), so `https://data.gov.au` no longer links a 404. Tests 743 passed; HTTP e2e on Node and `wrangler dev`.

## 2026-11-12

### v0.4.142

Ships #596. For callers: no change to tools, inputs, outputs or limits. A real Axios regression test now checks that `CKAN_PRIVATE_HOSTS` reaches the agents' DNS lookup and that changing the list takes effect on the next lookup. A redundant local variable was removed. Maintenance-only release, published the same day as the change as an explicit exception requested by the maintainer. Gate: tests 739 passed, 6 skipped; smoke 18/18; built Node HTTP server returned a live dataset search on dati.gov.it.

### v0.4.141

Ships #593 and #594. For callers: `sparql_query` accepts a one-line SELECT whose IRIs contain `#` (e.g. `PREFIX rdfs: <...rdf-schema#> SELECT ...`, refused before as "Only SELECT queries"); a failed query reports the endpoint's own reason instead of a bare `Bad Request`, and a timeout says so; the DataStore SQL 403 hint suggests `"col"::float` instead of `CAST`. #594 is internal, no change for callers. Released the same day as #593, as an explicit exception to the release cadence rule, at the maintainer's request. Gate: tests 738 passed, smoke 18/18.

### safe-http.ts reads no configuration (#594)

Second and last step of path B (#590), by @bjornhagstrom; further steps declined in #590. `src/utils/safe-http.ts` no longer reads `process.env` or names CKAN: `http.ts` reads the `CKAN_*` settings (size caps at load, the rest per call, per redirect hop, per DNS lookup, as before) and passes them in; same 20 exports from `utils/http.js`, same messages, no test changed. `warnIfPrivateHostsOverHttp` and `assertHttpAllowlistConfigured` move verbatim to `http.ts`. No behaviour change, not yet released. Checked after merge with #593: build and Worker build ok, tests 738 passed, 6 skipped.

### SPARQL validation, endpoint errors, CAST hint

From the Worker telemetry (2026-11-09 to 2026-11-12), each reproduced live. `sparql_query` no longer reads a `#` inside an IRI or string as a comment: `PREFIX rdfs: <...rdf-schema#> SELECT ...` on one line was refused as "Only SELECT queries" (10 Wikidata calls). A failed query now carries the endpoint's own reason, read from the first 4 KB of the body (Wikidata `Encountered "(" at line 1, column 68.`, Virtuoso `syntax error at '(' ...`) instead of a bare `Bad Request`; HTML pages are left out. A timeout says so instead of "The operation was aborted", and the telemetry files both under `timeout` and `upstream_http` rather than `other`. The DataStore SQL 403 hint names `"col"::float` for `CAST` (Québec: `::` 36 rows, `CAST` 403). Tests 736 passed; HTTP e2e on Node and `wrangler dev`.

### v0.4.140

Ships #591. For callers: nothing changes - same tools, inputs, outputs and limits. Internal only: the SSRF guards and size caps now live in `src/utils/safe-http.ts`, separate from the CKAN client. Released at the maintainer's request. Gate: tests 726 passed, smoke 18/18; HTTP e2e on Node and `wrangler dev` (live calls ok, private IPs and off-allowlist hosts refused).

## 2026-11-11

### Split HTTP safety out of utils/http.ts (#591)

First step of path B (#590), by @bjornhagstrom. SSRF guards, response and decompression size caps and `safeFetch` move verbatim to the new `src/utils/safe-http.ts`; `http.ts` keeps the CKAN-specific part (`makeCkanRequest`, errors, audit log, cache) and re-exports the moved names, so no import changes. No behaviour change, not yet released. Checked after merge: `--color-moved` shows only import/re-export lines, a header comment and four added `export`; build ok, tests 726 passed, 6 skipped.

## 2026-11-09

### v0.4.139

Ships #587. For callers: the server can now read a CKAN on localhost or an intranet, by naming the host in `CKAN_PRIVATE_HOSTS` (before: "Access to localhost is not allowed"). Nothing changes for anyone who does not set it. Released the same day as the merge, as an explicit exception to the release cadence rule.

### CKAN_PRIVATE_HOSTS (#587)

Opt-in list of host names the CKAN tools may reach on loopback, RFC 1918 and IPv6 unique-local addresses, for a CKAN on localhost or an intranet. Off by default; `sparql_query` stays closed. Checked before merge: tests 726 passed, HTTP e2e against a local fake CKAN.

### Contributing: reply to review comments thread by thread

`CONTRIBUTING.md` and `AGENTS.md` now ask contributors to answer each inline review comment in its own thread, with the fixing commit or the reason for not changing the code.

## 2026-11-08

### v0.4.138

Ships #585. For callers: wildcards in boolean searches work (`abbandon* AND scolast*` on dati.gov.it, 0 -> 9); `ckan_datastore_search_sql` runs queries too long for a URL; a portal Cloudflare cannot reach gets the "Portal unreachable" hint instead of `<none>` or an empty reason.

### Search wildcards, 414 on long SQL, Cloudflare 52x

From the Worker telemetry (2026-10-27 to 2026-11-08), each reproduced live. `escapeForTextWrapping` no longer escapes a `*` after a term or a `?` inside one: `abbandon* AND scolast*` on dati.gov.it goes 0 -> 9 on both search tools; a `?` ending a term stays escaped, as punctuation. Review follow-up: adjacent wildcards count as one run (`text:(sc??la AND abb??don*)` 10, escaped 0). Each run is read once, so a query of 200,000 `*` stays linear. `ckan_datastore_search_sql` retries by POST on 414: a 13,978-character query on donneesquebec.ca. Cloudflare's 520-527 and 530 become a transport failure with the "Portal unreachable" hint, instead of `CKAN API error (522): <none>` or an empty reason (#560). Tests 705 passed, smoke 18/18, HTTP e2e on Node and `wrangler dev`. `wrangler dev` does not answer 530 for an unresolvable host, so that case is covered by unit tests only until it is deployed.

## 2026-11-06

### OpenSpec: active changes reconciled with the code

Archived eight implemented changes and added their specs: `add-effective-query-json`, `mark-migrated-portals`, `add-full-coverage-ranking`, `add-temporal-coverage-package-show`, `add-scheming-fields-package-show`, `add-portal-discovery-tool`, `add-http-cache-layer`, `add-upstream-rate-limiter`. Archived `add-ckan-host-allowlist-env` without specs: superseded by `CKAN_ALLOWED_DOMAINS`. Two specs corrected to match the code: the 3600 s TTL for status actions, and the burst value in the rate limiter's RPS scenario.

Archived as abandoned, without specs and never built: `add-ckan-analyze-dataset-structure`, `add-ckan-analyze-dataset-updates`, `add-ckan-dataset-insights`. `add-ckan-audit-tool` stays active.

Still open in the archived task lists: `CKAN_RATE_LIMIT_*` and the cache variables are not documented in `README.md`, and the cache variables are not in `wrangler.toml`.

### OpenSpec: `add-datastore-source-citation` published

Proposal only, 0/12 tasks, no code yet: both DataStore tools would cite the queried resource and dataset in Markdown and in `structuredContent.sources`.

### v0.4.137

Ships #581. For callers: `ckan_datastore_search_sql` now works on donnees.montreal.ca, accepts a final `;`, and says so when a portal has no SQL endpoint instead of reporting invalid SQL. `ckan_datastore_search` says so when a portal has no DataStore.

### `ckan_datastore_search_sql`: three errors from the telemetry

From the Worker telemetry since 2026-10-27, each reproduced live. The SQL endpoint missing on a portal now gets the hint that says so: open.canada.ca and opendata.transport.vic.gov.au answer 400 `Action name not known`, the tool said "Invalid SQL syntax", and callers rewrote valid queries (14 calls, 14 failures). `datastore_search` on a portal without DataStore (dati.gov.it) gets its own hint for the same reason. A final `;` is removed, because CKAN wraps the query in a subquery where it is a syntax error. A 409 with the reason under `sql:` is retried with POST: donnees.montreal.ca loses the parameter on GET (`sql: Valeur manquante`, 3 calls, 3 failures) and runs the same query by POST (96,360 rows). Checked on Node and with `wrangler dev`.

### v0.4.136

Ships #576, by @bjornhagstrom. For callers: on a portal that uses ckanext-scheming, `ckan_package_show` also returns the schema's other root fields, with their labels. Portals without scheming get the same fields as before, at the cost of one extra request whose failure is remembered.

### `ckan_package_show`: ckanext-scheming root fields

On a portal that uses ckanext-scheming, `ckan_package_show` now asks for `scheming_dataset_schema_show` (for the dataset's own type) and adds the schema's other root fields that have a value, each with its label and the value as stored, as `fields` in JSON and a section in Markdown. On open.canada.ca an "Air quality" dataset gains 22 fields (keywords, contacts, coverage, subject) that were dropped before. Any failure to get the schema means no schema: nothing is added, nothing is reported, and the miss is cached (an hour for 404 and 400, five minutes otherwise). Fields the chosen output already shows are left out; fields it cannot show (for example `author_email` in JSON) are included. Strings over 2000 characters are cut and marked. Issue #575; OpenSpec change `add-scheming-fields-package-show`.

## 2026-11-04

### v0.4.135

Ships #577 and #578. For callers: `ckan_find_relevant_datasets` suggests an OR rewrite on zero results, and the OR tip of both search tools keeps quoted phrases whole; `ckan_find_portals` caches the datashades.info registry for 6 h (5 s → 0.01 s after the first call); CKAN's own error reason now reaches the caller on both Node and Workers, with targeted hints for SQL errors and bot-protection 403s; on Workers the 30 s timeout covers the response body. Telemetry of the demo instance records paging and filter parameters; `PRIVACY.md` describes what it logs. Tests 639 passed, smoke 17/17. Live: npm `latest` 0.4.135 with SLSA provenance, MCP Registry `isLatest` (12:49 UTC), GitHub release (DXT + skill), Worker `/health` 0.4.135. On the public Worker: `ckan_find_portals` 5.2 s then 0.13 s; Milano zero-result query gets the OR tip; quoted-phrase tip intact; Messina SQL 409 and Québec `NULLIF` 403 show CKAN's reason; data.forest.go.th gets the bot-protection hint; plain search unchanged. npm showed the version ~4 minutes after the workflow said published, and the package document stayed cached on 0.4.134 a little longer: a registry publish before that is rejected, so check `registry.npmjs.org/<pkg>/<version>` first.

### `ckan_find_portals` registry cache; CKAN's error reason reaches the caller

From the worker telemetry (2026-10-04 to 2026-11-04) and live checks.

- `ckan_find_portals` downloaded the whole datashades.info registry (22 MB) on every call: 5.1 s median on the Worker. The active portals, reduced to the fields the tool reads (945 portals, ~129 KB), are now cached for 6 h; filters still apply per call. `wrangler dev`: first call 5.45 s, the next ones 0.01 s, also with another country.
- CKAN's own error reason never reached the caller. Worker: on a non-2xx answer only the status text was kept (`Conflict`, `Forbidden`, `Bad Request`; 37 errors since 2026-10-27). Node: the error body is bytes (`responseType: "arraybuffer"`), so `data.error` never existed and every 4xx said `Unknown error`. Both branches now quote CKAN's reason through `extractCkanErrorMessage`, only from a CKAN error body (`success: false` + `error`), one line, max 300 chars; firewall pages and other bodies are not echoed (GHSA-6f9w). Validation errors, which have no `message`, are read field by field (`query: column "x" does not exist`).
- Hints: 409 on `datastore_search_sql` points at the SQL instead of "parameters may conflict"; 403 with a CKAN reason on SQL explains the function/system-table limit (donneesquebec: `Not authorized to call function NULLIF`; its SQL endpoint works); 403 without a CKAN body is bot protection (data.forest.go.th "Just a moment...", gudang.lokadata.id), not a parameter problem. Hint wording avoids "not allowed", which `summarizeToolError` would classify as `not_allowed` (invalid input).
- Review follow-up: error bodies are read through a reader capped at 64 KB (an endless body without Content-Length was read until the timeout); a truncated reason says how many characters were omitted; `summarizeToolError` checks the HTTP status first, so words in the portal reason ("timeout", "not allowed") no longer change the class; `.js` on new imports.
- Tests 639 passed (16 new, all failing on the old code). HTTP e2e on Node and `wrangler dev`: Messina unknown column, Québec `NULLIF`, data.forest.go.th all show the reason and the right hint.

### Worker: fetch timeout covers the body; zero-result tip in `ckan_find_relevant_datasets`

From the search telemetry (events since 2026-10-27, ~1,160 calls). On Workers the 30 s timer was cleared once the headers arrived, so `response.arrayBuffer()` had no limit: on 2026-10-31 two open.canada.ca calls ran 126 s and 134 s and ended with `Network connection lost.`, logged as `error_kind: other` with no hint. The timer now runs until the body is read, and a failed body read becomes a `CkanTransportError` (timeout or `Network error: ...`, with the "Portal unreachable" hint). `ckan_find_relevant_datasets` now gives the OR rewrite tip on zero results, as `ckan_package_search` does: 3 of its 5 zero-result searches were multi-term queries on dati.comune.milano.it; `popolazione residente cittadinanza cinese Cina` returned 0, its OR form 630. Tests 622 passed (5 new, all failing on the old code), HTTP e2e on Node and `wrangler dev`. Review follow-up: the OR tip split quoted phrases (`"made in Italy" fondo` → `"made OR in OR Italy" OR fondo`, in both tools); `buildOrQuery` now keeps them whole and the tip escapes inner quotes. The fixed tip returns 6115 results on dati.gov.it.

### Privacy policy matches what the demo instance logs

`PRIVACY.md` and the README said nothing is logged and no telemetry is sent, untrue for the public Worker since March 2026. Now: a local installation sends nothing (only an audit line on local stderr); the demo instance logs tool-call arguments, search results, outcome and duration, never IP, headers or conversation; records kept 7 days by Workers Observability, archive published in `data/`, so no personal information in demo queries. The website has no privacy statement. Review follow-up: the OR tip keeps a suffix on its phrase (`"open data"~3`) and gives no tip for a lone phrase.

### Telemetry: call parameters; cache key without trailing slash

The Worker log line now carries `page`, `page_size`, `offset`, `distinct`, and `filters`/`fields` as JSON strings capped at 200 characters; the archiver keeps them plus `rows`, which was logged but dropped. Without them 195 repeated `ckan_datastore_search` calls with no cache hit (120 on one open.canada.ca resource in an hour) could not be told from paging. The cache key now uses the server URL without trailing slash: portals in `portals.json` already resolved to one `api_url`, the others were keyed as written (data.forest.go.th arrived in three forms). Checked with `wrangler dev`: the new fields appear on `ckan_datastore_search` and `ckan_package_search` lines.

## 2026-10-29

### v0.4.134

Ships #572. For callers: `ckan_get_mqa_quality` and `ckan_get_mqa_quality_details` read the MQA cache from `/resources/{id}`, the path data.europa.eu recommends, instead of the deprecated `/datasets/{id}`; scores and replies are unchanged. Tests 616 passed, smoke 17/17 (green again: the MQA case had failed for v0.4.132 and v0.4.133 during the data.europa.eu outage). Live on npm (provenance), the MCP Registry (`isLatest`, 09:12 UTC), the Worker (`/health` 0.4.134, both MQA tools 6.85/7.5 on the Roma dataset) and the GitHub release (DXT + skill). The registry JWT from `mcp-publisher login github` now lasts 5 minutes (decoded `exp` - `iat`): login and publish must run in one command.

### MQA: `/resources/{id}` instead of the deprecated `/datasets/{id}`

The MQA cache answers again (2026-10-29 08:51 UTC: every endpoint 200 in under 0.5 s, smoke 17/17, after hanging on per-dataset lookups since 2026-10-27). `ckan_get_mqa_quality` and `ckan_get_mqa_quality_details` now call `/api/mqa/cache/resources/{id}`, the path the cache spec (`openapi.yaml` 6.0.1-SNAPSHOT) recommends; `/datasets/{id}` is marked deprecated, an alias with the same responses. Checked live: same payload on both paths for `c_h501-crm2023` (only the order of distributions differs), same 404 body ("DQV of dataset not found") for an unknown id. Not checked live: the "No v2 metrics found" 404 that triggers the v1 fallback, since every dati.gov.it dataset sampled (60) now has v2 metrics; the spec says responses are unchanged. Tests 616 passed (4 MQA tests fail on the old path), smoke 17/17, HTTP e2e on both tools: 6.85/7.5 for the Roma dataset.

## 2026-10-28

### Daily stats: invalid input counted apart

`worker_daily_calls.jsonl` gains `invalid_input`: failed calls rejected before any portal was contacted, mostly scanners sending dozens of tools in one second with `server_url` `''`, `test`, `{not:a string}`. They are no longer in `errors`, which now measures failures on real portals. Rule: `error_kind` `validation`/`not_allowed` (logged since v0.4.133); older lines inferred from `server`, with `ckan_find_portals` excluded (it takes no server, its 96 failures were real). On the full history `calls` and `ok` are unchanged; since 2026-09-05 errors 754 → 333 errors + 421 invalid input; 2026-10-27: 74 → 11 + 63. Tests in `tests/python/test_worker_daily_stats.py` (fail on the old script); DuckDB is now installed before the tests in `update-telemetry.yml` so they run there.

### v0.4.133

Ships #568. For callers: `ckan_find_portals` works again on the hosted Worker (it failed on every call since at least 2026-09-05); `ckan_status_show` on a site that is not a CKAN API now says so and points at `ckan_find_portals`, instead of telling the caller to call `ckan_status_show`; `open.toronto.ca` works as a server URL in every tool (routed to its CKAN host). Tests 616 passed. Smoke 16/17: same MQA outage as v0.4.132 (per-dataset `/api/mqa/cache/*/{id}` still not answering, `/global` 0.2 s), tagged with `SKIP_RELEASE_GATE=1` on the user's decision. Live on npm (provenance), the MCP Registry (`isLatest`), the Worker (`/health` 0.4.133) and the GitHub release (DXT + skill). Checked on the live Worker: `ckan_find_portals` 945 portals in 4.4 s, 749 ms CPU; `open.toronto.ca` search routed (17 results). MQA outage confirmed from the browser: data.europa.eu's own quality page calls the same `/api/mqa/cache/datasets/{id}` and gets no answer either.

### Telemetry errors: find_portals fixed on Workers, error messages logged, non-CKAN hints

From the error analysis of `worker_events_flat.jsonl` (app errors are logged only since 2026-09-05: 754 of 3,752 calls, 537 of them invalid input from scanners).

- `ckan_find_portals` failed on every Worker call (96/96 since 2026-09-05): it was the only tool calling axios directly, and axios's fetch adapter breaks on Workers ("The 'cache' field on 'RequestInitializerDict' is not implemented"). Now uses `safeFetch`, like MQA; SSRF checks on redirects come with it. Checked with `wrangler dev`: 945 portals, about 5 s (the datashades.info list is 22 MB).
- The worker log line of a failed call now has `error_message` (first 200 chars, one line) and `error_kind` (`validation`, `not_allowed`, `timeout`, `upstream_http`, `unreachable`, `other`, `src/utils/error-telemetry.ts`); the archiver carries both into the flat file. The find_portals failure stayed hidden for weeks because the log only said `error`.
- `ckan_status_show` on a site that is not the CKAN API (47% failure on real URLs: open.toronto.ca, open.ottawa.ca, data.europa.eu/data, ...) told the caller to call `ckan_status_show`. It now says the site may not run CKAN or keep the API on another host, and points at `ckan_find_portals`. `open.toronto.ca` is routed to its CKAN host `ckan0.cf.opendata.inter.prod-toronto.ca` via `portals.json`.
- Tests 615 passed (+14, each new test fails without its fix), Python tests 5.

## 2026-10-27

### Archiver: empty result lists for zero-result searches

Manual archiver run on a scratchpad copy (7 live events): search fields reach `worker_events_flat.jsonl`, but a zero-result search came in with `result_ids`/`result_names` null, since the Observability API drops empty arrays from `source`. `flatten()` now restores `[]` whenever `result_count` is present, so "0 results" stays distinct from "not a search". Rechecked on a fresh copy: `zzqxkwvnonesiste` → `result_count` 0, lists `[]`. Tests in `tests/python/test_worker_telemetry_archiver.py` (stdlib `unittest`: zero count with omitted lists, non-empty lists, non-search event, field set); the zero-count case fails on the previous `flatten()`. They run in `update-telemetry.yml` before each archiver run (Greptile review).

### v0.4.132

Ships #565: worker telemetry logs returned search results. Tests 601 passed. Smoke 16/17: the MQA case times out because data.europa.eu `/api/mqa/cache/datasets/{id}` (and its successor `/resources/{id}`) hang for every dataset id tried, while `/global`, `/countries`, `/catalogues/dati-gov-it` answer in 0.2 s; released anyway on the user's decision. Live on npm (provenance), the MCP Registry (`isLatest`), the Worker (`/health` 0.4.132) and the GitHub release (DXT + skill attached). Observability API checked read-only: `result_ids` arrives as a list and `flatten()` maps it. The official spec (`openapi.yaml` 6.0.1-SNAPSHOT) marks `/datasets/{id}` deprecated, alias of `/resources/{id}`: switching is a separate change.

### Worker telemetry: returned search results

`ckan_package_search` and `ckan_find_relevant_datasets` now record the datasets they return (ids and names in rank order, max 20), the total count (zero included) and the start offset. The worker adds them to its log line (`result_count`, `result_start`, `result_ids`, `result_names`), and the archiver carries them, plus `fq` and `sort`, into `data/worker_events_flat.jsonl`. Goal: query → result pairs for search fine-tuning. No session id exists (stateless worker): a later `package_show` on an id in `result_ids` links to the search. Side channel keyed by the per-request `McpServer` (`src/utils/search-telemetry.ts`), so concurrent requests cannot mix. Checked with `wrangler dev` on dati.gov.it, zero-result case included.

## 2026-10-26

### Update Worker Telemetry: DuckDB pinned to v2.0.0

The workflow had failed twice a day since 2026-10-21: DuckDB v2.0.0 (released that day) renamed the CLI asset from `duckdb_cli-linux-amd64.zip` to `duckdb-cli-linux-amd64.tar.gz`, so `releases/latest/download/...zip` returned 404. Now downloads the v2.0.0 tarball explicitly (pinned, so a future rename does not break it again). Checked locally: `scripts/worker_daily_stats.sh` with v2.0.0 and v1.5.6 in UTC gives output identical to the committed `data/worker_daily_calls.jsonl`. Note: v2.0.0 reads `...Z` timestamps as `TIMESTAMPTZ`, so `::TIMESTAMP` follows the machine time zone; on the UTC runner nothing changes, on a non-UTC machine the daily counts shift.

## 2026-10-22

### v0.4.131

Ships #563: Anubis challenge retry with an honest User-Agent (#7). Tests 595 passed, smoke 17/17. Live on npm (with provenance; the registry took ~5 min to serve it after the CI publish), the MCP Registry (`isLatest`), the Worker (`/health` 0.4.131) and the GitHub release (DXT + skill attached).

### Anubis-fronted portals: retry once with an honest User-Agent (#7)

Reported by @umlwbin: our Chrome-impersonating headers (needed by dati.anticorruzione.it's WAF) trip Anubis anti-bot gates, which answer with an HTML proof-of-work page that axios cannot solve. Anubis challenges any UA containing `Mozilla`, including `Mozilla/5.0 (compatible; ...)`, so no fixed UA serves both portals. `makeCkanRequest` now detects the challenge page (`anubis_challenge` marker, `isAnubisChallenge`) and retries once with `CKAN-MCP-Server/1.0` and no `Sec-CH-UA*` headers, on both the axios and fetch/Workers paths. The retry acquires its own rate-limit token (Greptile review). +6 tests (fail without the fix). Tests 595 passed; e2e `package_search` OK on canwin-datahub.ad.umanitoba.ca/data (48,947), dati.anticorruzione.it (70), dati.gov.it.

## 2026-10-19

### Advisory GHSA-w3gp-3hrh-v465 published

Reported by @olevasseur, accepted and published as Medium (CVSS 6.5): affected `>= 0.4.114, <= 0.4.129`, patched `0.4.130`. CVE requested, not yet assigned. v0.4.130 is live on npm (with provenance), the MCP Registry and the Worker. `SECURITY.md` table updated.

### v0.4.130

Ships #561: linear shrink in `truncateJson` (GHSA-w3gp-3hrh-v465). Tests 589 passed, smoke 17/17.

### Security: linear shrink in `truncateJson` (GHSA-w3gp-3hrh-v465)

Reported by @olevasseur. `truncateJson()` popped one array element at a time and re-serialized the whole object after each pop: O(n²). A portal answering `status_show` (or any tool in `response_format: json`) with a ~3 MB, 32,000-item array blocked the event loop for ~59 s. Replaced with a binary search on the largest fitting prefix: same output (543 rows kept), 17 `JSON.stringify` calls instead of 31,459, 55 ms instead of 59 s. Regression test counts serializations. Tests 589 passed; e2e on dati.gov.it `status_show` and messina DataStore JSON (1000 records → 254 kept, valid JSON).

## 2026-10-06

### v0.4.129

Ships #558 (by @paoValle, closes #31): error messages now tell the caller what to try next where they said nothing. A timeout, DNS failure or network error gets "Portal unreachable. Retry later, or call `ckan_status_show`" (noting its answer can be cached up to an hour), on both Node and Workers; 5xx errors point at `ckan_status_show` too; a 404 on `ckan_group_show` suggests `ckan_group_list`/`ckan_group_search`. A request refused by the SSRF guard keeps the guard's own message instead of a retry hint. Released the same day as the merge, by explicit exception to the release cadence rule. Tests 587 passed, smoke 17/17.

## 2026-09-28

### Advisory GHSA-279h-fmcr-4rwv published

Reported by @manus-pi, accepted and published as Medium (CVSS 5.8): affected `<= 0.4.127`, patched `0.4.128`. CVE requested, not yet assigned. v0.4.128 is live on npm (with provenance), the MCP Registry and the Worker. `SECURITY.md` table updated; GHSA-x32r-mh7g-q2rf got CVE-2026-92146 in the meantime.

### v0.4.128

Ships #556: every redirect hop in `makeCkanRequest` is re-validated (GHSA-279h-fmcr-4rwv), on both the Node/axios and Workers/fetch paths. Smoke 17/17.

### Security: validate every redirect hop in `makeCkanRequest` (GHSA-279h-fmcr-4rwv)

`makeCkanRequest` followed up to 5 redirects via axios without re-validating the target. The SSRF-safe agent `lookup` is skipped by Node for IP literals, so a public URL 302-ing to `http://127.0.0.1/` or `169.254.169.254` was followed, and an internal endpoint answering `success: true` was returned in full (reproduced end-to-end via httpbin `redirect-to`). Fix: axios `beforeRedirect` calls `validateServerUrl` on each hop; the Workers `fetch` branch now uses `safeFetch` (`maxHops: 5`). Side effect: `CKAN_ALLOWED_DOMAINS` now applies to redirect targets too, so a portal redirecting to another host needs both listed. The public Worker (no allowlist) is unaffected for public portals.

## 2026-09-24

### v0.4.127

Ships #554: `dct:temporal` coverage in `ckan_package_show` (markdown + JSON, every period, `start_equals_issued` flag) and `CKAN_ALLOWED_DOMAINS` declared optional in `server.json` for the MCP Registry. Smoke 17/17.

### `ckan_package_show`: temporal coverage (dct:temporal)

New `readTemporalCoverage()` reads `dct:temporal` in both shapes dati.gov.it uses: root `temporal_coverage` (JSON string, e.g. Comune di Coriano) and extras `temporal_start`/`temporal_end`/`temporal_coverage` (Regione Toscana, 12,426 datasets). Rendered as **Temporal Coverage (dct:temporal)** in markdown and `temporal_coverage: [{start, end, start_equals_issued}]` in JSON, every period kept; before, JSON had nothing and markdown only the extras case. `start_equals_issued` is a factual flag for start = issued with no end: a full scan of the 17,860 datasets with `temporal_start` found a third like that, and on the origin portals (dati.toscana.it, opendata.maggioli.cloud, opendata.uniba.it, all dcatapit) `temporal_coverage` is empty in the CKAN API while their RDF export emits `dct:temporal` with `startDate` = `dct:issued`. So it is an export artefact, not a publisher entry. INPS, MIT, LaMMA weather runs and Camera di Commercio Marche carry real spans.

### server.json: declare `CKAN_ALLOWED_DOMAINS` as optional

Claude Desktop's configure dialog asked for six env vars, `CKAN_ALLOWED_DOMAINS` marked required, inferred from the README HTTP table. The registry package is stdio, where the allowlist is optional. `server.json` now declares the one variable explicitly (`isRequired: false`, placeholder). Takes effect on the next registry publish.

## 2026-09-23

### v0.4.126 - why MQA URL tests fail

Ships #552. For a caller: `ckan_get_mqa_quality_details` now says why URL tests fail (`HTTP test: 1100 timeout ×21, no status recorded ×3`). For the project: `npm run smoke` checks the MQA tool live against data.europa.eu, so a format change there fails the release gate.

### MQA: smoke gate and HTTP status of failing URL tests

- `npm run smoke` gains a live MQA case (Roma `czrm-…-2023`: `methodology` v2, `maxScore` 7.5, 0 ≤ `score` ≤ 7.5) and a generic `field_max`. v0.4.124 shipped broken MQA tools with green tests because the tests read stored fixtures; the gate now asks data.europa.eu. Negative check: expecting `v1` fails the case.
- `ckan_get_mqa_quality_details` says why URL tests fail: `HTTP test: 1100 timeout ×21, no status recorded ×3`. Codes come from the metrics graph (`http:statusCodeValue` in v2, `dqv:value` in v1; ≥1000 are piveau's own, 1100 = timeout), latest per distribution, 2xx excluded. Fetched only by the details tool and only when a URL test fails (the graph is ~570 KB); best effort, a failed fetch leaves the details intact.
- Bug caught by the tests: boolean result nodes share the metric id, and `Number(false)` read as status code 0.

### v0.4.125 - MQA scores on the new data.europa.eu methodology

Ships #549 (closes #548). For a caller: `ckan_get_mqa_quality` and `ckan_get_mqa_quality_details` report the MQA v2 score (0-7.5, band, failing metrics by gain) instead of printing v2 numbers on the old 405 scale or failing with "identifier not aligned"; datasets not yet re-evaluated get the previous-methodology score, labelled. The MQA tools work again on the Cloudflare Worker. **BREAKING** for JSON consumers of the two MQA tools: compact shape with `methodology`, `metricsVersion`, `score`, `maxScore`.

### MQA tools follow the data.europa.eu methodology v2 (#548)

- data.europa.eu switched the MQA to a new methodology (DCAT-AP 3, weights 1/0.5/0.25, 0-7.5 scale, four FAIR dimensions, no Contextuality, SHACL not scored). The dataset cache now serves only v2 and answers `404 No v2 metrics found` for datasets not yet re-evaluated: on day one, 1,051 of 61,897 dati.gov.it datasets.
- Both MQA tools were broken: re-evaluated datasets printed `6.5/405` and `Accessibility 2.25/100`, the JSON of a 24-distribution dataset exceeded 50k and came back `{_truncated}`; the others failed with a wrong "identifier not aligned" error.
- Now: v2 payload parsed directly — `datasetFinal`/7.5 with band, dataset/distribution/data service scores, failing metrics aggregated across distributions ("21 of 24") and ordered by their exact gain on the final score. Checked live: score + sum of gains = 7.5.
- `result: null` (test not run, e.g. no URL) counts as failing, as it does in the official score; found only on the live payload.
- No v2 yet → previous-methodology scores from the metrics endpoint, labelled; refused if the graph already carries v2-scale numbers.
- MQA tools were already broken on the Worker (`The 'cache' field on 'RequestInitializerDict' is not implemented`, axios fetch adapter): the cache call now goes through `safeFetch` like the metrics call. Verified with `wrangler dev` and the Node HTTP server.
- `DQV of dataset not found` and `No v2 metrics found` now give different errors. JSON output is compact (`methodology`, `metricsVersion`, `maxScore`), never the raw payload. OpenSpec change `update-mqa-methodology-v2`.

## 2026-09-06

### v0.4.124 - search that answers the question that was asked

Ships #542, #543, #544 and #545. For a caller: a query naming a place or an organisation
now returns that place's datasets instead of any dataset on the topic; `catalog.data.gov`
says where its data went instead of failing with "Unknown error"; `OR`, `AND` and `NOT`
are treated as operators rather than words to score.

### Two gate cases for the strict pass, and one that was passing for free

The `mm=100%` pass added in #544 was verified by hand, so nothing stopped it from
regressing. Two cases now cover it: a boolean query must skip the strict pass
(`all_terms_results: null`), and a query no dataset satisfies in full must still be
answered by the fill pass (`all_terms_results: 0`, results returned).

Checking that they fail on the defects they name — which is the point of this file —
found that the second one did not. It asserted `total_results` and `all_terms_results`
but never that any result came back, so a build where the strict pass emptied the answer
passed it. `returned_min` was added: a tool can report thousands of matches and hand back
an empty list, and those are different claims. Both cases now fail on the broken build and
pass on the fixed one.

Also added `field_equals`, an exact check on any payload field, and `field_min`, a floor.
The split came from review: pinning the Milano case at exactly 327 matching datasets broke
the file's own rule that thresholds survive catalog drift, so counts that track the catalog
are floors now, while `null` and `0` stay equalities — they are behaviours, not counts.
`field_equals` also requires the field to be present, or a response that stopped emitting
`all_terms_results` would read as an explicit null and pass.

16 cases, 16 passing.

### #539: the window is the lever, not the score

The issue proposed IDF for the tie at 9.7 on `defibrillatori Comune di Lecce`. Prototyped
on the real 50 candidates the tool fetches, IDF alone makes it worse — the Lecce dataset
drops out of the top three, since `lecce` is rarer than `comune` in that set and the
"patrocini" datasets carry it in every field. Two other things do the work, and both are
smaller than a ranking model:

- `mm=100%`. It is on CKAN's `VALID_SOLR_PARAMETERS` and works on every portal tried
  (dati.gov.it, Milano, Toronto, Zurigo); with a wrapped query it is ignored without error.
  It asks Solr for datasets carrying every term, matched with Solr's own stemming across
  `qf`, and changes the candidate window itself: the Lecce query returns exactly one
  dataset; `qualità dell'aria Milano`, whose default top 50 contained no Milan dataset at
  all, returns the Comune di Milano reports first; `incidenti stradali Palermo` returns 20,
  all Palermo. The strict pass runs first and the default pass fills in when it is short;
  strict candidates earn a `coverage` bonus (weight 4) shown in the breakdown.
- light stemming in the local matcher: `defibrillatore` in the tag and `defibrillatori` in
  the query were strangers to the whole-word regex, and that tag score was the whole
  difference. One final vowel stripped from words of five letters or more, whole-word
  comparison kept. Elided articles (`dell'aria` → `dell`) join the stopwords.

Native dati.gov.it API against the MCP server, same text:

| query | native API, top 3 | MCP `find_relevant_datasets`, top 3 |
|---|---|---|
| defibrillatori Comune di Lecce | Mussolente, Desio, Lecce (679) | **Lecce 14.4**, then patrocini 9.7 |
| qualità dell'aria Milano | Marche, Campania, Sicilia (2401) | three Comune di Milano reports (327 with every term) |
| incidenti stradali Palermo | Lombardia, Palermo, Lombardia (320) | three Comune di Palermo datasets (20 with every term) |
| aria OR acqua (Milano) | 0 — dismax swallows the OR | 87, sent as `text:(aria OR acqua)` |

Cost: one extra call per ranked search, the strict pass; the default pass still runs so
`total_results` keeps its meaning, as a `rows=0` count when the strict pass already filled
the limit. Boolean and fielded queries make one call, as before. A portal that rejects
`mm` falls back to the default pass alone. The gate asserts terms and margin now (`terms_equal`, `margin_min`): Lecce leads
by ≥ 2 with terms `[defibrillatori, comune, lecce]`, and the Milano case requires a Comune
di Milano report first. 550 tests, 14/14 smoke. OpenSpec change `rank-on-full-coverage`.

### catalog.data.gov has not been CKAN since 2025; we said otherwise in twelve places

Checking the two configured portals that answered nothing yesterday. `dati.arpae.it` is
still CKAN and still at the same address, just down most of the time — site-wide 500s,
not ours to fix (#541). `catalog.data.gov` is a different story: Data.gov replaced its
CKAN catalog with a Flask/OpenSearch application in 2025 and the CKAN-compatible
endpoints — `catalog-old.data.gov`, the `api.gsa.gov/…/v3` gateway — now all redirect to
the new host, which answers 404 to any CKAN request. The replacement API (`…/v4/search`)
needs a key, paginates with a cursor and, per GSA, will not support CKAN filter syntax.
47 calls reached it through the public deployment since April and got
`CKAN API error (404): Unknown error`, while README, EXAMPLES, CLAUDE.md, the skill and a
tool description all listed it as a working CKAN portal (#540).

Fixed the part that is ours: `portals.json` entries can carry a `migrated` block, the
`catalog-data-gov` entry is kept and marked so the hint keeps firing, `CkanApiError` now
carries the portal URL, and `formatCkanError` returns the migration notice for such a
portal whatever the status — no status-based hint can be right for it. `ckan_status_show`
routes its error through the formatter too. Every document that presented it as CKAN now
says the opposite; the skill's country table says "NOT CKAN since 2025", which is what
stops an LLM client from trying. A v4 adapter is a separate proposal.

The gate gained a case that calls the live portal and expects the notice; 13/13.
OpenSpec change `mark-migrated-portals` on `ckan-error-hints`. 542 tests, 6 added.

Left alone: `docs/DECISIONS.md` still describes the parser probe replaced in #534 and says
configured portals skip it. Stale independently of this change; flagged, not touched.

## 2026-09-05

### A release gate that asserts which dataset comes back

Three releases went out today, two of them to repair the one before. The verification in
between was a sequence of commands rebuilt from memory each time, so it covered something
different on each pass — and what it always covered was result counts. v0.4.122 shipped
with counts verified and the ranking broken, because "22 results" and "the right dataset
first" are different claims and only the second is what a caller asked for.

`npm run smoke` is that check as a command. Twelve known-answer cases from real telemetry
in `tests/smoke/cases.json`, each asserting which dataset must come back and carrying the
regression it guards; the runner starts the built server over HTTP, calls each tool the
way a client does, and exits non-zero on the first failure.

Checked against the defects it claims to catch: reintroducing the v0.4.121 wrapping rule
fails 4 of 12, and removing the parser probe from `ckan_find_relevant_datasets` — the
v0.4.122 regression — fails the case requiring the two search tools to agree. Wired into
the release workflow in `CLAUDE.md` (step 2, before the tag) and the checklist in
`docs/DEPLOYMENT.md`.

Two things the gate needed on the way:

- the JSON format never exposed the query that actually ran, while Markdown has always
  shown it. `effective_query` now appears in `ckan_package_search` JSON output when the
  server rewrote the query, and is absent when it did not.
- relevance scores summed unrounded fractions, printing totals like `8.299999999999999`.

Known and not fixed: the ranking model weights every query term equally, so on
`defibrillatori Comune di Lecce` three datasets tie at 9.7 and the right one leads on
Solr order rather than on score. Making the `tags` field proportional like the others was
tried and reverted — it promotes "Elenco patrocini Comune di Lecce", whose tags carry two
of the three terms against the defibrillator dataset's one. The fix is term specificity,
a design change, not a patch.

### v0.4.123 - relevance scoring and shared parser probe

Ships #536: field scoring by share of matched terms, Italian stopwords with acronyms preserved, Unicode-aware term matching, a wider candidate window, the parser probe shared with `ckan_find_relevant_datasets`, and accent-safe filters in `ckan_organization_search` and `ckan_tag_list`. `openspec/specs/ckan-search/spec.md` rewritten around the query-building path.

### Relevance scoring: three defects that only became visible once search worked

Testing v0.4.122 through an MCP client, not curl, showed `ckan_find_relevant_datasets`
answering its own documented example badly. `defibrillatori Comune di Lecce` on
dati.gov.it used to return the catalog's only Lecce dataset — because the search
returned exactly one result. With recall restored it returns 679, and the top three
became Trento, Martina Franca and Desio while the Lecce dataset fell out of the window.

The wrapping fix did not cause this; it removed the cover. Three defects, all older:

- `scoreTextField` awarded the **whole** field weight when **any** query term matched.
  "Comune di Martina Franca" and "Comune di Lecce" both scored a full holder match, so
  the right dataset could not outrank the wrong ones. It now scores the share of terms
  the field carries.
- the stopword list was English-only, so `di` counted as a term: "Provincia Autonoma
  **di** Trento" earned a full holder match on a query asking for Lecce. Italian
  stopwords added.
- `\b` is ASCII-only in JavaScript, so a term ending in an accented letter never found
  its word boundary: `mobilità` scored 0 against "mobilità urbana", `qualità` against
  "qualità dell'aria". On a catalog that is mostly not in English this silently sank
  every accented query. Replaced with Unicode lookarounds.

Looking for more of the same family turned up three more, all cases of a local filter
running over a truncated or wrongly-normalised set:

- `ckan_find_relevant_datasets` never called the parser probe. `portals.json` used to
  cover it; removing `force_text_field` left it sending boolean queries to the parser that
  ignores them. On dati.comune.milano.it `aria OR acqua` returned 0 there against 87 from
  `ckan_package_search`. Same probe now applies to both.
- `ckan_organization_search` builds a Solr wildcard, which bypasses the analysis chain, so
  the pattern must be pre-normalised the way CKAN builds a name slug. It lowercased but did
  not fold accents: `città` returned 0 while `citta` matched 135 datasets.
- `ckan_tag_list` applied `tag_query` after faceting, with `facet.limit` set to the
  caller's `limit`. On dati.gov.it 53 tags contain "citta" and none is in the top 100, so
  the filter answered "no tags" while they existed. The facet is now widened when a filter
  is given.

`openspec/specs/ckan-search/spec.md` described the parser as a property of
`ckan_package_search` alone, which is what let the second caller go unnoticed — and after
yesterday it was also wrong, still describing the per-portal default that was removed.
Rewritten as a property of the query-building path, naming every tool that shares it.

Also raised the candidate window to at least 50: the local ranking only sees what Solr
returns first, and `limit: 3` shrank it to 15 — enough when a search returned a handful
of results, not enough now.

`defibrillatori Comune di Lecce` puts the Lecce dataset first again. 532 tests, 5 added.

How it was missed: yesterday's verification checked result **counts** through
`ckan_package_search`, never the ranked output of `ckan_find_relevant_datasets` — the
third most used tool in the telemetry, and the second caller of `resolveSearchQuery`.
Counting results proves recall, not usefulness.

### v0.4.122 - Solr parser fix

Ships #534: the `text:(...)` wrapper is reserved for the queries dismax cannot serve, the escaping preserves unary operators and balanced grouping, and the parser probe measures two terms taken from the catalog on every portal. `force_text_field` is gone from `portals.json`.

### Solr: wrap only boolean queries, and measure every portal instead of storing a verdict

The usage review surfaced an LLM client reformulating the same request against
`www.dati.gov.it/opendata` for three hours on 29 July. The data was there from the first
attempt: `bonifica siti contaminati Piemonte` returns 22 datasets on that portal, the
Piedmont contaminated-sites registry first. Our `text:(...)` rewrite was returning 5.

`package_search` hands a colon-free query to Solr's dismax parser with `q.op=AND`,
`mm='2<-1 5<80%'` and `qf='name^4 title^4 tags^2 groups^2 text'` (`ckan/lib/search/query.py`).
dismax has no boolean syntax, so `A OR B` collapses into `A AND B`: on dati.gov.it
`aria OR Milano` returns 59, exactly what `aria AND Milano` returns. A colon takes the query
off dismax, which is what the wrapper exploits — the wrapped form returns 3421. The same
switch is why it hurts everything else: it drops the `qf` boosts that rank titles and tags
first, searches the catch-all `text` field alone, and ANDs every term instead of applying
`mm`. This is CKAN's own default, not a per-portal defect, which is why the same pattern
showed up on Milano, Toscana, Sicilia, Ucraina and open.canada.ca.

Measured on dati.gov.it: `defibrillatori Comune di Lecce` 678 -> 1, `qualità aria Milano`
650 -> 51, `musei roma arte opere catalogo` 9 -> 0 — the second most repeated query of the
semester, answered with an empty page while nine datasets existed. On 40 real queries from
telemetry the separation is clean: with a boolean operator the wrapper helped 8 times and
hurt none; without one it helped none and hurt 10, six of them down to zero.

So the wrapper now applies only to queries carrying a boolean operator. The shape that an
LLM client generates from a user's request — a run of keywords, no operators — is left to
the portal's own parser, boosts and `mm` included.

`probePortalParser` was rewritten and now runs for every portal, configured ones included;
`force_text_field` is gone from `portals.json` (8 entries) so there is one source of truth.
The old probe asked `data OR dati`, two words common enough to saturate: on Milano `data`
alone and `data OR dati` both return 2564, so it read the portal as healthy while
`aria OR acqua` returned 0 against 54 and 33 for the single terms. It now picks two terms
from the catalog itself — single-word tag facets between 0.5% and 30%, falling back to
frequent title words — and compares `A`, `B`, `A OR B`, `text:(A OR B)`. An OR returning
fewer hits than either operand is not being honoured, and the wrapper is the answer only if
the wrapped form returns more. `data.stadt-zuerich.ch`, where the `text` field returns 0 for
every query, is correctly left alone.

Cost: a plain query pays nothing, since nothing but a boolean query can be wrapped. The
probe costs 5 extra `rows=0` calls the first time a boolean query reaches a portal in a
session, then nothing.

Verified e2e against live portals: dati.gov.it 5 -> 22 and 0 -> 9 on the two queries from
the telemetry, Milano `aria OR acqua` 0 -> 87, Zurich unchanged at 10 and 172. 516 tests
pass, 18 added.

### v0.4.121 - clearer 404 on datastore_search_sql

Patch release for the fix in #532: a 404 on `datastore_search_sql` now says the portal does not expose the SQL endpoint, instead of sending the caller to `ckan_package_show` for a resource_id that was already valid. Also ships the telemetry pipeline fixes and the DEPLOYMENT.md/CLAUDE.md realignment from earlier today.

### DEPLOYMENT.md and CLAUDE.md realigned with the actual deployment

Six things the deployment guide got wrong, all verified against the live system:

- tool count stuck at 7; `/health` reports 20 tools, 7 resources, 6 prompts on v0.4.120
- bundle "~400KB" in two places, while the doc's own sample output said 541 KiB; rebuilt: 533 KB
- the free tier presented as the configuration in use. Workers Observability keeps 7 days of telemetry on this account (measured: events at 7 days back, none at 8), which is the paid retention — the free-tier request and CPU limits are not the ones this deployment operates under
- `demo.ckan.org` in three curl examples, which CLAUDE.md forbids for tests
- the release workflow told you to commit and push straight to `main`, in both files. Now branch, PR, squash-merge, then tag on the merged commit
- a stale `Co-Authored-By` line in the sample commit

Also corrected the troubleshooting entry calling CPU-limit errors "rare": 22 in the first four days of September against 11 in all of August. Left flagged as unexplained.

Left alone on purpose: archived OpenSpec proposals, historical LOG entries, and `demo.ckan.org` where it appears as an example for end users (README, EXAMPLES, SKILL) rather than as a test target.

### 404 on datastore_search_sql: hint sent callers round a loop

A 404 on `datastore_search_sql` fell into the generic `datastore_search` branch of
`formatCkanError`, which answers "get a valid resource_id first: call `ckan_package_show`".
On a portal that does not expose SQL the resource_id is fine and `ckan_package_show`
hands back the same one, so a client following the hint retries into the same 404.

SQL access is optional in CKAN and widely disabled: `datastore_search_sql?sql=SELECT 1`
returns 404 on Toronto's portal and 200 on dati.comune.messina.it, while
`datastore_search` answers 200 on both. A bad table name comes back as a 400, not a 404,
so a 404 on that action means the endpoint itself is missing. The hint now says so and
points at `ckan_datastore_search`.

Verified e2e: Toronto returns the new hint; Messina counts 202.906 rows in a single SQL
call. 498 tests pass, one added.

### Telemetry pipeline: cross-worker contamination, missing outcome, unattributable errors

A usage review of `worker_events_flat.jsonl` surfaced three defects in the measurement itself, all confirmed against the live Observability API:

- The query filtered only on `$metadata.type = cf-worker`, with no `service` filter, so events from `opensdmx-mcp` (another Worker on the same account) were archived here: 7 out of 31 events in a 48h probe, 589 `sdmx_*` records in the May-July history. Added `$metadata.service = ckan-mcp-server` (env override `CF_SCRIPT_NAME`); the probe then returned 24/24 ckan events. The existing records cannot be cleaned: retention is 3 days.
- `$workers.outcome` disappeared from the API on 2026-07-12 (the object now carries `spanId`/`traceId` instead). Not a regression of ours: the archiver's only refactor is 7e78b32, March. The replacement was already there and unused: `src/worker.ts` logs its own `status` per call, plus `cache_hit`, `duration_ms` and `limit`, and the archiver was throwing all four away. `resolve_outcome()` now reads `$workers.outcome`, then `source.status`, then `$metadata.level`, and writes `unknown` rather than assuming `ok`. On a 47-event live sample it resolved every record (40 ok, 7 error, no unknown), CPU-limit crashes included. July-September stays null and cannot be backfilled: retention is 3 days.
- `worker_daily_stats.sh` had been writing `ok:0, errors:0` on every row since that date. It now derives the error flag from `error IS NOT NULL OR outcome IN (...)`, which stays valid across the schema change. March figures are unchanged; August and September are populated again (2026-09-03: 240 calls, 220 ok, 20 errors).

Flat schema gains `script_version`, `request_id`, `trigger`, `cache_hit`, `duration_ms`, `limit`. Without the first, a CPU-limit event cannot be tied to a release, and those events carry no `tool` or `server` either; they now do carry the version, so September's 22 CPU errors in 4 days (against 11 in the whole of August) become attributable from here on, not retroactively. `cache_hit` and `limit` answer the two questions this review could only guess at: cache fragmentation from URL spelling, and page size on the long datastore loops. Older records are padded to the same field set on rewrite.

Usage, excluding March (evaluation traffic: 2.953 calls, 242 portals) and the sdmx events: ~470-1.450 calls a month, median 13,5 a day, very spiky. `ckan_datastore_search` leads (1.142 since June), and on 2026-08-24 a single client generated 392 calls with 6 distinct queries paging Toronto's datastore. Callers spell the same portal in three or four ways (`dati.gov.it/opendata`, `www.` variant, trailing slash; `open.canada.ca` in three forms), which fragments the cache key.

### v0.4.120 - SSRF hardening release + dependency audit

Releases PR #531 (env-proxy refusal, multicast/reserved/site-local ranges, see 2026-09-04 entry). Also:

- `npm audit fix`: axios 1.13.2 -> 1.20.0 (29 open advisories, including NO_PROXY/SSRF bypasses), follow-redirects -> 1.16.0, wrangler -> 4.129.0, vitest -> 4.1.11. Remaining findings (body-parser, express, qs) need express 5, a major: left for a dedicated change.
- `src/server.ts` and `src/worker.ts` were still at 0.4.118: the 0.4.119 bump skipped them because CLAUDE.md's release step lists only the three JSON files. Fixed here.
- Verified: build, worker build, 497 tests, real HTTP e2e (search on dati.gov.it, datastore on Messina, `169.254.169.254` still refused).

## 2026-09-04

### SSRF guard aligned with datagouv-mcp v1.0.0

Compared our `isBlockedIp` and request chain against the SSRF hardening shipped in [datagouv-mcp v1.0.0](https://github.com/datagouv/datagouv-mcp/releases/tag/v1.0.0) (PR #126, external report). Connect-time pinning, redirect re-checks and IPv4-mapped/6to4/NAT64 unwrapping were already in place; their specific vector (fetching producer-supplied URLs from catalog metadata) does not apply here. Two gaps closed:

- `proxy: false` on the axios path: with `HTTP_PROXY`/`HTTPS_PROXY` set, axios connected to the proxy and the SSRF-safe lookup validated only the proxy's IP, not the target's.
- `isBlockedIp` now also rejects 224.0.0.0/4 (multicast), 240.0.0.0/4 (reserved), ff00::/8 (IPv6 multicast) and fec0::/10 (site-local). Running their 37 test cases against our function surfaced exactly these.

## 2026-08-31

### Support #4682889 answered: the Advisory Database queue reaches back to June 2026

Second reply from Tempy (25 August, seen on the portal - the notification was in the inbox but the question was already answered before I looked): the advisory curation team confirmed that publication of repository advisories to the Global Advisory Database **is queued**, reviewed manually, and that "the advisory publication queue stretches back to June 2026", with work under way to reduce it.

So nothing is wrong with the records. The pattern we measured fits the explanation exactly: the only two advisories in the global database are the oldest ones (March and May), and CVE-2026-61612 (June) sits right at the edge of the backlog. Nothing on our side accelerates this, and there is no action left - the ticket auto-closed after seven days and is best left closed.

Worth keeping: **Dependabot alerts are driven from the advisory in the database, not from the CVE assignment** (Support, 24 August). The thirteen CVEs this repository now holds are a public reference, not downstream protection - that arrives only when the advisory clears the queue.

## 2026-08-24

### Support #4682889: GitHub answers about CVEs, the question was about advisories

First reply from GitHub Support (Tempy). It attributes the delay to an industry-wide surge in CVE publication and records being processed in order of arrival - which answers a question the ticket did not ask. The useful part is a statement that undercuts that very explanation:

> The associated advisory in the GitHub Advisory Database is published independently of the CVE record, and Dependabot alerts are driven from the advisory - not the CVE assignment.

If alerts are driven from the advisory, the CVE backlog cannot explain twelve published advisories being absent from the database. Replied restating the scope, with a new data point: `GHSA-x32r`, published 2026-08-20, is at its third working day and still not in the database either - so this is not confined to the older records.

State unchanged: 14 published advisories, 2 in the global database, 13 carrying a CVE. Linked from the reply: "Inside the Advisory Database and what happens when vulnerability volume breaks records", which suggests the bottleneck is database curation rather than CVE issuance. If that is the answer, "queued, and the queue is long" would be enough - and is worth asking for explicitly.

## 2026-08-20

### CVEs issued for the four narrowed advisories

The 2026-08-15 narrowing round came back green: `GHSA-vqff` -> CVE-2026-76894, `GHSA-c499` -> CVE-2026-76895, `GHSA-3369` -> CVE-2026-76896, `GHSA-v3j5` -> CVE-2026-76897. Arguing dependency for `GHSA-c499` (one missing neutralization pass produces both the injection and the spoofing) worked as well as splitting did for the others - no advisory had to be re-published as a new one. Every published advisory now carries a CVE except `GHSA-x32r`, requested today.

`SECURITY.md` updated. The propagation gap is unchanged and remains the subject of ticket #4682889: a CVE is necessary but not sufficient, and the global database still lists two of fourteen.

### v0.4.119 - classify IPv6 by value, not by prefix string (GHSA-x32r-mh7g-q2rf)

`0xRomSec` reported that `isBlockedIp` misses the IPv6 ranges that embed an IPv4 address: NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 (`2002::/16`) and IPv4-compatible (`::/96`). Verified against the real function - all eight cases in the report return `false`. `64:ff9b::a9fe:a9fe` is 169.254.169.254 written in IPv6, and the function is the single decision point for both the literal guard and the DNS-resolution guard, so the gap applied to both halves.

Fixed structurally rather than by appending a fifth prefix: `parseIpv6` expands any spelling (compressed, expanded, upper-case, leading zeros, dotted-quad tail, zone id) into eight 16-bit words, and the classifier decides on values. Unparseable input fails closed. Added `2001::/32` (Teredo) and IPv4 `198.18.0.0/15` as hardening - both embed *public* addresses and open no path to RFC1918, so they sit outside the vector.

The DNS half needed no change: `createSsrfSafeLookup` already passes `all: true` with `family: family || 0` and iterates every result, so an AAAA record was always inspected - it was the classifier that waved it through. Checked before writing the fix, since a `family: 4` there would have made the patch half a fix.

Tests: the eight advisory cases, four non-canonical spellings of the same address, four unparseable literals, `198.18.0.0/15` boundaries, plus three guard-level regressions that exercise the actual bypass chain (literal guard, `assertHostnameResolvesSafe`, connection-time lookup) rather than the classifier alone. 495 passing. Both build targets checked - `http.ts` is shared with the Workers bundle.

Released the full round: npm 0.4.119 (CI, provenance), GitHub release with dxt/skill assets, Cloudflare deployed and verified in prod (`http://[64:ff9b::a9fe:a9fe]` rejected, normal search intact), MCP Registry 0.4.119 `isLatest=true`.

API note, same class as the missing comments endpoint: **there is no `POST .../security-advisories/{ghsa}/publish`** - 404, and the OpenAPI description lists only `get`, `patch`, `cve` and `forks` for that path. Publishing an advisory is UI-only. `PATCH` (description, `patched_versions`) and `POST .../cve` do work from the API.

## 2026-08-20

### CVE-2026-76811/76812/76813 issued; advisory table added to SECURITY.md

GitHub issued CVEs for the three advisories still pending from the July batch: `GHSA-38f8` (CVE-2026-76811, High), `GHSA-vmrr` (CVE-2026-76812, Critical) and `GHSA-q5gv` (CVE-2026-76813, High). All three were already published and patched (0.4.110 / 0.4.111), so no action was required on the advisories themselves. The 2026-08-15 narrowing round (`GHSA-3369`, `GHSA-v3j5`, `GHSA-c499`, `GHSA-vqff`) is still without an outcome.

`SECURITY.md` now carries a GHSA → CVE → fixed-in table for all thirteen published advisories, plus a supported-versions note. Until now the CVE mapping existed only scattered across LOG entries.

Propagation remains the real gap. `GET /advisories?affects=@aborruso/ckan-mcp-server` still returns only two records (CVE-2026-33060, CVE-2026-53509) out of thirteen published advisories, so Dependabot has never alerted downstream users about the other eleven — including the Critical SSRF-to-cloud-metadata one. CVE-2026-61612 has had its CVE since 2026-06-22 without propagating, which argues against a plain review backlog. Escalated to GitHub Support as ticket **#4682889** (org `ondata`, category Repositories / repository features), 2026-08-20. The portal's AI triage confirmed the reading before letting the ticket through: the documented review window after publication is 72 hours, nothing in the docs describes a further maintainer action to force propagation, and inspecting why some advisories were promoted and others not requires Support. Draft kept in `tmp/github-support-advisory-propagation.md`.

## 2026-08-15

### CVE requests: three rejected advisories narrowed and resubmitted

GitHub issued CVE-2026-73844 (`GHSA-6f9w`), CVE-2026-73845 (`GHSA-83x6`) and CVE-2026-73846 (`GHSA-78x9`), and rejected three others under CNA rule 4.2.11 — each advisory described more than one independently fixable vulnerability. The requests originate from `GHSA-p5c9`, where the reporters (Gal3m, mrostamipoor) asked for one CVE per finding.

Rather than split published advisories into new public ones, each was **narrowed** to a single defect, with the rest demoted to impact or deployment context:

- `GHSA-3369` — kept the second-order SSRF (destination derived from resource `url` metadata); dropped the `Promise.all` amplification claim, which a concurrency cap fixes independently. CWE-400 removed; vector `S:U/C:L/A:L` (4.7) → `S:C/C:L/A:N` (4.0, still Medium).
- `GHSA-v3j5` — kept the missing `Origin`/`Host` validation. The MCP spec (Basic/Transports) draws the line for us: origin validation is **MUST**, loopback binding and authentication are **SHOULD**. The latter two stay as deployment context. CWE-306 and CWE-1327 removed.
- `GHSA-c499` — argued dependency rather than narrowing: one missing neutralization pass at the render boundary produces both the prompt injection and the content spoofing, and no patch fixes one without the other. The remediation section was rewritten as a single control (it previously listed two, which read as two defects). CWE-79 removed.

Also requested the CVE for `GHSA-vqff`, which was in the reporters' list but had neither a CVE nor a rejection — the request had apparently never been submitted.

API notes: `PATCH /repos/{o}/{r}/security-advisories/{ghsa}` accepts `summary`, `description`, `cwe_ids`, `cvss_vector_string` (mutually exclusive with `severity`); `POST .../{ghsa}/cve` re-requests the CVE. There is **no** comments endpoint (404, absent from the OpenAPI description) — advisory comments were posted by replying to the GitHub notification email.

Worth noting for expectations: a CVE is necessary but not sufficient for Dependabot alerts. Only 2 of the repo's advisories are in the global GitHub Advisory Database; CVE-2026-61612 has had a CVE since 2026-06-22 and is still not propagated.

## 2026-08-06

### v0.4.118 — pin the fetch path to the validated IP

`GHSA-r8hw-3fch-r42w` reported the v0.4.108 SSRF fix as bypassable by DNS rebinding, with a PoC pointing `ckan_package_search` at `7f000001.7f000001.rbndr.us`. Reproduced: the PoC is blocked. Both halves of that label decode to 127.0.0.1, so the name never rebinds — it is a plain DNS-name-to-loopback, the case v0.4.108 already closed. Replaying it against `localtest.me` with a listener on 127.0.0.1:8054 is rejected by `createSsrfSafeLookup`, and a genuine rebinding fake-DNS (public IP first, loopback second) through the axios agent produces exactly one lookup with the connection pinned to the validated address.

The class was right on the wrong path, though. `safeFetch()` — used by `sparql_query` and the MQA quality tools — validated the hostname with `assertHostnameResolvesSafe()` and then let undici resolve it a second time, which is a real TOCTOU window. `getSafeDispatcher()` now builds an `undici.Agent({ connect: { lookup: createSsrfSafeLookup(dns) } })` and `safeFetch` passes it on every hop, so the socket connects to the address that was just checked. `assertHostnameResolvesSafe()` stays as defence in depth for runtimes without a dispatcher (Workers, where the CF sandbox blocks internal egress anyway).

`undici` becomes an explicit dependency: it was only present transitively through wrangler, i.e. absent in production installs. The import specifier is assembled at runtime (`["und","ici"].join("")`) because esbuild constant-folds `"undici" + ""` and would otherwise bundle all of undici into `dist/index.js` (207 KB → 969 KB) and break the browser-platform Workers build.

Same trap on the other side: because the specifier is dynamic, the DXT bundle cannot contain undici either, and a `.dxt` unpacked by Claude Desktop has no `node_modules` to resolve it from — the dispatcher would have been null and the pin silently inert. `pack:dxt` now copies `node_modules/undici` into `dxt-staging/server/node_modules/` (+1.7 MB uncompressed), verified by resolving it from a copy of the staging dir outside the repo.

`engines.node` moves to `>=18.17.0`, undici 6's own floor — the old `>=18.0.0` would have promised installs that cannot work.

Also fixed the `serverInfo` version, hardcoded at `0.4.108` in `src/server.ts` and `src/worker.ts` while the package was at 0.4.117.

## 2026-08-04

### v0.4.117 — escaping portal-controlled strings

Field names, titles, cell values and every other short string coming from a third-party portal were interpolated into markdown structure unescaped. Since every response here is read by a model, that has two effects: a newline ends the construct and opens a line that reads as server-authored — indistinguishable from the `> **Note**:` lines this server writes to instruct the model — and an unescaped `|` adds table cells, shifting later values under the wrong header.

Worst case was `ckan_analyze_datasets`, which used none of the existing defenses and rendered the DataStore Data Dictionary (`info.notes`, publisher free text) straight into a bullet list. A newline let a portal fabricate a field entry, in the very tool an agent calls to learn which fields exist.

`sanitizeInline` now sits in `utils/formatting.ts` beside `wrapUntrusted` and `safeUrlText`: collapses newlines, escapes pipes, and replaces backticks with U+02BC so a value cannot close the inline code span it is rendered in. It promotes the private copy that lived in `datastore.ts` and retires the three ad-hoc `.replace(/[\r\n]+/g, ' ')` copies, which stripped newlines but escaped neither pipes nor backticks.

Long free text keeps `wrapUntrusted` — a fence states "this is data" better than escaping — and was already safe. The JSON path was never affected. URL query parameters use `encodeURIComponent`, not the markdown escaper: `&` and `#` would otherwise pass through.

Three review rounds on #45, each finding real gaps. Two are worth recording. The first automated sweep matched `markdown +=`, so every renderer's opening `let markdown = \`# ...\`` escaped it — all four top-level headings. And the sweep wrapped two scoring weights that are our own numbers, not portal strings; both reverted. A grep-driven audit produced a false sense of completeness twice; if anything else surfaces, the answer is a generative test that enumerates portal fields, not a fourth grep.

485 tests, 15 of them new.

### v0.4.116

Ships the two DataStore output fixes below, plus `.greptile/rules.md`: the automated review on #43 produced one confident false positive, so the invariants a generic reviewer cannot know are now stated in the repo.

### DataStore tables no longer hide columns silently

Both markdown renderers in `src/tools/datastore.ts` cut the record table at 8 columns with no notice. On the Messina electoral-lists resource (14 columns) the table stopped right before `cognome`, `nome`, `sesso` and `voti`: a model reading it saw an election dataset with no votes and no candidate names, and nothing told it anything was missing. Row truncation was already handled properly (`... and N more records`, `Total Records`); columns were not.

Both renderers now append a note naming the omitted columns and pointing at the way to retrieve them (`fields` parameter for search, an explicit SELECT list for SQL, or `response_format: "json"`). The JSON path never had the bug — `compactDatastoreResult` passes every column through.

Found while checking what the GovInsider piece on the OKFN Brazil/Uruguay pilot added to `docs/future-ideas.md` (nothing new — it covers the same pilot already recorded on 2026-06-11), but its failure mode is exactly this: the model fills a gap it cannot see.

### `_full_text` no longer eats a table slot

Surfaced by the end-to-end check above: `datastore_search_sql` on `SELECT *` returns CKAN's internal `_full_text` column, which repeats the whole row as one concatenated string. It was taking the first table slot and pushing out a real column, and the same query reported 15 columns via SQL against 14 via `datastore_search`. `_id` was already filtered; `_full_text` now is too, in both renderers and in the JSON output (where it was pure token waste). The two tools now agree on the column count.

465 tests pass; verified end to end against `dati.comune.messina.it`.

## 2026-08-03

### v0.4.115

First release published from CI. No functional change: this exists to exercise the release workflow added earlier today end to end — tag guard, OIDC authentication, provenance attestation — rather than discovering whether it works during a release that actually matters.

Worked on the first try: the job went green in 34s and the attestation binds the tarball to `ondata/ckan-mcp-server`, workflow `release.yml`, ref `refs/tags/v0.4.115`, on a GitHub-hosted runner. `npm view @aborruso/ckan-mcp-server@0.4.115 dist.attestations` returns an SLSA v1 provenance; the same query on the hand-published 0.4.114 returns nothing.

One snag worth remembering: `mcp-publisher` failed with an expired JWT, and re-running `login github` then died with `incorrect_device_code` before the browser step. Neither error named the real cause — the local binary was **1.5.0 from 6 March**, and the device-auth flow changed by **1.8.0**. Updating the binary fixed it. When the registry token expires, check the publisher version too: both were installed the same day and go stale together.



### npm provenance: release workflow on tags

`npm view @aborruso/ckan-mcp-server@0.4.114 dist.attestations` came back empty — packages were published by hand from a local machine, with nothing binding a tarball to the commit that produced it. Adopters could check *which* version was current (see below) but not *where it came from*.

- New `.github/workflows/release.yml`: triggers on `v*` tags, verifies the tag matches `package.json` **before** anything else (npm publishes are irreversible after 72h), then `npm ci` → build → tests → `npm publish --provenance`. Guard tested both ways; `npm test -- --run` confirmed against the current 461-test suite.
- `package.json` had **no `repository` field** — a hard prerequisite for provenance, which would have failed the publish. Set to `ondata/ckan-mcp-server`.
- Release workflow in `CLAUDE.md` rewritten rather than extended: step 5 now warns that pushing the tag *is* the publish, step 9 says explicitly not to run `npm publish` by hand (two paths would collide on `EPUBLISHCONFLICT`), and step 10 must wait for the CI run to go green because the MCP Registry validates that the npm version exists.
- `.readme-full.md` added to `.gitignore`: the `prepack`/`postpack` pair swaps in the short npm README, so a local publish failing between the two hooks leaves the wrong `README.md` in the tree, one `git add .` away from being committed.
- Authentication is **trusted publishing (OIDC)**, not a secret. The first draft used an `NPM_TOKEN`; `npm profile get` then surfaced npm's own warning that "tokens that bypass 2FA are being restricted for direct publishing", which pointed at the mechanism npm now recommends instead. Trusted publishing needs no stored credential, emits provenance by default, and — because the trusted publisher names the GitHub repo explicitly — also settles the open question about the npm scope (`@aborruso`) differing from the GitHub org (`ondata`). The workflow upgrades npm to ≥ 11.5.1 explicitly: Node 22 ships npm 10.x, which falls back to token auth *silently* and would publish unattested. `--provenance` is kept although implied, so that degradation fails the job instead of passing quietly.
- **Not yet active**: the trusted publisher has to be registered by hand on npmjs.com (package → Settings → Trusted Publisher → GitHub Actions → `ondata` / `ckan-mcp-server` / `release.yml`). Until then the workflow runs and fails at the publish step. Note that the workflow filename is part of that identity.

### MCP Registry entry realigned to 0.4.114

Published and verified against the public endpoint: the registry now serves **0.4.114** with `isLatest: true` (updated 2026-08-03T06:01:07Z), and the old 0.4.83 record dropped to `isLatest: false`.

The official MCP Registry entry for `io.github.aborruso/ckan-mcp-server` had been stuck at **0.4.83 since 2026-03-12** — 31 patch releases and almost five months behind npm, while still flagged `isLatest: true`. Clients resolving the server through the registry were pointed at a build predating the v0.4.108 SSRF remediation, and 0.4.83 is still installable from npm.

- Root cause, not a one-off slip: the Release Workflow in `CLAUDE.md` listed the version bump for `package.json` and `manifest.json` but never `server.json`, and `npm publish` does not touch the registry. The drift was structural and would have kept growing.
- Fixed `server.json` (both `version` and `packages[0].version` — two fields, easy to half-update) and rewrote the release workflow: `server.json` added to step 1, a new step 10 for `mcp-publisher publish` placed after `npm publish` since the registry validates that the npm version exists, plus a `curl` one-liner to verify the published entry.
- Surfaced by an unsolicited vendor email selling a £395 "MCP Readiness Audit". The sales pitch was worthless — the remedy it offered has nothing to do with the defect — but the three technical claims all checked out under verification. Worth recording: the finding was real and cost the sender two `curl` calls, which is exactly how long it would have taken us to catch it ourselves with a check in the release procedure.
- Registry tokens (`.mcpregistry_*`) verified: gitignored, never committed.

## 2026-07-31

### v0.4.114

structuredContent capped like the text (closes #39).

The v0.4.113 cap applied to `content[].text` only, so any client reading the structured channel got the full payload — `ckan_tag_list limit=1000` on dati.gov.it: ~50K of text against 65,382 uncapped characters. The limit was a fiction for those clients.

- New `jsonToolResult()`: truncates once via `truncateJson` and parses the result back into `structuredContent`, so the two channels cannot disagree and `_truncated`/`_original_count` reach structured readers too. Applied to 13 call sites.
- `ckan_status_show` and `ckan_find_portals` pair structured output with Markdown text, so there is no truncated JSON to derive it from: they cap it on its own via the new `cappedStructured()`. My first pass left them uncapped calling them "bounded by shape" — wrong, as review pointed out: `status_show` is echoed straight from the portal, and the 50-result limit on `find_portals` bounds the number of entries, not the length of their titles and URLs. Only the `all_fields=false` count branches of `ckan_organization_list`/`ckan_group_list` stay outside the cap: a single integer.
- **Correction**: the deferral in v0.4.113 claimed capping would drop rows from `datastore-table-ui`. That was wrong and never verified — the UI resource is commented out in `src/resources/index.ts:18` and never registered, and `ckan_datastore_search` returns no `structuredContent` at all. No exception was needed. Same failure mode as the bug being fixed: a plausible claim about the code that nobody checked.
- 7 new tests (461 total), covering a payload long in a single field rather than in many, and a bounded-count list whose entries are individually oversized. Docs realigned: `README.md`, `docs/JSON-OUTPUT.md`, `docs/DECISIONS.md`, `CLAUDE.md` all asserted the uncapped behaviour.
- Released end to end: tag, GitHub release with DXT and skill, npm `0.4.114`, Cloudflare version `36b611fd`. Verified on the public endpoint after waiting for edge propagation — `tag_list limit=1000`: 49,938 characters on both channels, byte-identical, `_truncated` set. `status_show` and `find_portals` legitimately differ across channels: Markdown text against JSON structured output, two renderings of the same data.
- Process note: check edge propagation with an active probe, not a fixed wait. The v0.4.113 verification measured the old code because it ran seconds after deploy, and briefly looked like a broken release.

### v0.4.113 — release addendum

Released the same day: tag, GitHub release with DXT and skill, npm `0.4.113`, Cloudflare version `1cac40ea`. Also merged #38 (`docs: document user-facing limits`, contributed by `averyquinnhq`), which closed #37, and disabled the `claude-code-review` workflow: it cannot pass on fork PRs, since GitHub withholds secrets and the OIDC token for `pull_request` events from forks, so the job dies on token setup regardless of the diff. The file is kept in the repo. `CONTRIBUTING.md` now also states that `build:tsc` is not a gate — a contributor exhausted 8 GB of heap on it before reporting they could not pass it, because the warning lived only in `CLAUDE.md`.

### v0.4.113

JSON output always parseable (issue #39).

The docs promised "always valid JSON"; the code did not deliver it. Surfaced while reviewing PR #38 (an AI contribution by `averyquinnhq`), which documented the real behaviour and contradicted issue #37 — the PR was right.

- **Live repro**: `ckan_tag_list limit=1000` on dati.gov.it → 50,046 characters, `JSON.parse` fails. Not a corner case: an ordinary call.
- **`truncateJson`**: the last-resort branch cut the serialized string (`truncateText(JSON.stringify(...))`, with an in-code comment admitting "may produce invalid JSON"). It now empties arrays progressively and, when that is not enough, degrades to a valid `{_truncated, _error}`. `SHRINKABLE_KEYS` extended (+`rows`, `datasets`, `portals`, `facets`, `fields`) with a sacrifice order: bulk rows first, `fields` last.
- **8 tools + 4 Resources** used `truncateText(JSON.stringify(...))` directly: routed through `truncateJson`. `sparql_query` appended `/* output truncated */` to cut JSON (JSON has no comments): rewritten.
- **4 tools with no cap at all**: `ckan_get_mqa_quality`, `ckan_get_mqa_quality_details` (bare JSON.stringify), `ckan_find_portals`, `ckan_status_show` (markdown).
- **A third unparseable path**: no `catch` honoured `response_format` — every error came back as prose even with `json`. New `formatError()`; errors now return `{error, _error: true}` plus `isError: true`. Zod validation errors stay textual (emitted by the SDK before the handler runs).
- **`structuredContent` stays uncapped** (65,382 characters against 50,000 of text on tag_list): capping it would drop rows from `datastore-table-ui`, which consumes it. Decision deferred, documented in `docs/DECISIONS.md`.
- 10 new tests (`truncateJson` had none), 453 passing. E2e: `tag_list` from PARSE-FAIL to parse-ok; real errors parseable in json mode.
- `CONTRIBUTING.md`: section on AI-assisted contributions (disclosure, small diffs, verifiable claims).
- Review follow-up: `addDemoFooter()` was appended to JSON output in `quality.ts`, breaking parsing on Workers — now wraps the Markdown branch only, inside `truncateText`. Added `isError: true` to the two non-dati.gov.it guards. The `truncateJson` fallback now degrades further so it always respects small limits. 454 passing.

## 2026-07-09

### v0.4.112

Security — Round 3: hardening (closes the last group of advisories in triage).

- **Error reflection**: `makeCkanRequest` no longer embeds the upstream body (`JSON.stringify(decodedData)`) in the error returned to the caller — now a generic action-scoped message, with detail on stderr only (truncated). `worker.ts` catch-all: removed `error.message` from the JSON-RPC `data` field (server-side logging only). Closes the semi-blind read channel of the SSRF.
- **postMessage UI** (`resources/datastore-table-ui.ts`): the host origin is pinned from the reply to the `ui/initialize` handshake; messages carrying data are accepted only from that origin, and outbound messages use an explicit target origin (never `'*'`).
- **Prompt injection on org/group**: extended the c499 containment to the `organization.ts` and `group.ts` renderers — `description` in an untrusted block (`wrapUntrusted`), newlines collapsed in lists.
- 3 new tests (error no-leak, org/group description fencing); 443 passing. E2e: generic error on 404 (no internal body), normal requests fine. Worker build fine.

### v0.4.111

Security — Round 2: three distinct low-cost bugs.

- **MQA allowlist bypass** (`isValidMqaServer`, `tools/quality.ts`): unanchored regex replaced by URL parsing plus exact host comparison (`dati.gov.it`/`www.dati.gov.it`). Suffix (`dati.gov.it.attacker.com`) and userinfo (`dati.gov.it@attacker.com`) tricks are now rejected.
- **Decompression bomb / unbounded buffering** (`utils/http.ts`): response size cap (`maxContentLength`/`maxBodyLength` on axios plus a byte check on `arrayBuffer` in the fetch branch, default 32MB) and decompression output cap (`maxOutputLength` on gunzip/brotli/inflateSync plus a check on DecompressionStream, default 64MB). Override via `CKAN_MAX_RESPONSE_BYTES`/`CKAN_MAX_DECOMPRESSED_BYTES`. Stops OOM/stalls from hyper-compressed payloads.
- **Cache-key collision** (`utils/cache.ts`): `canonicalizeParams` now produces typed canonical JSON (recursive sort) instead of a `k=v` join with unescaped `&`; `buildCacheKey` frames it in `JSON.stringify([url,action,canon])`. `{q:"budget",rows:10}` and `{q:"budget&rows=10"}` no longer collide.
- 2 new tests (plus updated regressions); 440 passing. E2e: valid MQA host reaches data.europa.eu, bypass rejected, normal requests fine. Worker build fine.
- Further hardening in progress for upcoming releases.

### v0.4.110

Security — Round 1: SSRF cluster on the `fetch` path (GHSA-vmrr, GHSA-38f8; GHSA-8hxx clarified):

- **Centralized `safeFetch()`** in `utils/http.ts`: `redirect:"manual"` plus re-validation of every hop (`validateServerUrl` + `assertHostnameResolvesSafe`), bounded hops, `httpsOnly` option. Closes redirect-SSRF (e.g. a public endpoint 302-ing to `169.254.169.254`) without breaking legitimate canonical redirects. Used by `sparql_query` (3 fetches) and by the MQA metrics fetch in `quality.ts`.
- **`assertHostnameResolvesSafe` is now fail-closed**: it distinguishes "DNS module absent (Workers) → no-op" from "resolution failed → throw". Previously a DNS error let the request proceed (fail-open / TOCTOU).
- **GHSA-8hxx**: verified that WHATWG `URL` already normalizes IPv4 encodings (int/hex/octal/short) to dotted-decimal before `validateServerUrl` → the existing check already covers them. No code added (the advisory PoC tested the regex against raw strings, not the parsed hostname). Only a comment and regression tests. The remaining `::7f00:1` (IPv4-compatible IPv6) is not routable, as the advisory itself concedes.
- MQA fetch: constant host (`data.europa.eu`), so hardening for consistency rather than a real vector.
- 6 new tests (redirect→internal blocked, redirect→non-HTTPS rejected, fail-closed on DNS error, IPv4 encodings blocked). 438 passing. E2e: Wikidata via `safeFetch` fine, internal IP blocked. Worker build fine.
- Further security hardening in progress for upcoming releases.

### v0.4.109

Security hardening — 3 advisories, "poison and door" (environmental risk before the knives):

- **GHSA-3369** (second-order SSRF, `ckan_list_resources`): source-portal probing is now **opt-in** (`check_source_portal` defaults to `false`). It used to be ON: listing a dataset's resources contacted hosts and ports taken from the dataset's own data (confused deputy + port-scan oracle + amplification via `Promise.all`). Added: ports other than 80/443 dropped in `extractSourcePortal` (uses `hostname`, not `host`), fan-out capped at 10 probes.
- **GHSA-c499** (indirect prompt injection): free-text portal fields (`notes`, resource `description`) were rendered verbatim in the output. They are now wrapped in a delimited `untrusted` block with a warning (`wrapUntrusted`), with inner fences neutralized; portal URLs are scheme-validated (http/https only) and rendered as inline code (`safeUrlText`); `ckan_list_resources` table cells are neutralized (`|`, newlines). Containment, not a complete fix — documented for integrators.
- **GHSA-v3j5** (exposed HTTP transport): binds to **`127.0.0.1`** by default (was `0.0.0.0`), `enableDnsRebindingProtection` plus `allowedHosts`/`allowedOrigins`. `docker-compose.yml` publishes on `127.0.0.1:3000:3000` (with `CKAN_HTTP_HOST=0.0.0.0` inside the container). New env vars: `CKAN_HTTP_HOST`, `CKAN_HTTP_ALLOWED_HOSTS`, `CKAN_HTTP_ALLOWED_ORIGINS`. Closing this door downgrades the whole SSRF cluster from "remote" to "local".
- 4 new tests; 432 passing. Verified e2e against a real HTTP deployment (loopback bind, 403 on disallowed Host, no probing by default, notes fenced). Worker build fine.
- Docs: README (HTTP env var table), SKILL (source-portal now opt-in), docker/README, docker-compose.
- **Not done yet** (fetch SSRF cluster, MQA regex, cache, decompression bomb, postMessage UI): knives and hardening, in later rounds.

## 2026-06-22

### v0.4.108

- Security fix (GHSA-798p-78g2-v556): close DNS-name SSRF bypass — `validateServerUrl` only checked the hostname string, so a name resolving to an internal IP (e.g. `lvh.me` → `127.0.0.1`, `*.nip.io` → cloud IMDS) bypassed the guard. Added DNS resolution + validation of every resolved IP, with connection pinning via a custom `lookup` agent (closes DNS-rebinding and redirect-to-internal) on the Node/axios path; pre-resolution check on the fetch-based `sparql_query` (HTTPS-only). Extracted `isBlockedIp` shared by literal and resolved-IP guards. `maxRedirects: 5` on CKAN requests.
- Hardening: the network-exposed HTTP transport now refuses to start without `CKAN_ALLOWED_DOMAINS` (default-deny), unless explicitly opted out with `CKAN_HTTP_ALLOW_ALL=true` (logs a warning). stdio stays open. Cloudflare Worker unaffected (CF sandbox already blocks internal addresses).
- 11 new tests (isBlockedIp, SSRF-safe lookup, allowlist gate, DNS-bypass on sparql). Verified end-to-end against a real HTTP deployment.
- Reported by: EchoSkorJjj

## 2026-06-18

### v0.4.107

- `ckan_package_show`: surface DCAT-AP fields already returned by package_show but previously hidden in markdown output — Rights Holder (`holder_name` via readDcatExtra), Publisher (`publisher_name`), Update Frequency (`frequency`), Language (`language`), Access Rights (`access_rights`). Each printed only when present; no new tools or API calls. `conforms_to` deliberately excluded (renders as raw JSON). Verified on dati.gov.it (DCAT-AP-IT) and open.canada.ca (no regression).

## 2026-05-31

### v0.4.106

- Security fix (GHSA-g84h-j7jj-x32p): block `ip6-localhost` and `ip6-loopback` SSRF bypass — hostname aliases present in `/etc/hosts` on Linux that resolve to `::1` but bypassed the existing SSRF filter (GHSA-3xm7-qw7j-qc8v); replaced single `localhost` check with a blocked-hostname `Set`; 2 new unit tests added
- Reported by: hibrian827

## 2026-05-25

### v0.4.105

- Fix (scoring): `ckan_find_relevant_datasets` now scores `holder_name` (DCAT-AP_IT `dct:rightsHolder`) and `publisher_name` (`dct:publisher`) as distinct weighted fields, separate from `organization`
- Rationale: on federated catalogs (e.g. `dati.gov.it`, but the pattern applies to any portal harvesting from sub-publishers), `organization` is the harvesting catalog (e.g. `regione-puglia`), NOT the data owner. Queries like "datasets from Comune di Lecce" previously scored 0 on the owner field when the dataset was harvested via Regione Puglia or a local action group, missing the actual `rightsHolder`
- The fields are read from `extras[]` (the authoritative DCAT-AP_IT location on Italian portals) with fallback to root-level. On dati.gov.it, `package_search` exposes `holder_name` and `publisher_name` both in `extras[]` (correct DCAT values) and at root (often overwritten by the harvester with the organization name); reading only the root would be wrong. The root-level fallback preserves correct behavior on non-DCAT-AP_IT portals (data.gov, open.canada.ca)
- Bug surfaced on real-world Puglia datasets: `defibrillatori-esterni` (extras.holder=Comune di Mesagne, root.holder=GAL Terra dei Messapi, organization=GAL Terra dei Messapi) and `defibrillatori-dae-progetto-comune-cardioprotetto` (extras.holder=Comune di Lecce, organization=Regione Puglia)
- Defaults: `holder=4` (peer with `title` — actual institutional owner per DCAT-AP_IT), `publisher=2` (lower because sometimes a technical role like "Redazione OD" rather than the institution)
- API: `weights` object accepts two new optional fields (`holder`, `publisher`); backward-compatible — clients not setting them get the improved scoring by default
- Types: added `holder_name?: string` and `publisher_name?: string` to `CkanPackage` interface (previously accessed via index signature)
- Added internal helper `readDcatExtra(dataset, key)` that encapsulates the extras-first, root-fallback lookup
- Score breakdown markdown and JSON outputs include `holder` and `publisher` per dataset
- Validated against live `package_search` responses on dati.gov.it: defibrillatori-esterni (Mesagne) 6 → 12, comune-cardioprotetto (Lecce) 10 → 13

## 2026-05-20

### v0.4.104

- Source portal DataStore fallback + LLM error hints (see 2026-05-18 entries below)

## 2026-05-18

- Source portal DataStore fallback: `ckan_list_resources` now probes the source portal when a resource has `datastore_active=false` and its download URL belongs to a different CKAN instance (harvested dataset pattern). Adds `source_datastore_active` and `source_portal_url` fields to output. New `check_source_portal` parameter (default `true`) to skip extra HTTP calls. New `extractSourcePortal()` utility in `url-generator.ts`. Scoped to CKAN-to-CKAN harvesting (detects `/resource/{uuid}/` URL pattern). 12 new tests → 399 total.
- LLM error hints: add `CkanApiError` class to `makeCkanRequest` (carries `status` + `action`); add `formatCkanError()` with hint table mapping HTTP status/action → actionable suggestion for the LLM (404 datastore → `ckan_package_show`, 404 package → `ckan_package_search`, 400 SQL → check columns, 503 → retry, etc.)
- Replace raw `error.message` interpolation in all tool catch blocks (datastore, package, organization, group, analyze, portal-discovery, quality) with `formatCkanError()`
- Replace fragile string-match in `organization.ts` (`includes('CKAN API error (500)')`) with `error instanceof CkanApiError && error.status === 500`
- Tests: 9 new unit tests for `CkanApiError` and `formatCkanError` → 387 total (381 pass, 6 skipped)

## 2026-04-22

- Security: add optional domain allowlist (`CKAN_ALLOWED_DOMAINS` env var) in `validateServerUrl()`; blocks requests to unlisted public domains — CERT-AgID MCP recommendation
- Security: add structured audit logging to stderr for all `makeCkanRequest` calls in Node modes (stdio + http); fields: `ts`, `server`, `action`, `cache_hit`, query params — CERT-AgID MCP recommendation
- Tests: 8 new tests (4 allowlist, 3 audit log) → 383 total (377 pass, 6 skipped)

## 2026-04-14

### v0.4.102

- Add `cache_hit` field to worker telemetry log entries
- `getLastCacheHit()` exported from `src/utils/http.ts`; `worker.ts` logs after response with `cache_hit: true/false`
- Enables cache hit rate analysis in `worker_events_flat.jsonl`

### v0.4.101

- Add per-portal upstream rate limiter (`src/utils/rate-limiter.ts`)
- Token bucket algorithm, one independent bucket per hostname
- Integration in `makeCkanRequest`: cache hit bypasses limiter; only upstream fetches consume tokens
- Config: `CKAN_RATE_LIMIT_ENABLED`, `CKAN_RATE_LIMIT_RPS` (default 5), `CKAN_RATE_LIMIT_BURST` (default 10), `CKAN_RATE_LIMIT_MAX_WAIT_MS` (default 5000)
- Per-call bypass via `opts.rateLimit: false`; disabled by default in Vitest runs
- `RateLimitError` thrown when wait exceeds `maxWaitMs` (includes hostname + wait ms)
- 13 new unit tests; suite now 370 tests, all green
- OpenSpec: `add-upstream-rate-limiter`

### v0.4.100

- Add read-through HTTP cache layer in `makeCkanRequest` (`src/utils/cache.ts`)
- Backends: Cloudflare Cache API on Workers, bounded in-memory LRU on Node
- Action-based TTL: metadata 300s, datastore 60s, status 3600s; fallback configurable
- Env vars: `CKAN_CACHE_ENABLED`, `CKAN_CACHE_TTL_DEFAULT`, `CKAN_CACHE_MAX_ENTRIES`, `CKAN_CACHE_MAX_ENTRY_BYTES`
- Per-call bypass via `makeCkanRequest(..., { cache: false })`; errors and oversize payloads never cached
- 29 new unit tests; suite now 357 tests, all green
- Measured locally: 348 ms cache miss → 13 ms cache hit on identical `package_search` calls (~27×)
- OpenSpec: `add-http-cache-layer` (proposal + design + spec)

## 2026-04-09

### v0.4.99

- Fix `resolveSearchQuery`: `*:*` and fielded queries (e.g. `title:X`) are no longer wrapped in `text:(...)` when auto-detected parser override is "text" — `escapeSolrQuery` was turning `*:*` into `\*\:\*`, returning 0 results on portals like dati.comune.messina.it

## 2026-04-05

- Fix `ckan_package_search`: quoted phrases (e.g. `"aree protette"`) now work inside `text:(...)` wrapping — removed `"` from `escapeSolrQuery` special chars so phrase queries are preserved

## 2026-04-03

### v0.4.97

- Improve tool parameter descriptions for Code Mode compatibility (group, tag, package tools)
- Add `.describe()` to all parameters in `ckan_group_list`, `ckan_group_show`, `ckan_group_search`
- Add `.describe()` to all parameters in `ckan_tag_list`
- Improve `ckan_package_show` parameter descriptions (server_url example, id UUID/slug hint)

## 2026-03-26

### v0.4.96

- Add `dati.regione.sicilia.it` (Sicily open data portal) to `portals.json` with `force_text_field: false` — CKAN 2.6.8 does not support the `text:(...)` query wrapper

### v0.4.95

- Show `Portal Locale` (`locale_default`) in `ckan_status_show` markdown output
- Add query language hint to `ckan_package_search` description: check locale before searching
- Update skill query construction rule: dynamic locale check via `ckan_status_show` instead of hardcoded portal table

### v0.4.94

- Add `data.gov.ua` (Ukraine open data portal) to `portals.json` with explicit `force_text_field: false` to prevent auto-detection from incorrectly wrapping Solr queries in `text:(...)`, which caused 0 results

## 2026-03-24

### v0.4.93

- fix(worker): return 405 immediately for GET /mcp — prevents bot scanners from hanging the Worker and consuming CPU quota

## 2026-03-23

### v0.4.92

- fix(http): create server + transport per request — SDK 1.26.0 security fix enforces stateless transport cannot be reused across requests

### v0.4.91

- fix(worker): create server + transport per request — SDK 1.27.1 enforces stateless transport cannot be reused across requests

## 2026-03-22

### v0.4.90

- chore(deps): update `@modelcontextprotocol/sdk` 1.25.2 → 1.27.1 — fixes Claude Desktop crash with MCP protocol `2025-11-25`

## 2026-03-19

### v0.4.89

- fix(`tools/organization.ts`): `ckan_organization_search` lowercases pattern before Solr query — fixes case-sensitive search (e.g. "Roma" → no results)

### v0.4.88

- fix(`tools/organization.ts`): `ckan_organization_search` now shows `view_url` in markdown table and JSON output; `ckan_organization_show` JSON includes `view_url` — all using `portals.json` custom patterns



- evals(`evals/tool-selection`): tool selection eval pipeline — synthetic NL query generation (Gemini, 1583 records), train/eval split, fine-tuning Qwen2.5-0.5B with Unsloth on Colab T4; 86.3% accuracy on 8 tools; model published at huggingface.co/aborruso/ckan-tool-selector

## 2026-03-17

- fix(`tools/sparql.ts`): add `; charset=utf-8` to POST Content-Type — fixes accented chars corruption in SPARQL queries (issue #22)

## 2026-03-16

- docs(`tools/datastore.ts`): add security note to `ckan_datastore_search_sql` — clarifies SQL forwarding boundary; bump v0.4.86
- security(`tools/sparql.ts`): apply `validateServerUrl()` to `sparql_query` — blocks SSRF via private IPs (gap from GHSA-3xm7-qw7j-qc8v); 1 new test

## 2026-03-15

- security(`utils/http.ts`): add `validateServerUrl()` — blocks SSRF via private/loopback IPs, link-local, and non-HTTP/S protocols; 15 new tests

## 2026-03-14

- fix(`worker.ts`): add OPTIONS preflight handler at `/mcp` — was returning 405, blocking CORS-based connectors (e.g. Dify)

## 2026-03-12

- chore(`package.json`, `server.json`): fix mcpName to `io.github.aborruso/ckan-mcp-server` (ondata org not authorized); bump to v0.4.83
- chore(`package.json`, `server.json`): add `mcpName` for MCP Registry publication (`io.github.ondata/ckan-mcp-server`); bump to v0.4.82

## 2026-03-10

- fix(`worker.ts`+`worker_telemetry_flatten.py`): `ckan_find_portals` now logs `country`, `language`, `has_datastore`, `min_datasets` — previously always `null` in `worker_events_flat.jsonl`
- fix(`worker.ts`): `sparql_query` now logs correct `server` field — was always `""` because logging code read `server_url` but SPARQL tool uses `endpoint_url`; fix: `a['server_url'] ?? a['endpoint_url'] ?? ''`

## 2026-03-08

- fix(skill): bilingual query rule made conditional — use native language only on monolingual portals (dati.gov.it → IT, data.gov → EN); bilingual only on multilingual portals (data.europa.eu, open.canada.ca)
- fix(skill): geographic qualifiers (city/region/country) must never be OR-joined with topic terms — always use `fq` or AND; OR-joining a place name inflates results with off-topic datasets

## 2026-03-08

- feat(`package.ts`): auto-detect Solr parser mode for unknown portals via probe query `data OR dati` (2 parallel rows=0 calls); if text count > default count × 2 → use text:(...) wrapping; result cached per portal URL for session lifetime
- feat(`portal-config.ts`): add `isPortalSearchExplicitlyConfigured()` to distinguish known vs unknown portals
- fix(`package.ts`): auto-convert `NOW` date math to ISO dates for `issued` and `modified` fields in `q` and `fq` — these are CKAN extra fields not native Solr fields, so `NOW` syntax returned 0 results on all portals tested (dati.gov.it, catalog.data.gov); ISO dates work universally
- fix(`package.ts`): fix `content_recent` clause to use ISO date for `issued` field (same root cause)
- docs(`tools.md`): clarify date math limitation — `NOW` only works on `metadata_modified`/`metadata_created`; `issued`/`modified` require explicit ISO dates (now auto-converted by server)

## 2026-03-07 (v0.4.77)

- fix(`http.ts`): remove `Referer`, `Sec-Fetch-*`, `Upgrade-Insecure-Requests` from axios headers — these triggered WAF block on BA Data (data.buenosaires.gob.ar) and other portals with strict WAF rules; dati.gov.it unaffected

## 2026-03-06 (v0.4.75)

- fix(`ckan_find_portals`): deduplicate portals by hostname, preferring https over http
- feat: new tool `ckan_find_portals` — discovers CKAN portals from datashades.info registry (~950 portals); filters by country, keyword, min_datasets, language, has_datastore; LLM translates country to English

## 2026-03-06 (v0.4.74)

- fix: use `z.coerce.number()` for all numeric tool parameters — fixes validation errors when MCP clients pass numbers as strings (closes #16)

## 2026-03-05 (v0.4.73)

- feat: `package_show` now includes `api_json_url` for dataset and each resource (direct CKAN API JSON link)
- fix: `api_json_url` uses portal-specific API path via `getPortalApiPath` instead of hardcoded `/api/3/action`

## 2026-03-05 (v0.4.72)

- fix: `package_show` JSON now includes `hvd_category`, `applicable_legislation`, `frequency`, `language`, `publisher_name`, `holder_name`
- fix: `fq` parameter docs warn about correct Solr OR syntax and `extras_` prefix for CKAN extras fields

## 2026-03-04 (v0.4.71)

- feat: new MCP prompt `ckan-search-hvd` — guided HVD search using `hvd.category_field` from `portals.json`; fallback to keyword search for unconfigured portals

## 2026-03-04 (v0.4.70)

- feat: `ckan_status_show` now shows HVD dataset count when portal has `hvd.category_field` configured in `portals.json`

## 2026-03-04 (v0.4.69)

- feat: `ckan_package_search` and `ckan_package_show` JSON output now include `view_url` field pointing to the dataset page on the source portal

## 2026-03-04 (v0.4.68)

- feat: SPARQL endpoint config in `portals.json` — `sparql.endpoint_url` + `sparql.method` per portal (Italy: `lod.dati.gov.it/sparql`, GET-only)
- feat: `ckan_status_show` now shows SPARQL endpoint when configured for the portal
- fix: `sparql_query` — GET fallback on 403/405 for endpoints that reject POST; User-Agent set to `Mozilla/5.0 (compatible; CKAN-MCP-Server/1.0)` (required by AWS WAF on lod.dati.gov.it)
- refactor: `portal-config.ts` — added `SparqlConfig` type, `getSparqlConfig(endpointUrl)`, `getPortalSparqlConfig(serverUrl)`; tool count 18→19

## 2026-03-04 (v0.4.67)

- improve: `sparql_query` — validate SELECT-only, auto-inject LIMIT (default 25, max 1000), truncate output at CHARACTER_LIMIT; +11 tests (310 total)
- remove: `europa_dataset_search` tool and related files (`src/tools/europa.ts`, `src/utils/europa-http.ts`, Europa types in `src/types.ts`, docs, tests); tool count 19→18

## 2026-03-04 (v0.4.66)

- feat: add `sparql_query` tool — execute SPARQL SELECT against any public HTTPS endpoint (e.g. data.europa.eu/sparql, DBpedia, Wikidata)
- feat(europa): update `europa_dataset_search` description to suggest `sparql_query` for publisher aggregations and queries not exposed as facets
- test: add 12 tests for `sparql_query` (querySparqlEndpoint, formatSparqlMarkdown, formatSparqlJson)

## 2026-03-04 (v0.4.65)

- feat(europa): add `publisher` to `ALLOWED_FACETS` in `europa_dataset_search` — now shows top publishers per query

## 2026-03-04 (v0.4.64)

- fix(europa): `q=*` now correctly returns all 1.7M+ datasets — Europa API ignores `q` when omitted; sending `q=*` was causing Elasticsearch to return only ~6k results; match-all queries (`*`, `*:*`) now omit the `q` parameter

## 2026-03-04

- feat: expose Europa API facets in `europa_dataset_search` — country, format, categories, and 15 more facet types now rendered as tables (markdown) and compact objects (JSON, top 15 items per facet)
- feat: add `is_hvd` boolean filter to `europa_dataset_search` — search only among High Value Datasets
- refactor: filter Europa facets to 8 useful ones (country, categories, format, is_hvd, scoring, language, subject, hvdCategory), resolve multilingual titles to requested lang, JSON output 52KB→12KB
- feat: compact JSON output for heavy tools — `package_search`, `package_show`, `organization_list/show`, `group_list/show`, `datastore_search/search_sql` now return only essential fields in JSON mode (~70% token reduction)
- feat: `truncateJson()` — JSON-safe truncation that shrinks arrays instead of cutting mid-string, always produces valid JSON
- fix: filter `_id` field from datastore JSON output (already done in markdown)
- docs: add `docs/JSON-OUTPUT.md` — complete field schema for all tools in JSON mode
- feat: add `europa_dataset_search` tool for European Data Portal (data.europa.eu) — searches 1.7M+ datasets across all EU countries with country filter, multilingual support, and HVD badge
- new files: `src/utils/europa-http.ts`, `src/tools/europa.ts`, `tests/integration/europa.test.ts`
- types: add `EuropaDataset`, `EuropaDistribution`, `EuropaMultilingualField`, `EuropaLabelledValue` interfaces
- JSON output filters multilingual fields to requested language only (compact response)
- fix(http): add AbortController 30s timeout to Workers fetch — prevents hang when CKAN server is slow (root cause of Worker timeout errors)

## 2026-03-03 (v0.4.59)

- packaging: add DXT one-click install support — `manifest.json` + `npm run pack:dxt` script produces `ckan-mcp-server.dxt` for Claude Desktop
- docs: add "One-click install" section in README Claude Desktop section
- release workflow: DXT artifact now uploaded to GitHub releases

## 2026-03-02 (v0.4.58)

- tools: add HVD note on synthesis queries — when `q=*:*` + org/tag facets (or `rows=0`) on dati.gov.it, auto-fetch real-time HVD count and append EU Reg. 2023/138 note to markdown output
- portals: add `hvd.category_field` config to dati.gov.it in `portals.json`
- utils: export `getPortalHvdConfig()` from `portal-config.ts`

## 2026-03-02

- worker: enable Cloudflare Workers Logs (`[observability]` in `wrangler.toml`)
- worker: log structured JSON for every tool call (tool, server, q, fq, id, sql, etc.)

## 2026-03-02 (v0.4.57)

- portals: add `data.stadt-zuerich.ch` (City of Zurich) with custom `organization_view_url` pointing to CKAN backend
- docs: add `data.stadt-zuerich.ch` to verified portals table in `src/README.md`
- docs: add `data.opentransportdata.swiss` to known issues (API on separate domain, requires API key)
- tools: add "no data found" note to all no-results responses to discourage LLM hallucination
- docs: add LLM hallucination note to README Troubleshooting section

## 2026-03-01

- docs: rewrite README intro — plain-language description, two-path table (local vs hosted), audience statement
- docs: add MIT license badge to README badge row
- docs: add "Use it in your favorite tool" section (ChatGPT, Claude Code, Claude Desktop, Gemini CLI, VS Code)
- docs: backup of previous README saved as README.bak.md

## 2026-02-28 (v0.4.53)

- feat: new tool `ckan_analyze_datasets` — search + DataStore schema introspection in one call; includes `info.label`/`info.notes` from DataStore Dictionary when available
- feat: new tool `ckan_catalog_stats` — portal overview (total datasets, categories, formats, organizations) via single faceted query
- refactor: `quality.ts` tools migrated from deprecated `server.tool()` to `registerTool()` with full annotations
- tests: 287 passing (+15 new tests)

## 2026-02-28 (v0.4.52)

- fix: HTTP transport — `/.well-known/oauth-authorization-server` now returns JSON 404 instead of HTML; fixes Claude Code HTTP transport connection failure
- fix: `ckan_datastore_search` — `limit` min changed 1→0; allows column discovery without fetching data
- docs: `ckan_datastore_search` description updated — fields always returned, `limit=0` pattern documented

## 2026-02-27 (v0.4.51)

- refactor: domain types for all tool files — `CkanTag`, `CkanResource`, `CkanPackage`, `CkanOrganization`, `CkanField`, `CkanDatastoreResult` in `src/types.ts`; `any` reduced 32 → 1
- refactor: extract rendering functions from handler closures → named exports in `datastore.ts`, `organization.ts`, `group.ts`, `status.ts`; +26 unit tests
- fix: datastore table — skip `_id` column, increase cell truncation 50 → 80 chars
- fix: org/group show — dataset heading now shows `showing M of N returned — T total`
- tests: 191 → 272; all passing

## 2026-02-27 (continued 2)

- fix: datastore table — skip `_id` column, increase cell truncation 50→80 chars
- fix: org/group show — `## Datasets (N)` → `## Datasets (showing M of N returned — T total)`
- tests: 270 → 272; all passing

## 2026-02-27 (continued)

- refactor: extract markdown rendering from handler closures into exported functions in `datastore.ts`, `organization.ts`, `group.ts`, `status.ts`
- add 26 unit tests across 4 new test files (`datastore-formatting`, `organization-formatting`, `group-formatting`, `status-formatting`)
- test count: 244 → 270; all passing

## 2026-02-27

- refactor: add CKAN domain types (`CkanTag`, `CkanResource`, `CkanPackage`, `CkanOrganization`, `CkanField`, `CkanDatastoreResult`) to `src/types.ts`
- replace `any` in exported tool functions across `package.ts`, `datastore.ts`, `organization.ts`, `group.ts`, `quality.ts`, `tag.ts` — 32 → 1 remaining (internal handler variable)
- no behavioral change; 244 tests passing

## 2026-02-26 (v0.4.50)

- `ckan_list_resources`: add `format_filter` param (case-insensitive, client-side) — e.g. 72 resources → 8 CSV; header shows "Total: 72 (showing 8 CSV)"
- `ckan_package_search`: OR tip on zero results — when a plain multi-term query returns 0, suggest the OR version (e.g. `"a b c"` → `"a OR b OR c"`)
- `ckan_package_search`: accent fallback — if query returns 0 results and contains accented chars, retry with accent-stripped query; note shown in output
- `ckan_package_show`: always show DataStore status per resource
  - `✅ Available` / `❌ Not available` / `❓ Not reported by portal`
  - Previously silent when field absent (e.g. dati.gov.it); now explicit

## 2026-02-25 (v0.4.49)

- Disable DataStore Table UI component (MCP Apps) pending use-case design
  - Reverted `registerAppTool` → `server.registerTool` in datastore.ts and package.ts
  - Removed `_meta.ui`, `structuredContent` from tool responses
  - Commented out UI resource registration in resources/index.ts
  - Skipped UI test suite (6 tests)
  - All source files preserved (`src/ui/`, `src/resources/datastore-table-ui.ts`)
  - Tests: 227 passed, 6 skipped

## 2026-02-25 (v0.4.48)

- Add workflow guidance ("Typical workflow: ...") to all 15 tool docstrings
  - Inspired by datagouv-mcp pattern; steers LLMs toward correct multi-step usage
- Add `ckan_list_resources` tool (16th tool)
  - Compact table of resources: name, format, size, DataStore flag, resource ID
  - Helps LLMs assess available files before deciding how to access data
  - Tested against dati.gov.it and dati.comune.messina.it (DataStore active)
- Update `docs/future-ideas.md` with datagouv-mcp analysis
- Tests: 233 (was 228)

## 2026-02-23 (v0.4.47)

- DataStore Table UI: add hyperlinks on dataset titles, open in new tab
- DataStore Table UI: increase spacing (body padding, header/controls gap, th/td padding)

## 2026-02-23 (v0.4.46)

- Fix Workers: use `Accept-Encoding: identity` in fetch branch to avoid gzip decompression failures
  - Cloudflare Workers `DecompressionStream` was silently failing on gzip responses
  - `Accept-Encoding: identity` prevents server from sending compressed responses
  - Eliminates the binary garbage output on all CKAN API calls from Workers

## 2026-02-23 (v0.4.45)

- Fix MCP Apps: add timeout fallback to SEP-1865 handshake
  - If host doesn't respond to `ui/initialize` within 1.5s, send `initialized` anyway
  - Handles hosts with partial spec support without blocking the widget forever
  - Fixed in both `src/ui/datastore-table.html` and inlined HTML in `src/resources/datastore-table-ui.ts`

## 2026-02-23 (v0.4.44)

- Fix MCP Apps: implement mandatory SEP-1865 handshake in DataStore Table Viewer HTML
  - Widget now sends `ui/initialize` request to host on load
  - After host response, sends `ui/notifications/initialized`
  - Without this handshake, compliant hosts (MCPJam, Goose, etc.) never send `tool-result`
  - Fixed in both `src/ui/datastore-table.html` and inlined HTML in `src/resources/datastore-table-ui.ts`
  - Confirmed working in MCPJam (interactive table renders correctly)

## 2026-02-22 (v0.4.43)

- Fix MCP Apps message listener to use correct JSON-RPC method per ext-apps spec:
  - `ui/notifications/tool-result` (was `ui/toolResult`) with data in `msg.params.structuredContent`
  - Fixed in both `src/ui/datastore-table.html` and inlined HTML in `src/resources/datastore-table-ui.ts`
  - Kept fallbacks for older/alternative message shapes

- Audit and improve Zod parameter descriptions across all tools for "code mode" SDK compatibility:
  - `ckan_organization_list/show/search`: added `.describe()` on all parameters (previously none)
  - `ckan_datastore_search`: added `.describe()` on all parameters (previously none)
  - `ckan_datastore_search_sql`: added `.describe()` on `server_url` and `sql` (with double-quote hint)
  - `ckan_package_search`: improved `fq` description (was missing)
  - `ckan_find_relevant_datasets`: improved tool description with "when to use vs ckan_package_search", improved `query` and `weights` descriptions

## 2026-02-20 (v0.4.41)

- Fix MCP Apps implementation (was broken in v0.4.40):
  - `_meta.ui.resourceUri` moved to tool DEFINITION (not result) using `registerAppTool` from `@modelcontextprotocol/ext-apps/server`
  - URI scheme changed from `ckan-ui://` to `ui://ckan/` (required by spec)
  - Resource now uses `RESOURCE_MIME_TYPE` from ext-apps (required by clients)
  - Resource registered via `registerAppResource` instead of `server.registerResource`
  - Data passed to UI via `structuredContent` in tool result; HTML listener updated to handle `ui/toolResult` JSON-RPC format
  - Table viewer extended to `ckan_package_search`: datasets flattened to title/organization/formats/num_resources/modified/license columns
  - Added `@modelcontextprotocol/ext-apps` as runtime dependency

## 2026-02-20

- **⚠️ MCP Apps not yet supported by Claude.ai/Claude Desktop clients**: `_meta.ui.resourceUri` is silently ignored — the interactive table viewer never appears. The server-side implementation is correct and ready; waiting for client support. Feature is effectively dormant until Anthropic ships MCP Apps in public clients.
- Add DataStore Table Viewer (MCP Apps interactive UI)
  - New MCP resource `ckan-ui://datastore-table` serves self-contained HTML table viewer
  - `ckan_datastore_search` now returns `_meta.ui.resourceUri` + `_meta.ui.data` for MCP Apps clients
  - Interactive features: sortable columns (numeric/date/string type-aware), text filter, pagination (10/25/50/100 rows/page)
  - Works in Node.js and Cloudflare Workers (HTML inlined in TypeScript module, no fs dependency)
  - Non-breaking: text/markdown output unchanged; non-MCP-Apps clients ignore `_meta`
  - Files: `src/ui/datastore-table.html`, `src/resources/datastore-table-ui.ts`, updated `src/tools/datastore.ts` and `src/resources/index.ts`
  - Tests: 228 passing (7 new)
  - Ideas: `docs/future-ideas.md` updated with MCP Apps section
  - OpenSpec: `add-datastore-table-viewer` created and implemented

## 2026-02-09

### Feature Request - One-click Installation

- Created issue #11 for one-click MCP server installation support
- Proposes `claude://install-mcp-server` protocol integration
- Based on Anthropic Desktop Extensions announcement
- **Updated proposal**: Two one-click installers to serve different use cases
  - 🚀 **"Try it now"** → HTTP Worker (instant, zero install, shared quota)
  - 💪 **"Install locally"** → npx (unlimited, requires Node.js)
- User journey: try demo first, install locally when ready for production
- Files: GitHub issue #11 + comment

## 2026-02-02

### Release v0.4.39 - Local Install Promotion

**Objective**: Strongly encourage users to install locally instead of using shared Cloudflare Workers demo.

**Changes**:
- Added prominent banner in README recommending local npm installation
- Simplified Installation section - npm as primary method
- Repositioned Workers endpoint as "testing only" option
- Added visible footer to all tool responses when running on Workers
- Added HTTP headers to Workers responses (X-Service-Notice, X-Recommendation)
- Updated all MCP client configuration examples to prioritize local install
- Added note in DEPLOYMENT.md clarifying it's internal team documentation

**Footer shown to Workers users**:
```
ℹ️ Demo instance (100k requests/day shared quota). For unlimited access: https://github.com/ondata/ckan-mcp-server#installation
```

**Files modified**:
- README.md (banner, installation section, client config examples)
- src/utils/formatting.ts (isWorkers(), addDemoFooter() functions)
- src/tools/*.ts (7 tool files - applied footer to markdown responses)
- src/worker.ts (HTTP headers for debugging)
- docs/DEPLOYMENT.md (internal documentation note)

**No breaking changes** - All existing functionality preserved

---

### Website - Fix flag emoji rendering on Linux/desktop

- **Fix**: Replace emoji flags with SVG images from Twemoji CDN
- **Problem**: Country flag emojis (🇮🇹, 🇺🇸, 🇨🇦, 🇦🇺, 🇬🇧, 🇨🇭) not visible on Linux/desktop browsers lacking color emoji fonts
- **Solution**: Use `<img>` tags pointing to `https://cdn.jsdelivr.net/gh/twitter/twemoji@latest/assets/svg/`
- **Benefits**: Works on all platforms, consistent appearance, better accessibility
- **Files**: `website/src/pages/index.astro` (6 flag replacements), `website/src/styles/global.css` (removed `.emoji-flag` class)
- **Impact**: Flags now visible on all devices (Linux, Windows, macOS, mobile)

### Release v0.4.38

- Enhancement: add portal entries and API base URLs for catalog.data.gov, open.canada.ca, data.gov.au, and opendata.swiss
- Fix: align server and worker reported version with package version
- Files: `src/portals.json`, `package.json`, `package-lock.json`, `src/server.ts`, `src/worker.ts`
- No breaking changes

## 2026-02-01

### Release v0.4.37

- Feature: add support for custom API paths in portal configuration
- Feature: add data.gov.uk portal support (uses `/api/action/` instead of `/api/3/action/`)
- Enhancement: extend portal configuration with `api_path` field
- Enhancement: dynamic API path construction based on portal config
- Files: `src/utils/portal-config.ts`, `src/utils/http.ts`, `src/portals.json`
- No breaking changes

### Release v0.4.36

- Fix: align server and worker reported version with package version
- Fix: update worker health tool count
- Files: `src/server.ts`, `src/worker.ts`

### Unreleased

- Docs: clarify GitHub release notes formatting (use here-doc + --notes-file)
- Files: `AGENTS.md`, `CLAUDE.md`

### Release v0.4.35

- Tests: adjust MQA metrics details fixture to include scoring entries
- Files: `tests/integration/quality.test.ts`

### Release v0.4.34

- MQA: add detailed quality reasons tool with metrics flag parsing
- MQA: add guidance note to use metrics endpoint for score deductions
- Tests: cover detailed MQA reasons output and guidance note
- Docs: list `ckan_get_mqa_quality_details` tool
- Files: `src/tools/quality.ts`, `tests/integration/quality.test.ts`, `README.md`, `docs/architecture-flow.md`

### Unreleased

- None

### Release v0.4.33

- Docs: clarify natural language date-field mapping for package search and document `content_recent` usage with example
- Files: `src/tools/package.ts`, `src/server.ts`, `src/worker.ts`, `package.json`, `package-lock.json`

### Release v0.4.32

- Workers: align browser-like headers for fetch path to avoid 403 on dati.gov.it
- Files: `src/utils/http.ts`, `package.json`, `package-lock.json`

### Release v0.4.31

- Workers: decode compressed responses via DecompressionStream when available
- Docs: avoid demo.ckan.org in tests (use https://www.dati.gov.it/opendata)
- Files: `src/utils/http.ts`, `AGENTS.md`, `CLAUDE.md`, `package.json`, `package-lock.json`

### Release v0.4.30

- Fix Workers build by avoiding static node:zlib import while keeping decompression in Node
- Files: `src/utils/http.ts`, `package.json`, `package-lock.json`

### Release v0.4.29

- Decode compressed/binary CKAN responses (gzip/br/deflate) to fix DataStore calls on Messina portal
- Tests: cover gzip, brotli, deflate payloads for HTTP client
- Files: `src/utils/http.ts`, `tests/unit/http.test.ts`, `package.json`, `package-lock.json`

## 2026-01-31

### Release v0.4.27

- ckan_package_show: clarify dates (Issued/Modified vs harvest) and add metadata_harvested_at
- Resources: surface Access Service endpoints and effective download URL fallback
- Docs: add SPARQL examples + CKAN vs SPARQL comparison
- Tests: add package_show formatting/unit coverage
- Files: `src/tools/package.ts`, `tests/fixtures/responses/package-show-success.json`, `tests/unit/package-show-formatting.test.ts`, `docs/sparql-examples.md`, `src/server.ts`, `src/worker.ts`, `package.json`, `package-lock.json`

## 2026-01-29

### Release v0.4.26

- Resolve portal hostname to API URL in CKAN requests
- Tests: add unit coverage for URL resolution
- Files: `src/utils/http.ts`, `tests/unit/http.test.ts`, `src/server.ts`, `src/worker.ts`, `package.json`, `package-lock.json`

### Release v0.4.25

- Add ANAC open data portal entry and aliases
- Files: `src/portals.json`, `src/server.ts`, `src/worker.ts`, `package.json`, `package-lock.json`

## 2026-01-28

### Release v0.4.24

- Use browser-like headers (UA + Sec-* + Referer) to avoid WAF blocks on some portals
- Deps: npm audit fix (hono transitive)
- Files: `src/utils/http.ts`, `tests/unit/http.test.ts`, `src/server.ts`, `src/worker.ts`, `package.json`, `package-lock.json`, `README.md`

## 2026-01-27

### MCP Best Practices Evaluation

- **Source**: https://www.philschmid.de/mcp-best-practices
- **Score**: 4/6 (B+ grade)
- **Doc**: `docs/mcp-best-practices-evaluation.md`
- **Key findings**:
  - ✅ Excellent: Tool naming, flat arguments
  - ✅ Good: Instructions as context
  - ⚠️ Partial: Outcomes focus, curation, pagination metadata
- **Top recommendations**:
  1. Add structured pagination metadata to all responses
  2. Create outcome-focused tools (discover_datasets, find_organization)
  3. Improve tool categorization (beginner/advanced/expert)
- **Extracted with**: `agent-browser get text 'article'` (readability-like)

## 2026-01-26

### Release v0.4.23

- Fix MQA quality score maximum from 450 to 405 (correct max: 100+100+110+75+20)
- Files modified: `src/tools/quality.ts:442`, `tests/integration/quality.test.ts:279,302`

### Release v0.4.22

- Fix MQA identifier normalization to handle dot separators (e.g. `c_g273:D.1727` -> `c_g273-d-1727`)
- Workers deploy: https://ckan-mcp-server.andy-pr.workers.dev (2026-01-26)

### Release v0.4.21

- Fix metrics parsing in Workers by switching to fetch and mocking fetch in tests

### Release v0.4.20

- Fix Worker metrics parsing fallback to ensure dimension scores are populated

### Release v0.4.19

- Fix metrics JSON-LD parsing in Workers to restore dimension score breakdown
- Ensure ld+json responses are parsed even when returned as strings

### Release v0.4.18

- MQA quality output now includes dimension score breakdown with ✅/⚠️ indicators
- Metrics endpoint link added for direct score inspection
- Non-max dimension(s) highlighted for quick diagnosis
- Files: `src/tools/quality.ts`, `tests/integration/quality.test.ts`, `tests/fixtures/responses/mqa-metrics-success.json`

### MQA Quality Metrics - Readable dimension scores
- **Feature**: Add dimension score breakdown with ✅/⚠️ indicators and non-max dimensions
- **Source**: Fetch metrics JSON-LD from data.europa.eu for scoring details
- **Output**: Markdown and JSON include metrics endpoint link and derived scores
- **Files**: `src/tools/quality.ts`, `tests/integration/quality.test.ts`, `tests/fixtures/responses/mqa-metrics-success.json`

### Website - Fix color contrast issues
- **Fix**: Added custom color definitions to `tailwind.config.mjs`
- **Colors**: navy (#0A1628), data-blue (#0066CC), teal (#0D9488), coral (#F97316), amber (#F59E0B), cream (#FFFEF9)
- **Impact**: CTA section and all custom-colored elements now render correctly with proper contrast
- **Before**: Custom Tailwind classes (bg-navy, text-data-blue, etc.) were ignored, causing transparent backgrounds and unreadable text
- **After**: All colors apply correctly, navy CTA section has proper dark background with white/gray text

## 2026-01-25

### Website - Landing Page
- **Website**: Created production-ready landing page in `website/` directory
- **Stack**: Astro v5 + React + Tailwind CSS + TypeScript strict mode
- **Deployment**: GitHub Actions workflow for automatic GitHub Pages deployment
- **URL**: https://ondata.github.io/ckan-mcp-server/
- **Content**:
  - Hero section with value proposition for open data researchers
  - Features section (6 key capabilities)
  - Quick start with copy-paste configs (Claude Desktop, VS Code, Cloudflare Workers, global npm)
  - Use cases (researchers, data scientists, students, journalists, etc.)
  - Supported portals showcase (dati.gov.it, data.gov, data.europa.eu, etc.)
  - SEO optimized (meta tags, Open Graph, sitemap)
  - Responsive design (mobile-first, accessible WCAG AA)
- **Assets**:
  - SVG favicon with network graph icon
  - manifest.json for PWA support
  - robots.txt and sitemap
  - Script for PNG favicon generation (`generate-favicons.sh`)
- **Files**:
  - `website/src/pages/index.astro` (main landing page)
  - `website/src/layouts/Layout.astro` (SEO layout)
  - `website/src/components/Footer.astro`
  - `website/public/favicon.svg`, `manifest.json`, `robots.txt`
  - `.github/workflows/deploy-website.yml` (deployment automation)
  - `website/README.md` (documentation)
- **Build**: 396 packages, builds successfully in ~1s
- **Deployment trigger**: Push to main branch with changes in `website/` directory

### Documentation - MCP Inspector
- **README**: Added "Exploring the Server" section before "Manual Testing"
- **Tool**: MCP Inspector for interactive server exploration
- **Usage**: `npx @modelcontextprotocol/inspector node dist/index.js`
- **Features**: Browse tools/resources, test calls with auto-complete, real-time responses, debug errors
- **Impact**: Developers can quickly explore and test server without manual JSON-RPC

## 2026-01-23

### Release v0.4.17

- Published to npm: `@aborruso/ckan-mcp-server@0.4.17`
- Aligned with GitHub tag `v0.4.17`

### MQA Quality Metrics - Identifier normalization and disambiguation

- **Fix**: Normalize identifiers for data.europa.eu lookups (lowercase, collapse hyphens)
- **Fix**: Retry with disambiguation suffixes (`~~1`, `~~2`) when base identifier 404s
- **Result**: MQA quality now matches portal IDs for datasets like Beinasco (with `~~1`)
- **Improved errors**: clearer message when identifier is not aligned
- **Files modified**: `src/tools/quality.ts`, `tests/integration/quality.test.ts`
- **Deployed**: Cloudflare Workers v0.4.17

### Release v0.4.16

- Published to npm: `@aborruso/ckan-mcp-server@0.4.16`
- Aligned with GitHub tag `v0.4.16`

### MQA Quality Metrics - Fix identifier format

- **Bug fix**: Identifier transformation for data.europa.eu API compatibility
- **Issue**: CKAN identifiers with colon separator (e.g., `c_f158:224c373e...`) were not recognized by MQA API
- **Root cause**: data.europa.eu uses hyphen-separated identifiers (`c_f158-224c373e...`)
- **Solution**: Replace colons with hyphens before API call: `.replace(/:/g, '-')`
- **Impact**: MQA quality metrics now work for all dati.gov.it datasets, including municipal portals
- **Example**: Messina air quality dataset now returns score 405/560 (Eccellente)
- **File modified**: `src/tools/quality.ts` (line 41)
- **Deployed**: Cloudflare Workers v0.4.16

### MQA Quality Metrics Tool

- **Feature**: Added `ckan_get_mqa_quality` tool for retrieving quality metrics from data.europa.eu MQA API
- **Scope**: Only works with dati.gov.it datasets (server validation enforced)
- **Data source**: Queries https://data.europa.eu/api/mqa/cache/datasets/{identifier}
- **Identifier logic**: Uses `identifier` field from CKAN metadata, falls back to `name` if identifier is empty
- **Metrics returned**:
  - Overall score (max 405 points)
  - Accessibility (URL status, download availability)
  - Reusability (license, contact point, publisher)
  - Interoperability (format, media type)
  - Findability (keywords, category, spatial/temporal coverage)
- **Output formats**: Markdown (default, human-readable) or JSON (structured data)
- **Error handling**: Dataset not found, MQA API unavailable, invalid server URL
- **Tests**: +11 integration tests (212 total, all passing)
  - Server validation (www/non-www dati.gov.it URLs)
  - Quality retrieval with identifier
  - Fallback to name field
  - Error scenarios (404, network errors)
  - Markdown formatting (complete/partial data, availability indicators)
- **Documentation**: README.md (new Quality Metrics section), EXAMPLES.md (usage example with expected metrics)
- **Files**:
  - `src/tools/quality.ts` (new, 194 lines)
  - `src/server.ts` (register quality tools)
  - `tests/integration/quality.test.ts` (new, 11 tests)
  - `tests/fixtures/responses/mqa-quality-success.json` (new)
  - `tests/fixtures/responses/package-show-{with,without}-identifier.json` (new)
- **OpenSpec**: Proposal in `openspec/changes/add-mqa-quality-tool/` (4 requirements, 11 scenarios)

## 2026-01-22

### Date Query Auto-Conversion (v0.4.14)

- **Feature**: Auto-convert NOW-based date math for `modified` and `issued` fields
- **Problem**: CKAN Solr supports `NOW-XDAYS` syntax only on `metadata_modified` and `metadata_created` fields
- **Solution**: New `convertDateMathForUnsupportedFields()` automatically converts queries like `modified:[NOW-30DAYS TO NOW]` to ISO dates `modified:[2025-12-23T... TO 2026-01-22T...]`
- **Supported fields**: `modified`, `issued` (auto-converted) | `metadata_modified`, `metadata_created` (native NOW support)
- **Supported units**: DAYS, MONTHS, YEARS (singular and plural forms)
- **Tests**: +10 unit tests (201 total, all passing)
- **Documentation**: Updated tool description with NOW syntax limitations and examples
- **Files**: `src/utils/search.ts`, `src/tools/package.ts`, `tests/unit/search.test.ts`
- **No breaking changes**: Backward compatible - existing queries work unchanged

## 2026-01-19

### Search Parser Escaping
- **Fix**: Escape Solr special characters when forcing `text:(...)` queries
- **Tests**: Added unit coverage for escaping and forced parser output
- **Files**: `src/utils/search.ts`, `tests/unit/search.test.ts`, `README.md`

## 2026-01-17

### Documentation Alignment
- **Test counts updated**: README.md (184→190), PRD.md (130→190)
- **Version updated**: PRD.md version 0.4.7→0.4.12
- **Date updated**: PRD.md last updated 2026-01-10→2026-01-17
- **Verification**: All 13 tools, 7 resources, 5 prompts implemented and documented
- **Files**: `README.md`, `PRD.md`

### GitHub Templates
- **Issue templates**: Added bug report and feature request YAML forms
  - Bug report: CKAN portal URL, steps, expected/actual, error, Node version
  - Feature request: problem/use case, proposed solution, alternatives
  - Auto-labels: `bug` and `enhancement`
- **Issue chooser**: Routes questions to Discussions Q&A
- **PR template**: Description, related issue, test/docs checklist
- **Files**: `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md`

## 2026-01-16

### Demo Video Preparation
- **Documentation**: Created complete demo video documentation suite in `docs/video/`
  - `demo-script.md` - Commands and technical notes for 4 use cases
  - `demo-expected-results.md` - Actual test results with data samples
  - `demo-recording-guide.md` - Step-by-step recording guide with voiceover scripts
  - `pre-recording-checklist.md` - Practical day-of checklist
  - `demo-fallback-options.md` - Comprehensive fallback strategies for 8 scenarios
  - `demo-timing-report.md` - Performance analysis and timing verification
- **Testing**: Verified all demo commands working with dati.gov.it
  - Portal overview: 67,614 datasets, top 10 organizations (~5s)
  - Targeted search: 263 Milano transport datasets (~10s)
  - Dataset details: Complete metadata with CSV/JSON resources (~10s)
  - DuckDB analysis: DESCRIBE, SUMMARIZE, SAMPLE all working (~8s total)
- **Target**: 5-7 minute video demonstrating MCP convenience for Italian open data
- **Status**: Ready for recording with high confidence level

## 2026-01-15

### Version 0.4.12 - Dataset filter resources
- **Feature**: Added `ckan://{server}/.../datasets` resource templates for group, organization, tag, and format filters
- **Fix**: Map `ckan://` hostnames to portal API base URLs (e.g., dati.gov.it → /opendata)
- **Fix**: Format filtering now matches `res_format` and `distribution_format` (with case variants)
- **Docs**: Updated README and future ideas with new URI templates
- **Docs**: Updated `docs/proposta-spunti-datos-gob-es-mcp.md` marking resource templates as completed
- **Tests**: Added unit tests for dataset filter resource templates
- **Files**: New `src/resources/dataset-filters.ts`, updates in `src/resources/index.ts`, `src/worker.ts`

### Version 0.4.11 - Prompt argument coercion
- **Fix**: Prompt arguments now coerce numeric strings (e.g., rows) for MCP prompt requests
- **Docs**: Updated evaluation notes for 0.4.11
- **No breaking changes**: Prompt names and outputs unchanged

### Version 0.4.10 - Guided MCP prompts
- **Feature**: Added 5 guided MCP prompts (theme, organization, format, recent datasets, dataset analysis)
- **Docs**: README and new `docs/prompts.md` updated with usage examples
- **Tests**: Added prompt unit tests; total now 184 tests (all passing)
- **Files**: New `src/prompts/*`, updates in `src/server.ts`, `src/worker.ts`, README.md

## 2026-01-11

### Version 0.4.9 - Security, Testing & Documentation
- **Security**: Updated @modelcontextprotocol/sdk from 1.25.1 to 1.25.2 (fixes HIGH severity ReDoS vulnerability)
- **Testing**: Added 49 new unit tests for package.ts scoring functions
- **Coverage**: Improved from 37.33% to 38.63% (package.ts: 12.5% to 15%)
- **Total tests**: 179 tests (all passing, +49 from 130)
- **Documentation**: Corrected test coverage claims (was "113 tests, 97%+" now accurate "179 tests, ~39%")
- **Deployment**: Added npm audit check to DEPLOYMENT.md
- **Files modified**: package.json, src/server.ts, src/worker.ts, README.md, CLAUDE.md, docs/DEPLOYMENT.md
- **New file**: tests/unit/package-scoring.test.ts
- **No breaking changes**: All existing functionality preserved

### Test improvements - package scoring functions
- **Added**: 49 new unit tests for package.ts scoring functions
- **Coverage improvement**: package.ts from 12.5% to 15%
- **Overall coverage**: 37.33% to 38.63%
- **Total tests**: 130 to 179 tests (all passing)
- **New test file**: tests/unit/package-scoring.test.ts
- **Functions tested**:
  - extractQueryTerms (10 tests)
  - escapeRegExp (6 tests)
  - textMatchesTerms (10 tests)
  - scoreTextField (6 tests)
  - scoreDatasetRelevance (17 tests with edge cases)
- **Exports**: Made internal functions testable (extractQueryTerms, escapeRegExp, textMatchesTerms, scoreTextField)
- **Impact**: Better coverage of dataset relevance scoring logic

### Documentation corrections - test coverage accuracy
- **Fix**: Corrected test coverage claims in README.md and CLAUDE.md
- **Previous claim**: "113 tests, 97%+ coverage"
- **Actual values**: 130 tests passing, ~37% overall coverage
  - Utility modules: 98% coverage (excellent)
  - Tool handlers: 12-20% coverage (needs improvement)
- **Impact**: Documentation now accurately reflects project state
- **Files modified**: README.md, CLAUDE.md

### Documentation enhancement - deployment security
- **Added**: npm audit check to DEPLOYMENT.md (Step 4.5)
- **Added**: Security audit to pre-release checklist
- **Recommendation**: Always run `npm audit` before production deployment

### Security fix - MCP SDK update
- **Fix**: Update @modelcontextprotocol/sdk from 1.25.1 to 1.25.2
- **Reason**: Resolves HIGH severity ReDoS vulnerability (GHSA-8r9q-7v3j-jr4g)
- **Tests**: All 130 tests passing
- **Audit**: 0 vulnerabilities

## 2026-01-10

### Version 0.4.8 - Organization list fallback
- **Fix**: On CKAN 500, fall back to `package_search` facets for org counts
- **Output**: Facet lists show top 10; suggest `response_format: json` and `facet_limit`

## 2026-01-10

### Web GUI intelligent tool selection
- **MCP tool awareness**: Gemini now selects appropriate tool from 15 available
  - Loads tool list on startup via `tools/list`
  - Passes available tools to Gemini with descriptions
  - Gemini chooses tool and generates arguments based on query type
  - Examples: `ckan_organization_list` for "organizations with most datasets"
  - `ckan_find_relevant_datasets` for smart searches
  - `ckan_tag_list` for tag statistics
- **Multi-type results**: UI handles datasets, organizations, tags
  - Organization cards show package count
  - Dataset cards show resources and org name
  - Status shows tool being used ("Using ckan_organization_list...")
- **Fallback**: Defaults to `ckan_package_search` if Gemini fails
- **Fix**: Query "quali organizzazioni con il maggior numero di dataset" now works correctly

### Web GUI redesign + conversation context
- **UI redesign**: Dark theme with data editorial aesthetic
  - Typography: DM Serif Display + IBM Plex Sans
  - Color scheme: Deep charcoal (#0f1419) with cyan accent (#06b6d4)
  - Glass morphism effects, gradient text, subtle grid background
  - Smooth animations: slide-in, hover transitions, status pulse
  - Collapsible settings panel with icon-based controls
  - Enhanced dataset cards with hover lift and glow
  - Custom scrollbar, loading shimmer, SVG icons throughout
- **Conversation context**: Added history management
  - Gemini receives conversation history for contextual refinement
  - Users can ask follow-up queries ("only from Tuscany", "last 5 years")
  - History limited to 10 messages (5 exchanges) to avoid token overflow
  - Reset button to clear conversation and start fresh
- **UX improvements**: Better visual hierarchy, spacing, interaction patterns
- **Responsive**: Mobile-friendly layout maintained

### Web GUI chat MVP
- **Web GUI**: Replaced landing with MCP-backed chat UI (vanilla + Tailwind)
- **MCP**: Added JSON-RPC search flow with dataset cards
- **Fix**: Added `Accept` header for MCP 406 requirement
- **Fix**: Normalize natural-language queries before search
- **Gemini**: Added API key input and NL→Solr query call

## 2026-01-10

### Version 0.4.7 - Portal search parser override
- **Config**: Added per-portal search parser config
- **Tool**: Added query parser override for package search and relevance

## 2026-01-10

### Version 0.4.6 - Relevance ranking
- **Tool**: Added `ckan_find_relevant_datasets`
- **Docs**: Updated README/EXAMPLES
- **Tests**: Added relevance scoring checks

## 2026-01-10

### Version 0.4.5 - Health version
- **Workers**: /health version/tools updated

## 2026-01-10

### Version 0.4.4 - DataStore SQL
- **Tool**: Added `ckan_datastore_search_sql`
- **Docs**: Updated README/EXAMPLES/PRD for SQL support
- **Tests**: Added SQL fixture and checks

## 2026-01-10

### Version 0.4.3 - Tags and Groups
- **Tags**: Added `ckan_tag_list` with faceting and filtering
- **Groups**: Added `ckan_group_list`, `ckan_group_show`, `ckan_group_search`
- **Docs**: Updated README with examples and tool list
- **Tests**: Added tag/group fixtures and tests

### Version 0.4.2 - Packaging
- **npm package**: Added `.npmignore` to exclude dev artifacts

### Version 0.4.1 - Maintenance
- **Date formatting**: ISO `YYYY-MM-DD` output, tests aligned
- **HTTP transport**: Single shared transport per process
- **Registration**: Centralized tool/resource setup via `registerAll()`
- **Docs**: Updated CLAUDE/PRD/REFACTORING notes

## 2026-01-10

### Documentation Enhancement - Solr Field Types
- **New section in EXAMPLES.md**: "Understanding Solr Field Types: Exact vs Fuzzy Search"
  - Documents difference between `type=string` (exact match) and `type=text` (fuzzy)
  - String fields: res_format, tags, organization, license, state, name (case-sensitive)
  - Text fields: title, notes, author, maintainer (normalized, fuzzy enabled)
  - Practical example: `res_format:CSV` (43,836 results) vs `res_format:csv` (0 results)
  - Links to CKAN Solr schema on GitHub
  - Explains why some searches are exact and others are fuzzy
- **Impact**: Users understand when exact matching is required vs when fuzzy search works

### Version 0.4.0 - Cloudflare Workers Deployment ⭐

- **Production deployment**: Server now live on Cloudflare Workers
  - Public endpoint: `https://ckan-mcp-server.andy-pr.workers.dev`
  - Global edge deployment (low latency worldwide)
  - Free tier: 100,000 requests/day
  - Bundle size: 398KB (minified: 130KB gzipped)
  - Cold start time: 58ms

- **New files**:
  - `src/worker.ts` (95 lines): Workers entry point using Web Standards transport
  - `wrangler.toml` (5 lines): Cloudflare Workers configuration

- **New npm scripts**:
  - `build:worker`: Compile for Workers (browser platform, ESM format)
  - `dev:worker`: Local testing with wrangler dev
  - `deploy`: Build and deploy to Cloudflare

- **Architecture**:
  - Uses `WebStandardStreamableHTTPServerTransport` from MCP SDK
  - Compatible with Workers runtime (no Node.js APIs)
  - Stateless mode (no session management)
  - JSON responses enabled for simplicity
  - CORS enabled for browser access

- **Testing**: All 7 MCP tools verified in Workers environment
  - Health check: ✅ Working
  - tools/list: ✅ Returns all 7 tools
  - ckan_status_show: ✅ External CKAN API calls working
  - Response times: < 2s for typical queries

- **Documentation**:
  - Updated README.md with "Deployment Options" section
  - Added Option 4 to Claude Desktop config (Workers HTTP transport)
  - Created OpenSpec proposal in `openspec/changes/add-cloudflare-workers/`

- **No breaking changes**: stdio and self-hosted HTTP modes still fully supported
  - Dual build system: Node.js bundle unchanged
  - Existing tests (113) all passing
  - Version bumped to 0.4.0

## 2026-01-09

### Version 0.3.2 - npm Publication
- **npm Publication**: Published to npm registry as `@aborruso/ckan-mcp-server`
  - Package size: 68.6 KB (236 KB unpacked)
  - Public access configured
  - Installation time: 5 min → 30 sec (90% faster)
  - User actions: 6 steps → 2 steps (67% reduction)
- **Global Command Support**: Added `bin` field to package.json
  - Direct command: `ckan-mcp-server` (no node path required)
  - Works system-wide after global install
- **Documentation Enhancement**: Three installation options in README
  - Option 1: Global installation (recommended)
  - Option 2: Local project installation
  - Option 3: From source (development)
  - Platform-specific paths (macOS, Windows, Linux)
- **GitHub Release**: Tagged v0.3.2 with release notes
- **Impact**: Low barrier to entry, standard npm workflow, better discoverability

### Project Evaluation v0.3.2
- **Overall Rating**: 9.0/10 (local evidence; external distribution not verified)
- **Distribution readiness**: 9/10 (metadata and CLI entry point verified)
- **Testing**: 113 tests passing; coverage 97%+ (2026-01-09)
- **Status**: Packaging and docs production-ready; npm/GitHub release require external verification
- See `docs/evaluation-v0.3.2.md` for full assessment

### Tests & Coverage Update
- Added unit tests for HTTP error branches and URL generator org paths
  - Tests: `tests/unit/http.test.ts`, `tests/unit/url-generator.test.ts`
- `npm test`: 113 tests passing
- `npm run test:coverage`: 97.01% statements, 89.36% branches, 100% functions, 96.87% lines

### README Enhancement - Real-World Advanced Examples
- **New Section**: "Advanced Query Examples" in README.md
  - 4 real-world examples tested on dati.gov.it portal
  - English explanations with Italian query terms maintained
  - Each example includes: use case, query, techniques, results
- **Example 1**: Fuzzy search + date math + boosting (871 healthcare datasets)
- **Example 2**: Proximity search + complex boolean (306 air quality datasets)
- **Example 3**: Wildcard + range + field existence (5,318 regional datasets)
- **Example 4**: Date ranges + exclusive bounds (demonstrates precise constraints)
- **Solr Syntax Reference**: Quick reference table for all query operators
- **Impact**: Users have practical, tested examples for advanced searches

### Documentation Enhancement - Advanced Solr Queries
- **Tool Description**: Enhanced `ckan_package_search` tool description with comprehensive Solr query syntax
  - Added boolean operators (AND, OR, NOT, +, -, grouping)
  - Added wildcards, fuzzy search, proximity search
  - Added range queries (inclusive/exclusive bounds)
  - Added date math (NOW-1YEAR, NOW/DAY, etc.)
  - Added field existence checks
  - Added boosting/relevance scoring (^, ^=)
  - 15+ inline examples in tool description
- **EXAMPLES.md**: New "Advanced Solr Query Features" section (~280 lines)
  - Fuzzy search examples (edit distance matching)
  - Proximity search (words within N positions)
  - Boosting examples (relevance scoring)
  - Field existence checks
  - Date math with relative dates
  - Complex nested queries
  - Range queries with different bounds
  - Wildcard patterns
  - Practical advanced examples
- **Impact**: LLMs calling MCP server now have comprehensive query syntax reference

## 2026-01-08

### Configuration & URL Management
- **Portal-Specific URLs**: Introduced configuration system for non-standard CKAN portals
  - New `src/portals.json`: Configurable mapping for portals like `dati.gov.it`
  - New `src/utils/url-generator.ts`: Utility for generating context-aware view URLs
  - Fixed issue where `dati.gov.it` links pointed to standard CKAN paths instead of custom `/view-dataset/` paths
  - Automated replacement of `{id}`, `{name}` and `{server_url}` placeholders in URL templates
  - Updated `ckan_package_search`, `ckan_package_show`, `ckan_organization_list` and `ckan_organization_show` tools to use the new system

### Version 0.3.0
- **MCP Resource Templates**: Direct data access via `ckan://` URI scheme
  - `ckan://{server}/dataset/{id}` - Dataset metadata
  - `ckan://{server}/resource/{id}` - Resource metadata
  - `ckan://{server}/organization/{name}` - Organization metadata
  - New `src/resources/` module (5 files, ~240 lines)
- **Tests**: 101 tests total (was 79), 100% passing
- **Cleanup**: Removed `src/index-old.ts`, standardized to English

### Project Evaluation v0.3.0
- **Overall Rating**: 9/10 - Production-ready with excellent architecture
- **Improvements from v0.2.0**:
  - Removed legacy code (index-old.ts)
  - Standardized documentation to English
  - Added MCP Resource Templates
  - Expanded test suite (79 → 101 tests)
- **Remaining enhancements**: Caching layer, configurable limits, authentication
- See `docs/evaluation-v0.3.0.md` for full assessment

### Version 0.2.0
- **Test Suite**: Added comprehensive automated testing infrastructure
  - **79 tests total**: 100% passing
  - **Unit tests** (25): formatting utilities, HTTP client
  - **Integration tests** (54): all 7 CKAN API tools
  - **Coverage**: vitest with v8 coverage support
  - Test fixtures for all CKAN endpoints + error scenarios
  - Scripts: `npm test`, `npm run test:watch`, `npm run test:coverage`
- **Documentation**: Translated to English
  - README.md: comprehensive project overview
  - EXAMPLES.md: detailed usage patterns
  - CLAUDE.md: AI assistant instructions
- **OpenSpec**: Added change proposals
  - Test suite implementation proposal
  - Documentation translation spec

## 2026-01-08 (earlier)

### Code Refactoring
- **Major refactoring**: Restructured codebase from monolithic file to modular structure
  - **Before**: 1 file (`src/index.ts`) - 1021 lines
  - **After**: 11 organized modules - 1097 total lines
  - **Structure**:
    ```
    src/
    ├── index.ts (39)         # Entry point
    ├── server.ts (12)        # MCP server config
    ├── types.ts (16)         # Types & schemas
    ├── utils/                # Utilities (88 lines)
    │   ├── http.ts           # CKAN API client
    │   └── formatting.ts     # Output formatting
    ├── tools/                # Tool handlers (903 lines)
    │   ├── package.ts        # 2 tools
    │   ├── organization.ts   # 3 tools
    │   ├── datastore.ts      # 1 tool
    │   └── status.ts         # 1 tool
    └── transport/            # Transports (39 lines)
        ├── stdio.ts
        └── http.ts
    ```
  - **Benefits**:
    - Smaller files (max 350 lines vs 1021)
    - Localized and safe changes
    - Isolated testing possible
    - Simplified maintenance
    - Zero breaking changes
  - **Performance**: Build time 16ms, bundle 33KB (unchanged)
  - **Testing**: All 7 tools working

### Documentation Updates
- Created `REFACTORING.md` - Complete refactoring documentation
- Updated `CLAUDE.md` - Updated with new modular structure
- Updated `PRD.md` - Added npm publication requirement
  - Goal: Simple installation like PyPI in Python
  - `npm install -g ckan-mcp-server`
  - `npx ckan-mcp-server`

### Testing
- **Comprehensive testing** on https://www.dati.gov.it/opendata
  - Server status: CKAN 2.10.3, 66,937 datasets
  - COVID search: 90 datasets found
  - Organization search: Regione Toscana (10,988 datasets)
  - Faceting statistics: Top orgs, formats, tags
  - Dataset details: Vaccini COVID-19 2024 (Puglia)
  - Response times: 3-5 seconds (network + CKAN API)
  - All 7 tools working perfectly

### Status: Production Ready
- Code refactored and modular
- Fully tested and functional
- Documentation complete
- Ready for npm publication

## 2026-01-07

- **New tool**: `ckan_organization_search` - search organizations by name pattern
  - Simple input: only `pattern` (automatic wildcards)
  - Output: only matching organizations (zero datasets downloaded)
  - Efficient: server-side filtering, token savings
  - Example: pattern "toscana" -> 2 orgs, 11K total datasets
- Initial release
- MCP server for CKAN open data portals
- 7 tools: package_search, package_show, organization_list, organization_show, organization_search, datastore_search, status_show
- Build system: esbuild (ultra-fast, 47ms build)
- Fixed TypeScript memory issues by switching from tsc to esbuild
- Corrected dati.gov.it URL to https://www.dati.gov.it/opendata
- Created CLAUDE.md for repository guidance
- Tested successfully with dati.gov.it (4178 datasets on "popolazione" query)
