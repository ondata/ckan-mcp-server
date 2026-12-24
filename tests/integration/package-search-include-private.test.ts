import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import packageSearchFixture from "../fixtures/responses/package-search-success.json";

vi.mock("axios");

async function sentParams(args: Record<string, unknown>) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPackageTools(server);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  await client.callTool({
    name: "ckan_package_search",
    arguments: { server_url: "https://www.dati.gov.it/opendata", q: "ambiente", query_parser: "default", ...args }
  });
  const call = vi.mocked(axios.get).mock.calls.find(([url]) => String(url).includes("package_search"));
  return (call?.[1] as { params: Record<string, unknown> }).params;
}

describe("ckan_package_search include_private", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    vi.mocked(axios.get).mockResolvedValue({ data: packageSearchFixture });
  });

  // podatki.gov.si answers 400 "Invalid search parameters: ['include_private']" even to `false`.
  it("is not sent by default", async () => {
    expect(await sentParams({})).not.toHaveProperty("include_private");
  });

  it("is sent when include_drafts is true", async () => {
    expect(await sentParams({ include_drafts: true })).toHaveProperty("include_private", true);
  });
});
