import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerStatusTools } from "../../src/tools/status.js";

vi.mock("axios");

async function callStatus(serverUrl: string) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerStatusTools(server);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client.callTool({ name: "ckan_status_show", arguments: { server_url: serverUrl } }) as Promise<{
    isError?: boolean;
    content: { type: string; text: string }[];
  }>;
}

describe("ckan_status_show on a site that is not the CKAN API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
  });

  it.each([
    ["timeout", { code: "ECONNABORTED" }, "Request timeout"],
    ["404", { response: { status: 404, data: {} } }, "CKAN API error (404)"]
  ])("on %s points at discovery, not at itself", async (_label, axiosError, message) => {
    vi.mocked(axios.get).mockRejectedValue(axiosError);

    const result = await callStatus("https://open.ottawa.ca");
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(text).toContain(message);
    expect(text).toContain("ckan_find_portals");
    expect(text).not.toContain("call `ckan_status_show`");
  });

  it("keeps the migration notice when a migrated portal times out", async () => {
    vi.mocked(axios.get).mockRejectedValue({ code: "ECONNABORTED" });

    const result = await callStatus("https://catalog.data.gov");
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(text).toContain("stopped being a CKAN portal");
    expect(text).not.toContain("ckan_find_portals");
  });

  it("on data.europa.eu says it is not CKAN, not that it is offline", async () => {
    vi.mocked(axios.get).mockRejectedValue({ response: { status: 404, data: {} } });

    const result = await callStatus("https://data.europa.eu");
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(text).toContain("not a CKAN portal");
    expect(text).not.toContain("offline");
  });

  it("routes open.toronto.ca to its CKAN API host", async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: { success: true, result: { ckan_version: "2.10", site_title: "Toronto", site_url: "https://open.toronto.ca" } }
    });

    const result = await callStatus("https://open.toronto.ca");

    expect(result.isError).toBeFalsy();
    expect(String(vi.mocked(axios.get).mock.calls[0][0])).toContain("ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/status_show");
  });
});

describe("ckan_status_show when only status_show is blocked (#628)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
  });

  const byAction = (status: number, searchOk: boolean) => async (url: string) => {
    if (String(url).endsWith("/status_show")) throw { response: { status, statusText: "Forbidden", data: {} } };
    if (searchOk) return { data: { success: true, result: { count: 61365, results: [] } } };
    throw { response: { status: 404, data: {} } };
  };

  it.each([403, 404])("%s on status_show with a working search: online, with the dataset count", async (status) => {
    vi.mocked(axios.get).mockImplementation(byAction(status, true) as any);

    const result = await callStatus("https://example.org/data");
    const text = result.content[0].text;

    expect(result.isError).toBeFalsy();
    expect(text).toContain("✅ Online (the CKAN API answers searches)");
    expect(text).toContain("**Datasets**: 61365");
    expect(text).toContain(`CKAN API error (${status})`);
    expect(text).not.toContain("offline or not a valid CKAN instance");
    const search = vi.mocked(axios.get).mock.calls.find(([u]) => String(u).endsWith("/package_search"));
    expect(search?.[1]?.params).toMatchObject({ rows: 0 });
  });

  it("caps the text like every other answer", async () => {
    vi.mocked(axios.get).mockImplementation(byAction(403, true) as any);

    const result = await callStatus(`https://example.org/${"a".repeat(60000)}`);
    const text = result.content[0].text;

    expect(result.isError).toBeFalsy();
    expect(text).toContain("[Response truncated at 50000 characters]");
    expect(text.length).toBeLessThan(50100);
  });

  it("search failing too keeps the not-CKAN message", async () => {
    vi.mocked(axios.get).mockImplementation(byAction(403, false) as any);

    const result = await callStatus("https://example.org/data");

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("offline or not a valid CKAN instance");
    expect(result.content[0].text).toContain("ckan_find_portals");
  });

  it("a 500 on status_show is not probed", async () => {
    vi.mocked(axios.get).mockImplementation(async (url: string) => {
      if (String(url).endsWith("/status_show")) throw { response: { status: 500, data: {} } };
      return { data: { success: true, result: { count: 1, results: [] } } };
    });

    const result = await callStatus("https://example.org/data");

    expect(result.isError).toBe(true);
    expect(vi.mocked(axios.get).mock.calls.some(([u]) => String(u).endsWith("/package_search"))).toBe(false);
  });
});
