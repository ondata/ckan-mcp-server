import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";
import { registerOrganizationTools } from "../../src/tools/organization.js";
import { registerGroupTools } from "../../src/tools/group.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import { EMPTY_RESULT_NOTE, UNCHECKED_URLS_NOTE } from "../../src/utils/formatting.js";

vi.mock("axios");

const SERVER = "https://www.dati.gov.it/opendata";
const DATASET = { id: "d1", name: "d1", title: "D1", state: "active", license_id: "cc-by", resources: [] as unknown[] };
const RESOURCE = { id: "r1", name: "R1", format: "CSV", url: "https://example.org/r1.csv" };

const portalAnswers = (result: unknown) => vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result } });

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  for (const register of [registerPackageTools, registerDatastoreTools, registerOrganizationTools, registerGroupTools]) register(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({ name, arguments: { server_url: SERVER, ...args } });
  expect(res.isError).toBeFalsy();
  return res.content[0].text;
}

const callJson = async (name: string, args: Record<string, unknown>) => JSON.parse(await call(name, { ...args, response_format: "json" }));

describe("explicit absence (#604)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    __resetCacheForTests();
  });

  it.each([
    ["ckan_package_search", { q: "zzqxwv" }, { count: 0, results: [] }],
    ["ckan_find_relevant_datasets", { query: "zzqxwv" }, { count: 0, results: [] }],
    ["ckan_list_resources", { id: "d1" }, DATASET],
    ["ckan_datastore_search", { resource_id: "r1" }, { fields: [], records: [], total: 0 }],
    ["ckan_datastore_search_sql", { sql: 'SELECT * FROM "r1"' }, { fields: [], records: [] }],
    ["ckan_organization_search", { pattern: "zzqxwv" }, { count: 0, search_facets: { organization: { items: [] } } }],
    ["ckan_group_search", { pattern: "zzqxwv" }, { count: 0, search_facets: { groups: { items: [] } } }]
  ])("%s says so in both formats when nothing is found", async (name, args, result) => {
    portalAnswers(result);
    expect((await callJson(name, args))._note).toBe(EMPTY_RESULT_NOTE);
    expect(await call(name, args)).toContain(`> **Note**: ${EMPTY_RESULT_NOTE}`);
  });

  // An empty page is not an absence: the total says the data is there.
  it.each([
    ["ckan_package_search", { rows: 0 }, { count: 12, results: [] }],
    ["ckan_datastore_search", { resource_id: "r1", limit: 0 }, { fields: [], records: [], total: 12 }],
    // SQL reports no total: these queries can return no rows of a table that has some.
    ["ckan_datastore_search_sql", { sql: 'SELECT * FROM "r1" LIMIT 0' }, { fields: [{ id: "n", type: "text" }], records: [] }],
    ["ckan_datastore_search_sql", { sql: 'select * from "r1" limit 10 offset 500;' }, { fields: [{ id: "n", type: "text" }], records: [] }],
    ["ckan_package_search", {}, { count: 1, results: [DATASET] }],
    ["ckan_datastore_search", { resource_id: "r1" }, { fields: [{ id: "n", type: "text" }], records: [{ n: 1 }], total: 1 }]
  ])("%s %j has no JSON note when the portal has data", async (name, args, result) => {
    portalAnswers(result);
    expect(await callJson(name, args)).not.toHaveProperty("_note");
  });

  it("ckan_list_resources does not call a dataset empty when only the format filter excludes everything", async () => {
    portalAnswers({ ...DATASET, resources: [RESOURCE] });
    const out = await callJson("ckan_list_resources", { id: "d1", format_filter: "XLSX" });
    expect(out).toMatchObject({ total_resources: 1, filtered_resources: 0 });
    expect(out).not.toHaveProperty("_note");
  });

  it("resource URLs are declared unchecked wherever they are shown", async () => {
    portalAnswers({ ...DATASET, resources: [RESOURCE] });
    expect((await callJson("ckan_package_show", { id: "d1" }))._note).toBe(UNCHECKED_URLS_NOTE);
    expect((await callJson("ckan_list_resources", { id: "d1" }))._note).toBe(UNCHECKED_URLS_NOTE);
    const markdown = await call("ckan_package_show", { id: "d1" });
    expect(markdown.split(UNCHECKED_URLS_NOTE)).toHaveLength(2);
    // Before the list: the character limit cuts the end of the text.
    expect(markdown.indexOf(UNCHECKED_URLS_NOTE)).toBeLessThan(markdown.indexOf(RESOURCE.url));
  });

  it("no URL note without URLs", async () => {
    portalAnswers({ ...DATASET, resources: [{ ...RESOURCE, url: "" }] });
    expect(await callJson("ckan_package_show", { id: "d1" })).not.toHaveProperty("_note");
    expect(await call("ckan_package_show", { id: "d1" })).not.toContain(UNCHECKED_URLS_NOTE);
  });

  it("the URL note survives the character limit, and the JSON stays valid", async () => {
    portalAnswers({ ...DATASET, resources: Array.from({ length: 400 }, (_, i) => ({ ...RESOURCE, id: `r${i}`, name: "n".repeat(300) })) });
    const out = await callJson("ckan_package_show", { id: "d1" });
    expect(out._truncated).toBe(true);
    expect(out._note).toBe(UNCHECKED_URLS_NOTE);
  });
});
