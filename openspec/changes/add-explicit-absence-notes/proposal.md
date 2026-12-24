# Say in the output what is missing or unchecked

## Why

The server controls the payload, the client controls the system prompt, so an instruction about missing data has to travel with the data (#604, idea from `sejas/datosabiertos`). In Markdown an empty result already says that no data was found and that other sources must not fill the gap; in JSON the same call returns only `{"count": 0, "results": []}`. Resource URLs are listed with no hint that they were not checked, while some portals refuse programmatic downloads.

## What Changes

- JSON output gets a `_note` string when nothing is found, in the seven tools whose Markdown already has the note, with the same text.
- No JSON note on an empty page of a result that has data (`rows: 0`, `limit: 0`, an offset past the end, a `format_filter` that excludes every resource).
- `ckan_package_show` (both formats) and `ckan_list_resources` (JSON: its Markdown shows no URL) say that resource URLs were not checked.

## Impact

- Affected specs: new capability `explicit-absence`
- Affected code: `src/utils/formatting.ts`, `src/tools/{package,datastore,organization,group}.ts`, `docs/JSON-OUTPUT.md`
- Additive, no extra upstream request
- Not here: the undeclared license, which needs the resource-level license first (separate change, see #604)
