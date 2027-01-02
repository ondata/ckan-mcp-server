import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPackageTools } from "../../src/tools/package.js";
import { __resetCacheForTests } from "../../src/utils/cache.js";

vi.mock("axios");

type Portal = {
  /** Term (lower case) -> ids of the datasets that hold it. */
  index: Record<string, number[]>;
  tags: Array<{ name: string; count: number }>;
  /** False on data.stadt-zuerich.ch: the `text` field matches nothing. */
  textField?: boolean;
  /** Requests the portal accepts at the same time; the others get a 503. */
  maxParallel?: number;
  failures?: number;
};

/** A CKAN whose bare parser ignores `OR` (all terms required) and whose `text:(...)` honours it. */
function serve(portal: Portal) {
  let active = 0;
  let failures = portal.failures ?? 0;
  vi.mocked(axios.get).mockImplementation(async (_url, config) => {
    const params = (config as { params?: Record<string, unknown> }).params ?? {};
    const q = String(params.q);
    const isFacet = Boolean(params["facet.field"]);
    active++;
    await new Promise((resolve) => setTimeout(resolve, 2));
    const overloaded = active > (portal.maxParallel ?? Infinity);
    active--;
    if (overloaded || (!isFacet && q !== "*:*" && failures-- > 0)) {
      throw Object.assign(new Error("503"), { isAxiosError: true, response: { status: 503, data: "" } });
    }
    const wrapped = /^text:\((.*)\)$/.exec(q);
    const sets = (wrapped ? wrapped[1] : q).split(" OR ").map((t) => portal.index[t.toLowerCase()] ?? []);
    let ids: number[];
    if (q === "*:*") ids = Array.from({ length: 100 }, (_, i) => i);
    else if (wrapped) ids = portal.textField === false ? [] : [...new Set(sets.flat())];
    else ids = sets.reduce((a, b) => a.filter((id) => b.includes(id)));
    return { data: { success: true, result: { count: ids.length, results: [], search_facets: isFacet ? { tags: { items: portal.tags } } : {} } } };
  });
  vi.mocked(axios.isAxiosError).mockImplementation((e: unknown) => Boolean((e as { isAxiosError?: boolean })?.isAxiosError));
}

/** The verdict is cached per portal for the process: every test uses its own host. */
async function effectiveQuery(server_url: string, q: string) {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPackageTools(server);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  await client.callTool({ name: "ckan_package_search", arguments: { server_url, q } });
  return String((vi.mocked(axios.get).mock.calls.at(-1)![1] as { params: { q: string } }).params.q);
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

describe("parser probe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
  });

  it("wraps when the two top tags are the same word in another case (datos.gob.cl)", async () => {
    serve({
      index: { dipres: range(0, 20), plan: range(30, 35) },
      tags: [{ name: "Dipres", count: 20 }, { name: "dipres", count: 15 }]
    });
    expect(await effectiveQuery("https://same-word.example.org", "plan OR suelo")).toBe("text:(plan OR suelo)");
  });

  it("wraps when the top tags always occur together (data.gov.lv)", async () => {
    serve({
      index: { inspire: range(0, 20), infomap: range(0, 20), vugd: range(40, 45) },
      tags: [{ name: "inspire", count: 20 }, { name: "infoMap", count: 20 }]
    });
    expect(await effectiveQuery("https://together.example.org", "VUGD OR uguns")).toBe("text:(VUGD OR uguns)");
  });

  it("wraps on a portal that refuses parallel requests (Barcelona)", async () => {
    serve({
      index: { barris: range(0, 20), habitatge: range(15, 30) },
      tags: [{ name: "Barris", count: 20 }, { name: "Habitatge", count: 15 }],
      maxParallel: 1
    });
    expect(await effectiveQuery("https://one-at-a-time.example.org", "barris OR habitatge")).toBe("text:(barris OR habitatge)");
  });

  it("does not wrap when the text field is empty (data.stadt-zuerich.ch)", async () => {
    serve({
      index: { geodaten: range(0, 20), verkehr: range(15, 30) },
      tags: [{ name: "geodaten", count: 20 }, { name: "verkehr", count: 15 }],
      textField: false
    });
    expect(await effectiveQuery("https://empty-text.example.org", "geodaten OR verkehr")).toBe("geodaten OR verkehr");
  });

  it("does not remember a probe that failed", async () => {
    const portal: Portal = {
      index: { aria: range(0, 20), acqua: range(15, 30) },
      tags: [{ name: "aria", count: 20 }, { name: "acqua", count: 15 }]
    };
    serve({ ...portal, failures: 1 });
    expect(await effectiveQuery("https://flaky.example.org", "aria OR acqua")).toBe("aria OR acqua");
    serve(portal);
    expect(await effectiveQuery("https://flaky.example.org", "aria OR acqua")).toBe("text:(aria OR acqua)");
  });
});
