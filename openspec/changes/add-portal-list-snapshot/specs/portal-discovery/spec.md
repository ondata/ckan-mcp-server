## MODIFIED Requirements

### Requirement: Portal Discovery Tool
The system SHALL provide a `ckan_find_portals` tool that returns a filtered, ranked list of the active CKAN portals in the datashades.info registry.

The list SHALL be read from the first source that answers with a usable list: the project's daily copy (`data/ckan_portals.json`), if at most 7 days old; the datashades.info registry; the last good list in the server cache; the daily copy, whatever its age. The output SHALL state the date of the list, in Markdown in the source line and in JSON as `list_date`.

Parameters (all optional):
- `country` (string): country name **in English**; LLM MUST translate from any language before passing
- `query` (string): case-insensitive keyword matched against portal title
- `min_datasets` (number): minimum dataset count
- `language` (string): IETF locale code of portal default language (e.g. "it", "en", "pt_BR")
- `has_datastore` (boolean): if true, return only portals with the `datastore` plugin active
- `limit` (number): max results (default 10, max 50)

Only portals with `status: "active"` are returned.
Results are sorted by `DatasetsNumber` descending.

#### Scenario: Host listed more than once
- **WHEN** the list has several entries for the same host
- **THEN** one is returned, whatever their order: an entry with datasets over one without, then https over http, then the one with more datasets

#### Scenario: Search by country
- **WHEN** user calls `ckan_find_portals` with `country: "Italy"`
- **THEN** returns active portals whose `country_name` contains "Italy" (case-insensitive), sorted by dataset count desc

#### Scenario: Search by keyword
- **WHEN** user calls `ckan_find_portals` with `query: "transport"`
- **THEN** returns portals whose title contains "transport" (case-insensitive)

#### Scenario: Filter by min_datasets
- **WHEN** user calls `ckan_find_portals` with `min_datasets: 200`
- **THEN** returns only portals with at least 200 datasets

#### Scenario: Filter by language
- **WHEN** user calls `ckan_find_portals` with `language: "it"`
- **THEN** returns only portals with locale_default matching "it"

#### Scenario: Filter has_datastore
- **WHEN** user calls `ckan_find_portals` with `has_datastore: true`
- **THEN** returns only portals that have "datastore" in their Plugins list

#### Scenario: No filters
- **WHEN** user calls `ckan_find_portals` with no params
- **THEN** returns top 10 active portals by dataset count

#### Scenario: Daily copy available
- **WHEN** the daily copy is at most 7 days old
- **THEN** the tool answers from it without contacting datashades.info, and the output gives its date

#### Scenario: Daily copy missing or old
- **WHEN** the daily copy cannot be read, or is more than 7 days old
- **THEN** the tool reads the datashades.info registry

#### Scenario: datashades.info unreachable too
- **WHEN** neither a recent copy nor the registry is available, but an older list is
- **THEN** the tool answers from the older list and says that datashades.info did not answer

#### Scenario: No list at all
- **WHEN** no source gives a usable list
- **THEN** tool returns a clear error message instead of crashing

#### Scenario: LLM country translation
- **WHEN** a user asks in Italian "portali italiani"
- **THEN** the LLM translates to `country: "Italy"` before calling the tool

