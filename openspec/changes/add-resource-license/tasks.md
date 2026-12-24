## 1. Tests first

- [x] 1.1 Resource license with the field combinations of real portals, contradictory fields, dataset fallback, undeclared values, partial coverage → verify: red before
- [x] 1.2 Markdown note absent on empty pages in the four tools → verify: red before

## 2. Implementation

- [x] 2.1 `src/utils/license.ts`
- [x] 2.2 `ckan_package_show`, `ckan_list_resources`; Markdown of search, DataStore and SQL

## 3. Validation

- [x] 3.1 `npm run typecheck`, `npm test`, `npm run build`, `npm run build:worker`, `npm run smoke`
- [x] 3.2 Live: dati.gov.it, govdata.de, opendata.swiss, data.overheid.nl, data.gov.ie, datosabiertos.cordoba.es

## 4. Documentation

- [x] 4.1 `docs/JSON-OUTPUT.md`, `LOG.md`
