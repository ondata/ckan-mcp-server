## 1. Tests first

- [x] 1.1 Nothing found: note in JSON and Markdown for the seven tools → verify: red before
- [x] 1.2 Empty page of a non-empty result, or format filter: no JSON note
- [x] 1.3 URL note in both formats, before the list; absent without URLs → verify: red before
- [x] 1.4 JSON over the character limit stays valid and keeps the note → verify: red before

## 2. Implementation

- [x] 2.1 Shared texts in `src/utils/formatting.ts`
- [x] 2.2 JSON branches of the seven tools, `formatPackageShowMarkdown`, `compactPackageShow`

## 3. Validation

- [x] 3.1 `npm run typecheck`, `npm test`, `npm run build`, `npm run build:worker`
- [x] 3.2 `npm run smoke` and live calls on dati.gov.it

## 4. Documentation

- [x] 4.1 `docs/JSON-OUTPUT.md`, `LOG.md`
