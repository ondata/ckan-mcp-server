import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, registerAll } from "../../src/server.js";

describe("tools/list annotations", () => {
  it("marks tools that query a caller-supplied CKAN portal as open world", async () => {
    const server = createServer();
    registerAll(server);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const { tools } = await client.listTools();
      const portalTools = tools.filter(tool => tool.inputSchema.properties?.server_url);
      expect(portalTools.length).toBeGreaterThan(0);
      for (const tool of portalTools) {
        expect(tool.annotations?.openWorldHint, tool.name).toBe(true);
      }
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  });
});
