import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, registerAll } from "../../src/server.js";

const PROMPTS_DIR = new URL("../../src/prompts/", import.meta.url);

describe("prompts", () => {
  it("name only tools that exist", async () => {
    const server = createServer();
    registerAll(server);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);

    const source = readdirSync(PROMPTS_DIR).map((file) => readFileSync(new URL(file, PROMPTS_DIR), "utf8")).join("\n");
    const named = [...new Set(source.match(/\bckan_[a-z_]+/g))];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !tools.includes(name))).toEqual([]);
  });
});
