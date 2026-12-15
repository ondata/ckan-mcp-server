import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import packageSearchFixture from "../fixtures/responses/package-search-success.json";

vi.mock("axios");

async function search(args: Record<string, unknown>) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPackageTools(server);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  // query_parser fixed so that no parser probe is sent: only the search and its retry.
  const result = await client.callTool({
    name: "ckan_package_search",
    arguments: { server_url: "https://www.dati.gov.it/opendata", page_size: 1, query_parser: "default", ...args }
  });
  return (result.content as Array<{ text: string }>)[0].text;
}

const sentQueries = () =>
  vi.mocked(axios.get).mock.calls
    .filter(([url]) => String(url).includes("package_search"))
    .map(([, config]) => String((config as { params?: { q?: string } })?.params?.q));

describe("ckan_package_search accent fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    // The accented query finds nothing, the accent-stripped one finds the fixture.
    vi.mocked(axios.get).mockImplementation(async (_url, config) => {
      const q = String((config as { params?: { q?: string } })?.params?.q);
      return { data: /città/.test(q) ? { ...packageSearchFixture, result: { ...packageSearchFixture.result, count: 0, results: [] } } : packageSearchFixture };
    });
  });

  it("keeps the content_recent date clause in the retry", async () => {
    await search({ q: "città", content_recent: true, content_recent_days: 1 });
    const [first, retry] = sentQueries();
    expect(first).toContain("città");
    expect(retry).toContain("citta");
    expect(retry).not.toContain("città");
    expect(retry).toContain("issued:[");
    expect(retry).toContain("metadata_created:[NOW-1DAYS TO NOW]");
    expect(retry).toBe(first.replace("città", "citta"));
  });

  it("reports the retried query as effective_query in JSON", async () => {
    const text = await search({ q: "città", content_recent: true, content_recent_days: 1, response_format: "json" });
    const retry = sentQueries()[1];
    expect(JSON.parse(text).effective_query).toBe(retry);
  });

  it("reports the retried query as the Effective Query in markdown", async () => {
    const text = await search({ q: "città", content_recent: true, content_recent_days: 1 });
    const retry = sentQueries()[1];
    expect(text).toContain(`**Effective Query**: ${retry}`);
    expect(text).not.toMatch(/\*\*Effective Query\*\*: .*città/);
  });

  it("converts NOW on issued in the retry as in the first request", async () => {
    await search({ q: "città AND issued:[NOW-1YEAR TO *]" });
    const [first, retry] = sentQueries();
    expect(first).not.toContain("NOW-1YEAR");
    expect(retry).not.toContain("NOW-1YEAR");
    expect(retry).toBe(first.replace("città", "citta"));
  });

  it("retries a plain accented query without a date clause", async () => {
    const text = await search({ q: "città", response_format: "json" });
    expect(sentQueries()).toEqual(["città", "citta"]);
    expect(JSON.parse(text).effective_query).toBe("citta");
  });
});
