# Offer the full-table download in DataStore results

## Why

CKAN serves a whole DataStore table as CSV at `/datastore/dump/{resource_id}`, but neither the server nor the skill mentions it, so clients page through the API. Worker telemetry shows it in three analyses in a row: from 2026-12-10 to 2026-12-24, 584 of 1,309 `ckan_datastore_search` calls had `offset` > 0, 380 of them in one day on one Montréal table, up to offset 54,954. That is slow for the user and heavy for the portal.

Checked on 2026-12-24 on 15 portals taken from the telemetry, with the server's own User-Agent: 12 return CSV. The other three: catalogue.data.gov.bc.ca answers 200 with an HTML page, opendata.transport.vic.gov.au answers 403, dados.recife.pe.gov.br did not answer.

## What Changes

- When a `ckan_datastore_search` result has more rows than it returned, the output gives the download URL of the whole table: a line at the top in Markdown (the character limit cuts the end), a `full_table_csv_url` field in JSON.
- The text says that the file is the whole table, without the filters of the call, and that paging still works if the link does not return CSV.
- The URL never carries `filters`, `q` or `fields`: donnees.montreal.ca ignores `filters` on this endpoint without an error and returns every row, while Toronto and open.canada.ca apply them. A filtered link would give wrong data on some portals.
- The tool description and the `ckan-mcp` skill say to use the link instead of paging when all rows are needed.

## Impact

- Affected specs: new capability `datastore-bulk-download`
- Affected code: `src/tools/datastore.ts`, `src/utils/portal-config.ts` (site base for the URL), `skills/ckan-mcp/SKILL.md`, `docs/JSON-OUTPUT.md`
- No extra upstream request: the URL is built locally and not checked, and the text says so
- Additive: no change for results that are complete
- Independent of `add-datastore-source-citation`, still open: that one cites where the rows come from, this one tells how to get all of them. Whichever ships second keeps both lines
