## ADDED Requirements

### Requirement: Resource license in the output

`ckan_package_show` and `ckan_list_resources` SHALL show, for each resource, the first known license among `license_id`, `license` and `license_type`. When the `license` field differs from the value shown, the output SHALL give both.

#### Scenario: License only on the resource

- **WHEN** a dataset has no license and its resource has `license: "http://dcat-ap.de/def/licenses/dl-by-de/2.0"`
- **THEN** the output shows that license on the resource, and `license_declared` is `true`

#### Scenario: Contradictory fields

- **WHEN** a resource has `license_id` CC BY 4.0 and a `license` URL of CC BY-SA 2.0
- **THEN** the output shows both values

### Requirement: Warning when no license is declared

When the dataset declares no known license and at least one resource has none, the tools SHALL set `license_declared: false` in JSON and SHALL state in both formats that no license is assumed. Values that mean that the license is unknown or not specified SHALL count as not declared.

#### Scenario: Not specified

- **WHEN** the dataset has `license_id: "notspecified"` and no resource declares a license
- **THEN** `license_declared` is `false` and the warning is present

#### Scenario: Only some resources

- **WHEN** the dataset has no license and 2 of its 3 resources have none
- **THEN** the warning says "2 of 3 resources"

#### Scenario: License only on the dataset

- **WHEN** the dataset declares a known license and its resources none
- **THEN** `license_declared` is `true` and there is no warning
