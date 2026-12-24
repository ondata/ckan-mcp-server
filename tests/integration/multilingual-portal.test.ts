import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { registerOrganizationTools } from "../../src/tools/organization.js";
import { registerGroupTools } from "../../src/tools/group.js";
import { localize } from "../../src/utils/multilingual.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";

vi.mock("axios");

const SERVER = "https://www.dati.gov.it/opendata";
// Shapes of ckan.opendata.swiss, 2026-12-24.
const text = (en: string) => ({ de: `${en} (de)`, en, fr: `${en} (fr)`, it: `${en} (it)` });
const ORG = { id: "o1", name: "oevch", title: text("Office"), display_name: text("Office"), description: text("About the office"), package_count: 1 };
const GROUP = { id: "g1", name: "tran", title: text("Transport"), display_name: text("Transport"), description: text("About transport"), package_count: 1 };
const DATASET = {
  id: "d1", name: "trains", title: text("Trains"), notes: text("Train list"), description: text("Schema description"), state: "active",
  num_resources: 1, organization: ORG, groups: [GROUP], tags: [{ name: "train" }],
  resources: [{ id: "r1", format: "CSV", url: "https://example.org/t.csv", datastore_active: true, name: { de: "", en: "", fr: "SHP", it: "" }, description: text("One row per train") }]
};
const SEARCH = { count: 1, results: [DATASET], search_facets: { organization: { items: [{ name: "oevch", display_name: text("Office"), count: 1 }] }, groups: { items: [{ name: "tran", display_name: text("Transport"), count: 1 }] } } };

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  for (const register of [registerPackageTools, registerOrganizationTools, registerGroupTools]) register(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({ name, arguments: { server_url: SERVER, ...args } });
  expect(res.isError, res.content[0].text).toBeFalsy();
  return res.content[0].text;
}

describe("portals with one text per language", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    __resetCacheForTests();
  });

  it.each([
    ["ckan_package_search", {}, SEARCH, ["Trains", "Office"]],
    ["ckan_find_relevant_datasets", { query: "trains" }, SEARCH, ["Trains", "Office"]],
    ["ckan_package_show", { id: "d1" }, DATASET, ["Trains", "Train list", "Office", "SHP"]],
    ["ckan_list_resources", { id: "d1" }, DATASET, ["Trains", "SHP"]],
    ["ckan_organization_list", { all_fields: true }, [ORG], ["Office"]],
    ["ckan_organization_show", { id: "oevch" }, { ...ORG, packages: [DATASET] }, ["Office", "About the office", "Trains"]],
    ["ckan_organization_search", { pattern: "oev" }, SEARCH, ["Office"]],
    ["ckan_group_list", { all_fields: true }, [GROUP], ["Transport"]],
    ["ckan_group_show", { id: "tran" }, { ...GROUP, packages: [DATASET] }, ["Transport", "About transport", "Trains"]],
    ["ckan_group_search", { pattern: "tra" }, SEARCH, ["Transport"]]
  ])("%s shows text in both formats", async (name, args, result, expected) => {
    vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result } });
    const markdown = await call(name, args);
    const json = await call(name, { ...args, response_format: "json" });
    expect(markdown).not.toContain("[object Object]");
    for (const value of expected) expect(markdown).toContain(value);
    expect(json).toContain(expected[0]);
    expect(json).not.toContain(`${expected[0]} (de)`);
  });
});

describe("localize", () => {
  it("takes English, else the first language with a value", () => {
    expect(localize({ title: { de: "Zug", en: "Train" } })).toEqual({ title: "Train" });
    expect(localize({ title: { de: "", en: "", fr: "Train" } })).toEqual({ title: "Train" });
    expect(localize({ title: { de: null, "en-GB": "Lorry" } })).toEqual({ title: "Lorry" });
    expect(localize({ title: { de: "", en: "" } })).toEqual({ title: "" });
  });

  it("leaves everything else as it is, without changing the input", () => {
    const input = { title: "Plain", title_translated: text("T"), keywords: { en: ["a"] }, extras: [{ key: "title", value: text("T") }] };
    expect(localize(input)).toEqual(input);
    const cached = { title: text("T"), resources: [{ name: text("R") }] };
    localize(cached);
    expect(cached.title).toEqual(text("T"));
    expect(cached.resources[0].name).toEqual(text("R"));
  });

  // The dataset `description` is a schema field there: ckan_package_show gives it in every language.
  it("keeps the description of a dataset, not of a resource", () => {
    const out = localize(DATASET) as typeof DATASET;
    expect(out.description).toEqual(text("Schema description"));
    expect(out.resources[0].description).toBe("One row per train");
  });
});
