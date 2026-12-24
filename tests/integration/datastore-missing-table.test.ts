import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerDatastoreTools } from "../../src/tools/datastore.js";

vi.mock("axios");

const FILE = "https://dati.comune.messina.it/download/dati.xlsx";
const failure = (status: number, body: unknown) => ({ response: { status, statusText: "", data: Buffer.from(JSON.stringify(body)), headers: {} } });
const NOT_FOUND = failure(404, { success: false, error: { __type: "Not Found Error", message: 'Non trovato: Resource "r1" was not found.' } });

/** The table is missing; `resource_show` answers with `resource`, or fails when it is null. */
function portal(resource: Record<string, unknown> | null, tableError: unknown = NOT_FOUND) {
  vi.mocked(axios.get).mockImplementation(async (url) => {
    if (!String(url).includes("resource_show")) throw tableError;
    if (!resource) throw NOT_FOUND;
    return { data: { success: true, result: { id: "r1", ...resource } } };
  });
}

const lookups = () => vi.mocked(axios.get).mock.calls.filter(([url]) => String(url).includes("resource_show")).length;

async function search(args: Record<string, unknown> = {}) {
  const mcp = new McpServer({ name: "test", version: "0.0.0" });
  registerDatastoreTools(mcp);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([mcp.connect(b), client.connect(a)]);
  const res: any = await client.callTool({
    name: "ckan_datastore_search",
    arguments: { server_url: "https://dati.comune.messina.it", resource_id: "r1", ...args }
  });
  return { isError: Boolean(res.isError), text: res.content[0].text as string };
}

// 100 of 106 such 404s in the Worker telemetry (2026-10-28 to 2026-12-24) were about a
// resource that exists, most of them marked `datastore_active: true` by the portal.
describe("ckan_datastore_search on a resource without a table", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
  });

  it("gives the file, and says that the portal's flag is wrong", async () => {
    portal({ datastore_active: true, format: "XLSX", url: FILE });
    const { isError, text } = await search();
    expect(isError).toBe(true);
    expect(text).toContain("(404)");
    expect(text).toContain("The resource exists");
    expect(text).toContain("`datastore_active: true`");
    expect(text).toContain(`File (XLSX): \`${FILE}\` (link not checked)`);
    expect(text).not.toContain("pick a resource where");
    expect(text).not.toContain("comes from");
  });

  it.each([[false], [undefined]])("gives the file without blaming the flag when it is %s", async (datastore_active) => {
    portal({ datastore_active, format: "CSV", url: FILE });
    const { text } = await search();
    expect(text).toContain("The resource exists");
    expect(text).toContain(FILE);
    expect(text).not.toContain("datastore_active");
  });

  // catalogodatos.gub.uy copies the flag from datos.ose.com.uy, which has the table.
  it("names the source portal when the file comes from one", async () => {
    const id = "681ed767-d442-4200-899a-67881941f06b";
    portal({ datastore_active: true, format: "CSV", url: `https://datos.ose.com.uy/dataset/d/resource/${id}/download/x.csv` });
    const { text } = await search();
    expect(text).toContain(`\`ckan_datastore_search\` with server_url \`https://datos.ose.com.uy\` and resource_id \`${id}\``);
    expect(vi.mocked(axios.get).mock.calls.every(([url]) => String(url).startsWith("https://dati.comune.messina.it"))).toBe(true);
  });

  it.each([["javascript:alert(1)"], [""], [undefined]])("offers no link when the URL is %s", async (url) => {
    portal({ datastore_active: true, format: "CSV", url });
    const { text } = await search();
    expect(text).toContain("The resource exists");
    expect(text).toContain("no usable file link");
    expect(text).not.toContain("javascript");
  });

  it("keeps a portal's strings on their line", async () => {
    portal({ datastore_active: true, format: "CSV\n# FORGED", url: FILE });
    expect((await search()).text).not.toMatch(/^# FORGED/m);
  });

  it("stays JSON for a JSON caller", async () => {
    portal({ datastore_active: true, format: "XLSX", url: FILE });
    const parsed = JSON.parse((await search({ response_format: "json" })).text);
    expect(parsed._error).toBe(true);
    expect(parsed.error).toContain(FILE);
  });

  it("keeps the usual hint when the resource does not exist either", async () => {
    portal(null);
    const { text } = await search();
    expect(text).toContain("Get a valid resource_id first");
    expect(lookups()).toBe(1);
  });

  it.each([
    ["another error", failure(409, { success: false, error: { message: "bad filter" } })],
    ["a 404 that is not from CKAN", failure(404, "not here")]
  ])("does not look the resource up after %s", async (_label, error) => {
    portal({ url: FILE }, error);
    expect((await search()).isError).toBe(true);
    expect(lookups()).toBe(0);
  });

  it("does not look the resource up when the search works", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result: { fields: [], records: [], total: 0 } } });
    expect((await search()).isError).toBe(false);
    expect(lookups()).toBe(0);
  });
});
