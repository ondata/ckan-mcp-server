# JSON Output Schema

All CKAN MCP tools support `response_format: "json"` as an alternative to the default markdown output.

JSON responses are **compact**: they include only essential fields, dropping extras, relationships, tracking data, and other CKAN internal metadata. This reduces token usage by ~70% compared to raw CKAN API responses.

## Truncation

JSON output uses safe truncation (`truncateJson`): when a response exceeds the 50K character limit, it shrinks known arrays (`results`, `records`, `rows`, `datasets`, `resources`, `packages`, `organizations`, `groups`, `portals`, `tags`, `facets`, `fields`, in that sacrifice order) instead of cutting mid-string, flagging the result with `_truncated: true` and `_original_count`. If shrinking is not enough — a single oversized element, or no shrinkable key at all — the payload is replaced by a small `{_truncated: true, _error: "..."}` object. The output always parses as JSON.

Error paths respect the requested format too: with `response_format: "json"` a failure returns `{"error": "...", "_error": true}` and `isError: true`, never bare prose. Note that Zod input-validation failures are emitted by the MCP SDK before the tool handler runs, so those remain plain text.

`structuredContent`, where present, carries the **same capped payload** as the text: it is the parsed form of the truncated JSON, so the two channels cannot disagree and `_truncated`/`_original_count` reach structured readers too. Tools whose text channel is Markdown — `ckan_status_show`, and `ckan_find_portals` in its default `markdown` format — have no truncated JSON to derive the structured payload from, so they cap it on its own via `cappedStructured()`. The only responses outside the cap are the `all_fields=false` branches of `ckan_organization_list`/`ckan_group_list`, which return a single integer count and have nothing to shrink.

## One text per language

Some portals (opendata.swiss) store one text per language where CKAN has a string. Titles, names and descriptions of datasets, resources, organizations and groups are reduced to one string in every format: English, else the first language with a value. When other texts are left out, `_note` lists the languages. To get them, read `api_json_url`, or `fields` in `ckan_package_show`.

## Notes from the server (`_note`)

`_note` (string) is written by this server, never by the portal, and is present only in the cases below (joined by a space when more than one applies):

- **Nothing found**: `ckan_package_search`, `ckan_find_relevant_datasets`, `ckan_list_resources`, `ckan_datastore_search`, `ckan_datastore_search_sql`, `ckan_organization_search` and `ckan_group_search` say that no data was found and that other sources must not fill the gap. An empty page of a result that has data (`rows: 0`, `limit: 0`, SQL with `LIMIT 0` or an `OFFSET`, an offset past the end, a `format_filter` that excludes every resource) has no note: read `count`, `total` or `total_resources`.
- **Resource URLs**: `ckan_package_show` and `ckan_list_resources` say that the URLs they list were not checked, and that a 403 or 404 may come from the portal's download policy.
- **License**: `ckan_package_show` and `ckan_list_resources` say that no license is assumed when `license_declared` is `false`, with the number of resources left without one if some declare it.
- **Languages**: every tool that shows titles says which languages were left out, see "One text per language".

---

## ckan_package_search

```json
{
  "count": 11855,
  "results": [
    {
      "id": "uuid",
      "name": "dataset-slug",
      "title": "Human-readable title",
      "notes": "Description truncated to 200 chars...",
      "organization": "Organization title or name",
      "tags": ["tag1", "tag2"],
      "num_resources": 6,
      "metadata_modified": "2026-02-28T10:00:40.659790"
    }
  ],
  "facets": { },
  "search_facets": { }
}
```

| Field | Type | Notes |
|-------|------|-------|
| `count` | number | Total matching datasets |
| `effective_query` | string | Present **only when the server rewrote the query** — the caller sent `aria OR acqua` and Solr received `text:(aria OR acqua)`. Absent when the query ran unchanged, which is the common case. The Markdown format has always shown this as **Effective Query**. |
| `results[].id` | string | Dataset UUID |
| `results[].name` | string | Machine-readable slug |
| `results[].title` | string | Human-readable title (falls back to name) |
| `results[].notes` | string\|null | Description, max 200 chars |
| `results[].organization` | string\|null | Organization title or name |
| `results[].tags` | string[] | Tag names only (no IDs) |
| `results[].num_resources` | number | Resource count |
| `results[].metadata_modified` | string | ISO timestamp |
| `facets` | object | Only present when facet_field was requested |
| `search_facets` | object | Only present when facet_field was requested |

**Dropped**: `extras`, `relationships`, `resources` (full objects), `tracking_summary`, all other CKAN fields.

