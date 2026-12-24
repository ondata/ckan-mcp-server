## 1. Tests first

- [x] 1.1 URL builder: plain host, sub-path (`/recherche`, `/data`), trailing slash, API path in `server_url`, configured portal reached through an alias, data.gov.uk custom `api_path`; `resource_id` is encoded → verify: red before
- [x] 1.2 Markdown and JSON: link present when `total` > `offset` + returned rows, also with `limit: 0`; absent when the result is complete or empty → verify: red before
- [x] 1.3 With `filters` or `q`, the URL has no query string and the text says the file is the whole table → verify: red before
- [x] 1.4 JSON over the character limit: records are cut, `full_table_csv_url` stays, `total` stays → verify: test

## 2. Implementation

- [x] 2.1 `getDatastoreDumpUrl(serverUrl, resourceId)` in `src/utils/portal-config.ts`, on the same base `getPortalActionBase` uses
- [x] 2.2 `formatDatastoreSearchMarkdown` and the JSON branch of `ckan_datastore_search`
- [x] 2.3 One sentence in the tool description; Flow D of `skills/ckan-mcp/SKILL.md`

## 3. Validation

- [x] 3.1 `npm run build`, `npm test`, `npm run smoke`
- [x] 3.2 Node HTTP and `wrangler dev`: Montréal, Québec, open.canada.ca, Milano: the URL in the output returns CSV
- [x] 3.3 A complete small result shows no link

## 4. Documentation

- [x] 4.1 `docs/JSON-OUTPUT.md`, `LOG.md`, item 3 of 2026-12-24 in `docs/future-ideas.md` (local file, at merge)
- [ ] 4.2 In the next telemetry analysis, compare the share of calls with `offset` > 0 (584 of 1,309, 45%)
