import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import { CHARACTER_LIMIT } from "../../src/types.js";

vi.mock("axios");

const SERVER = "https://www.donneesquebec.ca/recherche";
const DUMP = `${SERVER}/datastore/dump/r1`;

function portalAnswers(rows: number, total: number, text = "x", filters?: Record<string, string>) {
  vi.mocked(axios.get).mockResolvedValue({
    data: {
      success: true,
      result: { resource_id: "r1", fields: [{ id: "n", type: "text" }], records: Array.from({ length: rows }, () => ({ n: text })), total, filters }
    }
  });
}

async function search(args: Record<string, unknown> = {}): Promise<string> {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  registerDatastoreTools(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({ name: "ckan_datastore_search", arguments: { server_url: SERVER, resource_id: "r1", ...args } });
  return res.content[0].text;
}

const searchJson = async (args: Record<string, unknown> = {}) => JSON.parse(await search({ ...args, response_format: "json" }));

describe("ckan_datastore_search full-table download link", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    __resetCacheForTests();
  });

  it("is given when more rows exist than returned", async () => {
    portalAnswers(2, 500);
    expect(await search({ limit: 2 })).toContain(`\`${DUMP}\``);
    expect((await searchJson({ limit: 2 })).full_table_csv_url).toBe(DUMP);
  });

  it("is given on column discovery (limit 0)", async () => {
    portalAnswers(0, 500);
    expect(await search({ limit: 0 })).toContain(DUMP);
    expect((await searchJson({ limit: 0 })).full_table_csv_url).toBe(DUMP);
  });

  it.each([
    ["complete result", 2, 2, 0],
    ["last page", 2, 12, 10],
    ["no rows", 0, 0, 0]
  ])("is absent: %s", async (_label, rows, total, offset) => {
    portalAnswers(rows, total);
    expect(await search({ offset })).not.toContain("datastore/dump");
    expect(await searchJson({ offset })).not.toHaveProperty("full_table_csv_url");
  });

  // donnees.montreal.ca ignores `filters` on the dump without an error and returns every row.
  it("never carries the call's filters, and says so", async () => {
    portalAnswers(2, 500, "x", { type: "Restaurant" });
    const args = { limit: 2, filters: { type: "Restaurant" }, q: "pizza", fields: ["n"], sort: "n desc" };
    const text = await search(args);
    expect(text).toContain(`\`${DUMP}\``);
    expect(text).toContain("without the filters of this call");
    expect((await searchJson(args)).full_table_csv_url).toBe(DUMP);
  });

  it("survives the character limit in both formats", async () => {
    portalAnswers(200, 5000, "y".repeat(1000));
    const json = await searchJson({ limit: 200 });
    expect(json._truncated).toBe(true);
    expect(json.total).toBe(5000);
    expect(json.full_table_csv_url).toBe(DUMP);

    vi.mocked(axios.get).mockResolvedValue({
      data: { success: true, result: { fields: Array.from({ length: 5000 }, (_, i) => ({ id: `column_${i}`, type: "text" })), records: [], total: 9 } }
    });
    __resetCacheForTests();
    const text = await search({ limit: 0 });
    expect(text.length).toBeGreaterThan(CHARACTER_LIMIT);
    expect(text).toContain("Response truncated");
    expect(text).toContain(DUMP);
  });
});