---

## ckan_package_show

```json
{
  "id": "uuid",
  "name": "dataset-slug",
  "title": "Human-readable title",
  "notes": "Full description",
  "organization": {
    "name": "org-slug",
    "title": "Organization Name"
  },
  "tags": ["tag1", "tag2"],
  "state": "active",
  "license_title": "Creative Commons Attribution",
  "metadata_created": "2024-01-15T10:00:00.000000",
  "metadata_modified": "2026-02-28T10:00:40.659790",
  "issued": "2024-01-15",
  "modified": "2026-02-28",
  "author": "Author Name",
  "maintainer": "Maintainer Name",
  "temporal_coverage": [{ "start": "2024-01-01", "end": "2024-12-31", "start_equals_issued": false }],
  "resources": [
    {
      "id": "uuid",
      "name": "Resource name",
      "format": "CSV",
      "url": "https://...",
      "size": 12345,
      "datastore_active": true,
      "created": "2024-01-15T10:00:00.000000",
      "last_modified": "2026-02-28T10:00:00.000000"
    }
  ]
}
```

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | Dataset UUID |
| `name` | string | Machine-readable slug |
| `title` | string | Human-readable title |
| `notes` | string\|null | Full description (not truncated) |
| `organization` | object\|null | `{ name, title }` |
| `tags` | string[] | Tag names only |
| `state` | string | e.g. "active", "draft" |
| `license_title` | string\|null | License of the dataset (a CKAN field). Many portals leave it empty and declare the license on the resources, as DCAT asks |
| `license_declared` | boolean | `true` when the dataset or every resource declares a known license. Values such as `notspecified` or "Licenza Sconosciuta" count as not declared |
| `resources[].license` | string\|null | License declared on the resource (`license_id`, `license` or `license_type`, the first usable) |
| `resources[].license_url` | string | Only when the portal's `license` field differs from `license`. The two can contradict each other |
| `metadata_created` | string\|null | ISO timestamp |
| `metadata_modified` | string\|null | ISO timestamp |
| `issued` | string\|null | Content publish date (may be absent) |
| `modified` | string\|null | Content update date (may be absent) |
| `author` | string\|null | |
| `maintainer` | string\|null | |
| `temporal_coverage` | array | Every `dct:temporal` period as `{ start, end, start_equals_issued }` (root `temporal_coverage` or extras `temporal_start`/`temporal_end`); empty when absent. `start_equals_issued` is true when start = `issued` and there is no end. On dcatapit portals (most Italian ones) that shape is an export default emitted when the publisher left coverage empty, so it is a publish date rather than a data period; other portals may mean it |
| `fields` | array | Only on portals that use ckanext-scheming: the schema's other root fields that have a value, as `{ field, label, value, truncated? }`. `label` is the schema's label (English if it gives one per language), `value` is as stored: translations stay `{ "en": ... , "fr": ... }` and codes stay codes. A string longer than 2000 characters is cut and nesting deeper than 4 levels is replaced by `"[nested data omitted]"`; either sets `truncated: true` (the full value is behind `api_json_url`). Fields this JSON output already carries and hidden ones (`display_snippet: null`) are left out; fields only the Markdown output shows (`author_email`, `maintainer_email`, `groups`, `access_rights`, names kept in `extras`) are included. When the output is too long `fields` is shortened last, after `resources` and `tags`, like the other arrays |
| `resources[].id` | string | Resource UUID |
| `resources[].name` | string\|null | |
| `resources[].format` | string\|null | e.g. "CSV", "JSON" |
| `resources[].url` | string\|null | Download URL |
| `resources[].size` | number\|null | Bytes |
| `resources[].datastore_active` | boolean\|null | Whether DataStore is enabled |
| `resources[].created` | string\|null | ISO timestamp |
| `resources[].last_modified` | string\|null | ISO timestamp |

**Dropped**: `extras`, `relationships`, `tracking_summary`, resource `mimetype`/`description`/`access_services`, all other CKAN fields.

---

## ckan_organization_list

```json
{
  "count": 150,
  "organizations": [
    {
      "id": "uuid",
      "name": "org-slug",
      "title": "Organization Name",
      "package_count": 42
    }
  ]
}
```

When `all_fields: false`, the array contains plain name strings instead of objects.

| Field | Type | Notes |
|-------|------|-------|
| `count` | number | Total organizations |
| `organizations[].id` | string | Organization UUID |
| `organizations[].name` | string | Machine-readable slug |
| `organizations[].title` | string | Human-readable name |
| `organizations[].package_count` | number | Dataset count |

