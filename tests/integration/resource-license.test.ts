import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import { EMPTY_RESULT_NOTE, UNCHECKED_URLS_NOTE } from "../../src/utils/formatting.js";

vi.mock("axios");

const SERVER = "https://www.dati.gov.it/opendata";
const CC_BY = "Creative Commons Attribuzione 4.0 Internazionale (CC BY 4.0)";
const WARNING = "No license is assumed";

const portalAnswers = (result: unknown) => vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result } });
const dataset = (license: object, ...resources: object[]) => ({
  id: "d1", name: "d1", title: "D1", state: "active", ...license,
  resources: resources.map((r, i) => ({ id: `r${i}`, name: `R${i}`, format: "CSV", url: `https://example.org/${i}.csv`, ...r }))
});

async function call(name: string, args: Record<string, unknown> = { id: "d1" }): Promise<string> {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  registerPackageTools(mcp);
  registerDatastoreTools(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({ name, arguments: { server_url: SERVER, ...args } });
  expect(res.isError).toBeFalsy();
  return res.content[0].text;
}
const callJson = async (name: string, args: Record<string, unknown> = { id: "d1" }) =>
  JSON.parse(await call(name, { ...args, response_format: "json" }));

const TOOLS = ["ckan_package_show", "ckan_list_resources"];

beforeEach(() => {
  vi.resetAllMocks();
  __resetCacheForTests();
});

describe.each(TOOLS)("license in %s (#604)", (tool) => {
  // Real field combinations, 2026-12-24.
  it.each([
    ["dati.gov.it", { license_id: CC_BY, license: "https://creativecommons.org/licenses/by/4.0/", license_type: "https://w3id.org/italia/controlled-vocabulary/licences/A21_CCBY40" }, CC_BY, "https://creativecommons.org/licenses/by/4.0/"],
    ["dati.gov.it, type only", { license_type: "https://w3id.org/italia/controlled-vocabulary/licences/A21_CCBY40" }, "https://w3id.org/italia/controlled-vocabulary/licences/A21_CCBY40", undefined],
    ["govdata.de", { license: "http://dcat-ap.de/def/licenses/dl-by-de/2.0" }, "http://dcat-ap.de/def/licenses/dl-by-de/2.0", undefined],
    ["data.overheid.nl", { license_id: "http://creativecommons.org/publicdomain/zero/1.0/deed.nl" }, "http://creativecommons.org/publicdomain/zero/1.0/deed.nl", undefined]
  ])("reads the resource license: %s", async (_portal, fields, license, url) => {
    portalAnswers(dataset({ license_id: null, license_title: null }, fields));
    const out = await callJson(tool);
    expect(out.license_declared).toBe(true);
    expect(out.resources[0].license).toBe(license);
    expect(out.resources[0].license_url).toBe(url);
    expect(out._note).toBe(UNCHECKED_URLS_NOTE);
    const markdown = await call(tool);
    expect(markdown).toContain(license);
    expect(markdown).not.toContain(WARNING);
  });

  // 20 resources in a sample of 200 datasets on dati.gov.it: the fields disagree, so show both.
  it("shows both values when the license fields contradict each other", async () => {
    const url = "https://creativecommons.org/licenses/by-sa/2.0/it/legalcode";
    portalAnswers(dataset({}, { license_id: CC_BY, license: url }));
    expect((await callJson(tool)).resources[0]).toMatchObject({ license: CC_BY, license_url: url });
    const markdown = await call(tool);
    expect(markdown).toContain(CC_BY);
    expect(markdown).toContain(url);
  });

  it("falls back to the dataset license (data.gov.ie)", async () => {
    portalAnswers(dataset({ license_id: "CC-BY-4.0", license_title: "Creative Commons Attribution 4.0" }, {}));
    const out = await callJson(tool);
    expect(out).toMatchObject({ license_declared: true, license_title: "Creative Commons Attribution 4.0" });
    expect(out.resources[0].license).toBeNull();
    const markdown = await call(tool);
    expect(markdown).toContain("Creative Commons Attribution 4.0");
    expect(markdown).not.toContain(WARNING);
  });

  it.each([
    ["nothing", {}, {}],
    ["empty strings", { license_id: "", license_title: "" }, { license: "" }],
    ["notspecified (Córdoba)", { license_id: "notspecified", license_title: "No se especificó la licencia" }, {}],
    ["Licenza Sconosciuta (dati.gov.it)", { license_id: "Licenza Sconosciuta", license_title: "Licenza Sconosciuta" }, { license_type: "https://w3id.org/italia/controlled-vocabulary/licences/C1_Unknown" }],
    ["Onbekende licentie (data.overheid.nl)", { license_id: "http://standaarden.overheid.nl/owms/terms/licentieonbekend", license_title: "Onbekende licentie" }, { license_id: "http://standaarden.overheid.nl/owms/terms/licentieonbekend" }]
  ])("warns when neither level declares one: %s", async (_label, license, resource) => {
    portalAnswers(dataset(license, resource));
    const out = await callJson(tool);
    expect(out.license_declared).toBe(false);
    expect(out.resources[0].license).toBeNull();
    expect(out._note).toContain(WARNING);
    expect(out._note).toContain(UNCHECKED_URLS_NOTE);
    expect((await call(tool)).split(WARNING)).toHaveLength(2);
  });

  it("counts the uncovered resources when only some declare a license", async () => {
    portalAnswers(dataset({}, { license_id: CC_BY }, {}, {}));
    const out = await callJson(tool);
    expect(out.license_declared).toBe(false);
    expect(out._note).toContain("2 of 3 resources");
    expect(await call(tool)).toContain("2 of 3 resources");
  });

  it("keeps a portal-controlled license on one line", async () => {
    portalAnswers(dataset({}, { license_id: "CC BY\n\n## Injected | x" }));
    expect(await call(tool)).not.toMatch(/^## Injected/m);
  });
});

describe("Markdown note only when nothing is found (#604)", () => {
  it.each([
    ["ckan_package_search", { rows: 0 }, { count: 12, results: [] }, "12"],
    ["ckan_package_search", { q: "acqua", start: 500 }, { count: 12, results: [] }, "12"],
    ["ckan_datastore_search", { resource_id: "r1", limit: 0 }, { fields: [{ id: "n", type: "text" }], records: [], total: 12 }, "12"],
    ["ckan_datastore_search_sql", { sql: 'SELECT * FROM "r1" LIMIT 0' }, { fields: [{ id: "n", type: "text" }], records: [] }, "does not mean"],
    ["ckan_list_resources", { id: "d1", format_filter: "XLSX" }, dataset({}, {}), "XLSX"]
  ])("%s %j", async (name, args, result, expected) => {
    portalAnswers(result);
    const markdown = await call(name, args);
    expect(markdown).not.toContain(EMPTY_RESULT_NOTE);
    expect(markdown).toContain(expected);
  });
});
