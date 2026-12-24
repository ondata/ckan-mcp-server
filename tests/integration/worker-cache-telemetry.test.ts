import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios from "axios";
import worker from "../../src/worker.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import { __resetSchemaCacheForTests } from "../../src/utils/scheming.js";
import packageShowFixture from "../fixtures/responses/package-show-success.json";
import mqaFixture from "../fixtures/responses/mqa-v2-quality-success.json";
import packageWithIdentifier from "../fixtures/responses/package-show-with-identifier.json";
import packageSearchFixture from "../fixtures/responses/package-search-success.json";

vi.mock("axios");

const SERVER = "https://ckan.example.org";
const SCHEMA = { success: true, result: { dataset_fields: [{ field_name: "title", label: "Title" }], resource_fields: [] } };
const PORTALS = {
  portals: [{ Href: "https://a.example.org", SiteInfo: { site_title: "A", locale_default: "it" }, Coordinates: { country_name: "Italy" }, Version: "2.10", Plugins: [], DatasetsNumber: 1, OrgNumber: 1, status: "active" }]
};

let lines: string[];

async function callTool(name: string, args: Record<string, unknown>): Promise<void> {
  const request = new Request("https://worker.example.org/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
  });
  await (await worker.fetch(request, {} as never)).text();
}

/** The Worker's log lines, one per tool call, in the order they were written. */
const logged = () => lines.map((l) => JSON.parse(l) as { tool: string; id?: string; cache_hit?: boolean; status: string });
const show = (id: string) => callTool("ckan_package_show", { server_url: SERVER, id });

describe("Worker telemetry: cache_hit", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CKAN_CACHE_ENABLED", "true"); // off by default under Vitest
    __resetCacheForTests();
    __resetSchemaCacheForTests();
    lines = [];
    vi.spyOn(console, "log").mockImplementation((line) => { lines.push(String(line)); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(axios.get).mockImplementation(async (url) => {
      if (String(url).includes("scheming_dataset_schema_show")) return { data: SCHEMA };
      if (String(url).includes("package_search")) return { data: packageSearchFixture };
      return { data: packageShowFixture };
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(PORTALS))));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("package_show: a cached schema does not make an uncached dataset a hit", async () => {
    await show("one");
    await show("two"); // schema from the cache, dataset from the portal
    await show("two"); // both from the cache
    expect(logged().map((l) => [l.status, l.cache_hit])).toEqual([["ok", false], ["ok", false], ["ok", true]]);
  });

  it("find_portals reports its own cache, not the previous call's", async () => {
    await show("one");
    await show("one");
    await callTool("ckan_find_portals", { country: "Italy" });
    await callTool("ckan_find_portals", { country: "Italy" });
    expect(logged().map((l) => l.cache_hit)).toEqual([false, true, false, true]);
  });

  // The metadata comes from the cache, the quality data from data.europa.eu every time.
  it.each(["ckan_get_mqa_quality", "ckan_get_mqa_quality_details"])("%s is not a hit when only the metadata is cached", async (tool) => {
    vi.mocked(axios.get).mockResolvedValue({ data: packageWithIdentifier });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(mqaFixture))));
    const args = { server_url: "https://www.dati.gov.it/opendata", dataset_id: "example-dataset-italia" };
    await callTool(tool, args);
    await callTool(tool, args);
    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(1);
    expect(logged().map((l) => [l.status, l.cache_hit])).toEqual([["ok", false], ["ok", false]]);
  });

  it("is absent for a call that never looks anything up", async () => {
    await show("one");
    await callTool("ckan_package_show", {});
    expect(logged()[1].status).toBe("error");
    expect(logged()[1]).not.toHaveProperty("cache_hit");
  });

  it("keeps concurrent requests apart", async () => {
    await show("cached");
    lines = [];
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(axios.get).mockImplementation(async () => { await gate; return { data: packageShowFixture }; });
    const slow = show("slow");
    await show("cached"); // starts and ends while the slow one waits for the portal
    release();
    await slow;
    expect(logged().map((l) => [l.id, l.cache_hit])).toEqual([["cached", true], ["slow", false]]);
  });
});
