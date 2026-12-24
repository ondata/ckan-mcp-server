## ADDED Requirements

### Requirement: Full-table download link on partial DataStore results

When a successful `ckan_datastore_search` result reports a `total` greater than `offset` plus the rows returned by the portal, the tool SHALL include the URL of the portal's DataStore dump for that resource, in Markdown as a line of text and in JSON as `full_table_csv_url`. The tool SHALL NOT include it when the result is complete. The URL SHALL be built without contacting the portal.

#### Scenario: More rows than returned

- **WHEN** `ckan_datastore_search` on `https://donnees.montreal.ca` returns 100 rows of a table with more than 100
- **THEN** the output contains `https://donnees.montreal.ca/datastore/dump/{resource_id}`

#### Scenario: Column discovery

- **WHEN** the call has `limit: 0` and the table has rows
- **THEN** the output contains the link

#### Scenario: Portal under a sub-path

- **WHEN** the server is `https://www.donneesquebec.ca/recherche`
- **THEN** the link starts with `https://www.donneesquebec.ca/recherche/datastore/dump/`

#### Scenario: Complete result

- **WHEN** all matching rows are returned
- **THEN** the output contains no download link

### Requirement: The link is the whole table

The URL SHALL NOT carry the call's `filters`, `q`, `fields` or `sort`, because some portals ignore them on this endpoint without an error. The Markdown text SHALL state that the file is the whole table without filters, and that paging with `offset` remains available if the link does not return CSV.

#### Scenario: Filtered call

- **WHEN** the call has `filters` and more matching rows than returned
- **THEN** the URL has no query string and the text says the file is not filtered
