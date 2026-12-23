import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { __setDnsResolverForTests, makeCkanRequest } from "../../src/utils/http.js";
import { decodePossiblyCompressed, readBoundedStream } from "../../src/utils/safe-http.js";

const SERVER = "https://www.dati.gov.it/opendata";
const NO_CACHE = { cache: false, rateLimit: false };
const CAP = 32 * 1024 * 1024;
const CHUNK = 1024 * 1024;

/** An endless stream of 1 MiB chunks that records how much was pulled and whether it was cancelled. */
function endlessStream() {
  const state = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulled += CHUNK;
      controller.enqueue(new Uint8Array(CHUNK));
    },
    cancel() {
      state.cancelled = true;
    }
  });
  return { stream, state };
}

describe("readBoundedStream", () => {
  it("returns the bytes of a stream within the cap", async () => {
    const bytes = await readBoundedStream(new Blob(["abc"]).stream(), 10);
    expect(new TextDecoder().decode(bytes!)).toBe("abc");
  });

  it("stops and cancels a stream past the cap", async () => {
    const { stream, state } = endlessStream();
    expect(await readBoundedStream(stream, 4 * CHUNK)).toBeNull();
    expect(state.cancelled).toBe(true);
    expect(state.pulled).toBeLessThanOrEqual(6 * CHUNK);
  });
});

describe("decodePossiblyCompressed without Buffer (Workers)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("decompresses a gzip body within the cap", async () => {
    const gz = gzipSync(Buffer.from(JSON.stringify({ ok: true })));
    const data = gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength);
    vi.stubGlobal("Buffer", undefined);
    expect(await decodePossiblyCompressed(data, { "content-encoding": "gzip" }, 1024)).toEqual({ ok: true });
  });
});

describe("makeCkanRequest on Workers: response size cap", () => {
  beforeEach(() => {
    vi.stubGlobal("process", { ...process, env: process.env, versions: {} });
    __setDnsResolverForTests(async () => [{ address: "93.184.216.34", family: 4 }]);
  });
  afterEach(() => {
    __setDnsResolverForTests(null);
    vi.unstubAllGlobals();
  });

  it("refuses a chunked body past the cap while reading it", async () => {
    const { stream, state } = endlessStream();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, { status: 200 })));
    const err = await makeCkanRequest(SERVER, "package_search", {}, NO_CACHE).catch(e => e);
    expect(err.message).toContain(`Response too large (over ${CAP} bytes)`);
    expect(state.cancelled).toBe(true);
    expect(state.pulled).toBeLessThanOrEqual(CAP + 2 * CHUNK);
  });

  it("cancels the body when the declared length is past the cap", async () => {
    const { stream, state } = endlessStream();
    const headers = { "content-length": String(CAP + 1) };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, { status: 200, headers })));
    const err = await makeCkanRequest(SERVER, "package_search", {}, NO_CACHE).catch(e => e);
    expect(err.message).toContain(`Response too large (${CAP + 1} bytes)`);
    expect(state.cancelled).toBe(true);
  });

  it("reads a chunked body within the cap", async () => {
    const body = new Blob([JSON.stringify({ success: true, result: { count: 1 } })]).stream();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })));
    expect(await makeCkanRequest(SERVER, "package_search", {}, NO_CACHE)).toEqual({ count: 1 });
  });
});
