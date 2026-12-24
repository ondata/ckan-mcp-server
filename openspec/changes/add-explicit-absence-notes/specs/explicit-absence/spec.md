## ADDED Requirements

### Requirement: Empty results carry a note in JSON

When nothing is found, `ckan_package_search`, `ckan_find_relevant_datasets`, `ckan_list_resources`, `ckan_datastore_search`, `ckan_datastore_search_sql`, `ckan_organization_search` and `ckan_group_search` SHALL include in JSON a `_note` string with the same text as the Markdown note. The note SHALL NOT appear when the portal reports data that the call did not return.

#### Scenario: No match

- **WHEN** `ckan_package_search` with `response_format: "json"` matches no dataset
- **THEN** the payload has `count: 0` and a `_note` saying that no data was found and that other sources must not supplement the result

#### Scenario: Column discovery

- **WHEN** `ckan_datastore_search` is called with `limit: 0` on a table that has rows
- **THEN** the JSON payload has no `_note`

#### Scenario: SQL that can hide rows

- **WHEN** `ckan_datastore_search_sql` returns no rows for a query with `LIMIT 0` or an `OFFSET`
- **THEN** the JSON payload has no `_note`, because the result has no total to tell an empty table from an empty page

### Requirement: Resource URLs are declared unchecked

When they list at least one resource URL, `ckan_package_show` in both formats and `ckan_list_resources` in JSON SHALL state that the URLs were not checked by the call and that a 403 or 404 may come from the portal's download policy. In Markdown the note SHALL come before the resource list.

#### Scenario: Dataset with resources

- **WHEN** `ckan_package_show` returns a dataset whose resources have a URL
- **THEN** the output contains the note once

#### Scenario: Resources without URL

- **WHEN** no resource has a URL
- **THEN** the output has no URL note
