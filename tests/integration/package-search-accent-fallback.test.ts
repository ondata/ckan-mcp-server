import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";
import { takeSearchResults } from "../../src/utils/search-telemetry.js";
import packageSearchFixture from "../fixtures/responses/package-search-success.json";

vi.mock("axios");

let lastServer: McpServer;

async function search(args: Record<string, unknown>) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  lastServer = server;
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

  describe("with the clock fixed", () => {
    // Both requests resolve NOW on their own; a fixed clock makes them comparable.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    });
    afterEach(() => vi.useRealTimers());

    it("converts NOW on issued in the retry as in the first request", async () => {
      await search({ q: "città AND issued:[NOW-1YEAR TO *]" });
      const [first, retry] = sentQueries();
      expect(first).toBe("città AND issued:[2025-12-15T12:00:00.000Z TO *]");
      expect(retry).toBe("citta AND issued:[2025-12-15T12:00:00.000Z TO *]");
    });
  });

  it("keeps the first query when the retry finds nothing too", async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: { ...packageSearchFixture, result: { ...packageSearchFixture.result, count: 0, results: [] } }
    });
    const json = JSON.parse(await search({ q: "città", content_recent: true, content_recent_days: 1, response_format: "json" }));
    const [first, retry] = sentQueries();
    expect(retry).toContain("issued:[");
    expect(json.count).toBe(0);
    expect(json.effective_query).toBe(first);

    vi.mocked(axios.get).mockClear();
    __resetCacheForTests();
    const plain = JSON.parse(await search({ q: "città", response_format: "json" }));
    expect(sentQueries()).toEqual(["città", "citta"]);
    expect(plain.effective_query).toBeUndefined();

    __resetCacheForTests();
    const markdown = await search({ q: "città" });
    expect(markdown).not.toContain("retried with accent-stripped query");
  });

  describe("telemetry accent_retry", () => {
    it("is 'used' when the retry found results", async () => {
      await search({ q: "città", response_format: "json" });
      expect(takeSearchResults(lastServer)?.accent_retry).toBe("used");
    });

    it("is 'empty' when the retry found nothing too", async () => {
      vi.mocked(axios.get).mockResolvedValue({
        data: { ...packageSearchFixture, result: { ...packageSearchFixture.result, count: 0, results: [] } }
      });
      await search({ q: "città", content_recent: true, content_recent_days: 1 });
      expect(takeSearchResults(lastServer)?.accent_retry).toBe("empty");
    });

    it("is absent when no retry ran", async () => {
      await search({ q: "citta", response_format: "json" });
      const taken = takeSearchResults(lastServer);
      expect(taken).not.toBeNull();
      expect(taken).not.toHaveProperty("accent_retry");
    });
  });

  it("retries a plain accented query without a date clause", async () => {
    const text = await search({ q: "città", response_format: "json" });
    expect(sentQueries()).toEqual(["città", "citta"]);
    expect(JSON.parse(text).effective_query).toBe("citta");
  });
});
