import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";

vi.mock("axios");

const ALL = { success: true, result: { resource_id: "r1", fields: [{ id: "type", type: "text" }], records: [{ type: "Restaurant" }, { type: "Bar" }], total: 2 } };
const FILTERED = { success: true, result: { ...ALL.result, records: [{ type: "Bar" }], total: 1, filters: { type: "Bar" } } };

async function search(args: Record<string, unknown> = {}) {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  registerDatastoreTools(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({
    name: "ckan_datastore_search",
    arguments: { server_url: "https://donnees.montreal.ca", resource_id: "r1", response_format: "json", ...args }
  });
  return { isError: Boolean(res.isError), json: JSON.parse(res.content[0].text) };
}

// donnees.montreal.ca drops `filters` on GET and answers with the whole table (2026-12-24).
// CKAN repeats in its answer the filters it applied: that is how the loss shows.
describe("ckan_datastore_search when the portal loses the filters", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CKAN_CACHE_ENABLED", "true"); // off by default under Vitest
    __resetCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    __resetCacheForTests();
  });

  it("sends the same query by POST, and does it again from the cache", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: ALL });
    vi.mocked(axios.post).mockResolvedValue({ data: FILTERED });

    for (let i = 0; i < 2; i++) {
      const { json } = await search({ filters: { type: "Bar" } });
      expect(json.total).toBe(1);
      expect(json.records).toEqual([{ type: "Bar" }]);
    }

    expect(vi.mocked(axios.post)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(axios.post).mock.calls[0][1]).toMatchObject({ resource_id: "r1", filters: '{"type":"Bar"}' });
  });

  it("fails instead of returning unfiltered rows when POST loses them too", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: ALL });
    vi.mocked(axios.post).mockResolvedValue({ data: ALL });

    const { isError, json } = await search({ filters: { type: "Bar" } });

    expect(isError).toBe(true);
    expect(json.error).toContain("ignored `filters`");
    expect(json).not.toHaveProperty("records");
  });

  it("does not send a second request when the filters were applied", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: FILTERED });
    expect((await search({ filters: { type: "Bar" } })).json.total).toBe(1);
    expect(vi.mocked(axios.post)).not.toHaveBeenCalled();
  });

  it.each([["no filters", {}], ["empty filters", { filters: {} }]])("does not send a second request with %s", async (_label, args) => {
    vi.mocked(axios.get).mockResolvedValue({ data: ALL });
    expect((await search(args)).json.total).toBe(2);
    expect(vi.mocked(axios.post)).not.toHaveBeenCalled();
  });
});
