# Show the license of each resource, warn when none is declared

## Why

W3C DCAT 3 says that license information SHOULD be on the Distribution and MAY be on the Dataset "in addition to but not instead of" that; DCAT-AP_IT and DCAT-AP.de make it mandatory on the Distribution. The server shows only `license_title`/`license_id` of the dataset, a CKAN field. In samples of 200 datasets (2026-12-24) govdata.de and opendata.swiss never fill it and always declare the license on the resources; data.gov.ie does the opposite. On dati.gov.it 895 of the 948 datasets without `license_id` have a license on a resource. So the output hides licenses that exist, and nothing tells the model not to assume one when it is really missing (#604).

The Markdown "no data was found" note also appears on an empty page of a result that has data, which is the wrong message.

## What Changes

- `ckan_package_show` and `ckan_list_resources` show the license of each resource, from `license_id`, `license` or `license_type`.
- When `license` differs from the name shown, it is given too (`license_url`): on dati.gov.it the two can contradict each other.
- `license_declared` in JSON, and a warning in both formats when some resource has no known license at either level. Values that mean "unknown" count as not declared.
- The Markdown note appears only when nothing is found, like the JSON one.

## Impact

- Affected specs: new capability `resource-license`; `explicit-absence`
- Affected code: `src/utils/license.ts` (new), `src/tools/package.ts`, `src/tools/datastore.ts`, `docs/JSON-OUTPUT.md`
- `ckan_list_resources` Markdown table has one more column, License
- No extra upstream request
