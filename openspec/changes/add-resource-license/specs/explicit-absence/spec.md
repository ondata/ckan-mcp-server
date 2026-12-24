## ADDED Requirements

### Requirement: Markdown note only when nothing is found

In Markdown, the note saying that no data was found SHALL NOT appear when the call returns no rows of a result that has data, or may have it: `rows: 0`, `limit: 0`, a page past the end, SQL with `LIMIT 0` or an `OFFSET`, a `format_filter` that excludes every resource.

#### Scenario: Column discovery

- **WHEN** `ckan_datastore_search` is called with `limit: 0` on a table with 12 rows
- **THEN** the Markdown says that 12 rows match, without the note
