import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";

vi.mock("axios");

const OK = { success: true, result: { records: [{ n: 1 }], fields: [{ id: "n", type: "int8" }], total: 1 } };

async function sentParams(q: unknown): Promise<Record<string, unknown>> {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  registerDatastoreTools(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res = await client.callTool({
    name: "ckan_datastore_search",
    arguments: { server_url: "https://www.dati.gov.it/opendata", resource_id: "r-1", q }
  });
  expect(res.isError).toBeFalsy();
  return (vi.mocked(axios.get).mock.calls[0][1] as { params: Record<string, unknown> }).params;
}

// CKAN reads `q` as plain text, where OR is one more word: on openga.giustizia-amministrativa.it
// (2027-01-02) `appalto` 54 rows, `concorso` 1460, `appalto OR concorso` 0.
describe("ckan_datastore_search q with OR", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    __resetCacheForTests();
    vi.mocked(axios.get).mockResolvedValue({ data: OK });
  });

  it.each([
    ["appalto OR concorso", "'appalto' | 'concorso'"],
    ["gara appalto OR concorso", "('gara' & 'appalto') | 'concorso'"],
    ["gara AND appalto OR concorso", "('gara' & 'appalto') | 'concorso'"],
    ['Hartford OR "Twin City Fire"', "'Hartford' | 'Twin City Fire'"],
    // Words joined by punctuation are all required, not adjacent, as in plain text.
    ["alpha,beta OR gamma", "('alpha' & 'beta') | 'gamma'"],
    ["dell'aria OR a:b&c|!d", "('dell' & 'aria') | ('a' & 'b' & 'c' & 'd')"],
    ["a\\b OR c", "('a' & 'b') | 'c'"],
    // One token for PostgreSQL too.
    ["3.14 OR 2024-01-05 OR info@example.org", "'3.14' | '2024-01-05' | 'info@example.org'"],
    // In a phrase, characters with a meaning in a tsquery stay inside the quotes.
    ['"l\'aria | a\\b" OR c', "'l''aria | a\\\\b' | 'c'"]
  ])("sends %s as a tsquery", async (q, expected) => {
    expect(await sentParams(q)).toMatchObject({ q: expected, plain: false });
  });

  it("converts every column of a column-scoped q", async () => {
    const params = await sentParams({ programme: "wildfire OR forest", region: "west coast" });
    expect(params.plain).toBe(false);
    expect(JSON.parse(String(params.q))).toEqual({ programme: "'wildfire' | 'forest'", region: "'west' & 'coast'" });
  });

  it.each([
    ["appalto concorso"],
    ["appalto or concorso"],
    ["ORO"],
    ["appalto OR"],
    ["appalto OR ***"],
    ["(appalto OR concorso) roma"],
    ["appalto OR NOT concorso"],
    ['appalto OR "non chiusa']
  ])("leaves %s as written", async (q) => {
    const params = await sentParams(q);
    expect(params.q).toBe(q);
    expect(params).not.toHaveProperty("plain");
  });
});
