## 1. Daily list

- [x] 1.1 `scripts/portal_list_snapshot.mjs`: filter, reduce, sort; refuse an empty or halved list → verify: unit tests
- [x] 1.2 `update-portal-list.yml`, daily and by hand; first `data/ckan_portals.json` in the PR
- [ ] 1.3 After the merge: run the workflow once by hand → verify: green, commit on `main`

## 2. Tool

- [x] 2.1 Order: recent file, registry, last good list, old file → verify: one test each, red before
- [x] 2.2 List date in both formats → verify: tests
- [x] 2.3 Same results as the registry for the same filters → verify: live comparison

## 3. Validation and docs

- [x] 3.1 `npm run build`, `npm test`, `npm run smoke`; Node HTTP and `wrangler dev`, with timings
- [x] 3.2 `README.md`, `data/README.md`, tool description, `LOG.md`