**Dropped**: `description`, `image_url`, `created`, `users`, `extras`, all other CKAN fields.

---

## ckan_organization_show

```json
{
  "id": "uuid",
  "name": "org-slug",
  "title": "Organization Name",
  "description": "Full description",
  "image_url": "https://...",
  "package_count": 42,
  "created": "2020-01-01T00:00:00.000000",
  "packages": [
    {
      "id": "uuid",
      "name": "dataset-slug",
      "title": "Dataset Title",
      "metadata_modified": "2026-02-28T10:00:40.659790"
    }
  ]
}
```

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | Organization UUID |
| `name` | string | Machine-readable slug |
| `title` | string | Human-readable name |
| `description` | string\|null | |
| `image_url` | string\|null | Logo URL |
| `package_count` | number | Dataset count |
| `created` | string\|null | ISO timestamp |
| `packages[].id` | string | Dataset UUID |
| `packages[].name` | string | Dataset slug |
| `packages[].title` | string | Dataset title |
| `packages[].metadata_modified` | string\|null | ISO timestamp |

**Dropped**: `users`, `extras`, `groups`, full package objects.

---

## ckan_group_list

Same structure as `ckan_organization_list`, with `groups` instead of `organizations`:

```json
{
  "count": 20,
  "groups": [
    {
      "id": "uuid",
      "name": "group-slug",
      "title": "Group Name",
      "package_count": 15
    }
  ]
}
```

---

## ckan_group_show

Same structure as `ckan_organization_show`, without `image_url`:

```json
{
  "id": "uuid",
  "name": "group-slug",
  "title": "Group Name",
  "description": "Full description",
  "package_count": 15,
  "created": "2020-01-01T00:00:00.000000",
  "packages": [
    {
      "id": "uuid",
      "name": "dataset-slug",
      "title": "Dataset Title",
      "metadata_modified": "2026-02-28T10:00:40.659790"
    }
  ]
}
```

---

## ckan_datastore_search

```json
{
  "resource_id": "uuid",
  "fields": [
    { "id": "column_name", "type": "text" },
    { "id": "anno", "type": "int4" }
  ],
  "records": [
    { "column_name": "value", "anno": 2024 }
  ],
  "total": 1500,
  "full_table_csv_url": "https://portal/datastore/dump/uuid"
}
```

| Field | Type | Notes |
|-------|------|-------|
| `resource_id` | string\|null | Resource UUID |
| `fields` | array | Column definitions (`id` + `type`) |
| `records` | array | Row objects keyed by field name |
| `total` | number | Total record count (for pagination) |
| `full_table_csv_url` | string | Only when more rows exist than returned: CSV of the whole table, without the call's filters. Built, not checked |

**Dropped**: `_id` field (CKAN internal row ID) from both `fields` and `records`.

---

## ckan_datastore_search_sql

Same structure as `ckan_datastore_search`, without `full_table_csv_url`. The `_id` field is filtered out.

---

## Tools with already-compact JSON

These tools already return minimal JSON and were not changed:

- `ckan_find_relevant_datasets` — custom scored payload
- `ckan_list_resources` — slim resource summary, with `license_title`, `license_declared` and the same `license` fields per resource as `ckan_package_show`
- `ckan_organization_search` — facet-based results
- `ckan_group_search` — facet-based results
- `ckan_tag_list` — plain tag list
- `ckan_analyze_datasets` — statistical summary
- `ckan_catalog_stats` — aggregate counts
- `ckan_status_show` — portal status
- `ckan_find_portals` — `{portals: [{url, title, country, version, datasets, locale, has_datastore}], list_date}`, plus `note` when only an older list was available, the same object as its `structuredContent` (`response_format` accepted since 2026-11-17)

## ckan_find_relevant_datasets

Only the fields added on 2026-09-06 are listed here; the rest of the payload mirrors the Markdown view.

| Field | Type | Description |
|---|---|---|
| `all_terms_results` | number \| null | How many datasets the portal returned with **every** query term required (Solr `mm=100%`). Those candidates are fetched first and carry the `coverage` bonus. `null` when the strict pass was skipped — fielded, wrapped or boolean queries are sent as written — or when the portal rejected `mm`. |
| `total_results` | number | Unchanged: how many datasets match the query on the portal's default search. |
| `results[].breakdown.coverage` | number | The `coverage` weight (default 4) for a dataset from the strict pass, 0 otherwise. |
| `weights.coverage` | number | Settable like the other weights. |

