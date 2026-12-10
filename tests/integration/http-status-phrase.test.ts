import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { __setDnsResolverForTests, httpStatusPhrase, makeCkanRequest } from "../../src/utils/http.js";
import { querySparqlEndpoint } from "../../src/tools/sparql.js";
import { getMqaQuality } from "../../src/tools/quality.js";
import { registerPortalDiscoveryTools } from "../../src/tools/portal-discovery.js";

vi.mock("axios");

// The reason phrase is free text chosen by the server that answers: error messages
// name the standard phrase for the status instead.
const PHRASE = `Custom phrase from the server ${"x".repeat(300)}`;
const SERVER = "https://www.dati.gov.it/opendata";
const NO_CACHE = { cache: false, rateLimit: false };

const answer = (status: number, body = "<html></html>") =>
  new Response(body, { status, statusText: PHRASE, headers: { "content-type": "text/html" } });

describe("HTTP status phrase in error messages", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(400)));
    // Resolve every hostname to a public IP so tests stay offline.
    __setDnsResolverForTests(async () => [{ address: "93.184.216.34", family: 4 }]);
  });
  afterEach(() => {
    __setDnsResolverForTests(null);
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('names the standard phrase, or "Unknown error" for an unassigned status', () => {
    expect(httpStatusPhrase(404)).toBe("Not Found");
    expect(httpStatusPhrase(503)).toBe("Service Unavailable");
    expect(httpStatusPhrase(499)).toBe("Unknown error");
  });

  it.each([[400, "Bad Request"], [499, "Unknown error"]])("CKAN on Node: %i", async (status, phrase) => {
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue({
      response: { status, statusText: PHRASE, data: Buffer.from("<html></html>"), headers: {} }
    });
    const err = await makeCkanRequest(SERVER, "package_search", {}, NO_CACHE).catch(e => e);
    expect(err.message).toBe(`CKAN API error (${status}): ${phrase}`);
  });

  it("CKAN on Workers", async () => {
    vi.stubGlobal("process", { ...process, env: process.env, versions: {} });
    const err = await makeCkanRequest(SERVER, "package_search", {}, NO_CACHE).catch(e => e);
    expect(err.message).toBe("CKAN API error (400): Bad Request");
  });

  it("SPARQL endpoint", async () => {
    const err = await querySparqlEndpoint("https://query.wikidata.org/sparql", "SELECT * WHERE { }").catch(e => e);
    expect(err.message).toBe("SPARQL endpoint error (400): Bad Request");
  });

  it("MQA score", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result: { id: "x", name: "x", identifier: "x" } } });
    const err = await getMqaQuality(SERVER, "x").catch(e => e);
    expect(err.message).toBe("MQA API error: 400 Bad Request");
  });

  it("MQA metrics, read when the v2 score is missing", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { success: true, result: { id: "x", name: "x", identifier: "x" } } });
    vi.mocked(fetch).mockImplementationOnce(async () => new Response("No v2 metrics found", { status: 404 }));
    const err = await getMqaQuality(SERVER, "x").catch(e => e);
    expect(err.message).toContain("MQA metrics error: 400 Bad Request");
  });

  it("datashades.info portal list", async () => {
    let handler: ((args: Record<string, unknown>) => Promise<{ content: { text: string }[] }>) | undefined;
    registerPortalDiscoveryTools({ registerTool: (_n: string, _c: unknown, h: typeof handler) => { handler = h; } } as never);
    const result = await handler!({ country: "Italy" });
    expect(result.content[0].text).toContain("datashades.info returned 400 Bad Request");
    expect(result.content[0].text).not.toContain("Custom phrase");
  });
});
