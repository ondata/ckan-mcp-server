import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { registerOrganizationTools } from "../../src/tools/organization.js";
import { registerGroupTools } from "../../src/tools/group.js";
import { registerAnalyzeTools } from "../../src/tools/analyze.js";
import { localize, noteLanguages } from "../../src/utils/multilingual.js";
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
  for (const register of [registerPackageTools, registerOrganizationTools, registerGroupTools, registerAnalyzeTools]) register(mcp);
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
    ["ckan_analyze_datasets", { q: "trains" }, { ...SEARCH, fields: [], total: 1 }, ["Trains", "Office"]],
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
    expect(json).not.toContain(`"title":{`);
    expect(JSON.parse(json)._note).toContain("(de, en, fr, it)");
    expect(markdown.split("(de, en, fr, it)")).toHaveLength(2);
    expect(markdown.indexOf("(de, en, fr, it)")).toBeLessThan(250);
  });

  it("scores a title in a language that is not the one shown", async () => {
    const result = { count: 1, results: [{ ...DATASET, title: { de: "Zugverkehr", en: "Rail traffic" } }] };
    vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result } });
    const out = JSON.parse(await call("ckan_find_relevant_datasets", { query: "Zugverkehr", response_format: "json" }));
    expect(out.results[0].title).toBe("Rail traffic");
    expect(out.results[0].breakdown.title).toBe(out.weights.title);
  });

  it("the facet fallback of ckan_organization_list has the note too", async () => {
    vi.mocked(axios.get).mockImplementation(async (url) => {
      if (String(url).includes("organization_list")) throw Object.assign(new Error("500"), { isAxiosError: true, response: { status: 500, data: {} } });
      return { data: { success: true, result: SEARCH } };
    });
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    const out = JSON.parse(await call("ckan_organization_list", { all_fields: true, response_format: "json" }));
    expect(out.organizations[0].title).toBe("Office");
    expect(out._note).toContain("(de, en, fr, it)");
  });
});

describe("localize", () => {
  it("has nothing to say when no other text is left out", () => {
    for (const input of [{ title: "Plain" }, { title: { de: "a.csv", en: "a.csv" } }, { title: { de: "", en: "Train" } }]) {
      expect(noteLanguages({ a: 1 }, localize(input))).toEqual({ a: 1 });
      expect(noteLanguages("# T\n\nbody", localize(input))).toBe("# T\n\nbody");
    }
    expect(noteLanguages({ _note: "First." }, localize({ title: { de: "Zug", en: "Train" } }))._note).toMatch(/^First\. Texts exist/);
  });

  it("takes English, else the first language with a value", () => {
    expect(localize({ title: { de: "Zug", en: "Train" } })).toMatchObject({ title: "Train" });
    expect(localize({ title: { de: "", en: "", fr: "Train" } })).toMatchObject({ title: "Train" });
    expect(localize({ title: { de: null, "en-GB": "Lorry" } })).toMatchObject({ title: "Lorry" });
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
