#!/usr/bin/env node
/**
 * Builds data/ckan_portals.json, the small copy of the datashades.info registry that
 * `ckan_find_portals` reads: 22 MB reduced to the fields the tool uses.
 *
 *   node scripts/portal_list_snapshot.mjs
 *
 * On any doubt it exits non-zero and leaves the file as it is: yesterday's list is
 * better than a broken one.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTRY_URL = "https://datashades.info/api/portal/list";
const OUTPUT = fileURLToPath(new URL("../data/ckan_portals.json", import.meta.url));

/** The registry's active portals, only the fields the tool reads (`slimPortal` in src/tools/portal-discovery.ts). */
export function buildSnapshot(registry, fetchedAt, previousCount = 0) {
  if (!Array.isArray(registry?.portals)) throw new Error("no portal list in the answer");
  const portals = registry.portals
    .filter((p) => p && p.status === "active" && p.Href)
    .map((p) => ({
      Href: p.Href,
      SiteInfo: { site_title: p.SiteInfo?.site_title, locale_default: p.SiteInfo?.locale_default },
      Coordinates: { country_name: p.Coordinates?.country_name },
      Version: p.Version,
      Plugins: (p.Plugins || []).includes("datastore") ? ["datastore"] : [],
      DatasetsNumber: p.DatasetsNumber,
      OrgNumber: p.OrgNumber,
      status: p.status
    }))
    .sort((a, b) => (a.Href < b.Href ? -1 : a.Href > b.Href ? 1 : 0));
  if (portals.length === 0) throw new Error("no active portals in the answer");
  if (portals.length < previousCount / 2) {
    throw new Error(`only ${portals.length} active portals, ${previousCount} in the current list`);
  }
  return { source: "https://datashades.info/portals", fetched_at: fetchedAt, portals };
}

/** One portal per line, so a daily commit shows only what changed. */
export function serializeSnapshot({ source, fetched_at, portals }) {
  const rows = portals.map((p) => JSON.stringify(p)).join(",\n");
  return `{"source":${JSON.stringify(source)},"fetched_at":${JSON.stringify(fetched_at)},"portals":[\n${rows}\n]}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let previousCount = 0;
  try {
    previousCount = JSON.parse(readFileSync(OUTPUT, "utf8")).portals.length;
  } catch { /* first run */ }
  const response = await fetch(REGISTRY_URL, {
    headers: { "User-Agent": "CKAN-MCP-Server/1.0" },
    signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) throw new Error(`datashades.info answered ${response.status}`);
  const snapshot = buildSnapshot(await response.json(), new Date().toISOString().slice(0, 10), previousCount);
  writeFileSync(OUTPUT, serializeSnapshot(snapshot));
  console.log(`${snapshot.portals.length} portals, ${snapshot.fetched_at}`);
}
