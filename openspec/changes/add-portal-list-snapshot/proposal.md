# Read the portal list from a small daily copy

## Why

`ckan_find_portals` downloads the whole datashades.info registry, 22 MB served without compression, and uses about 1% of it. In the Worker telemetry from 2026-12-10 to 2026-12-24, 41 of 63 calls took over 1 second, about 5 at the median. The 6-hour cache rarely helps: when the previous call was 1 to 6 hours earlier, 14 of 15 calls were slow. A local server pays the download at every start.

## What Changes

- A daily GitHub Action builds `data/ckan_portals.json` from the registry: active portals only, only the fields the tool reads (about 240 KB, 30 KB compressed). A failed, empty or halved registry leaves the previous file in place.
- `ckan_find_portals` reads that file from `raw.githubusercontent.com`. If it cannot be read, or is more than 7 days old, the tool downloads the registry as today. If that fails too, it uses the last good list in its cache, then the old file.
- The answer always gives the date of the list: in the source line in Markdown, `list_date` in JSON. It no longer says "live registry".

## Impact

- Affected specs: `portal-discovery`
- Affected code: `src/tools/portal-discovery.ts`, new `scripts/portal_list_snapshot.mjs`, new `.github/workflows/update-portal-list.yml`, `README.md`, `data/README.md`
- The list can be a day old. A new portal shows up the day after datashades.info lists it
- New dependency on GitHub for this tool, with today's behaviour as fallback
- The parameters do not change; `note` in JSON stays for the fallback case
