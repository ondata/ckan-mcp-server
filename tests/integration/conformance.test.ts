import { describe, expect, it } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { runMcpConformance } from "vitest-mcp-conformance";
import { createServer, registerAll } from "../../src/server.js";

describe("MCP wire protocol conformance (2025-11-25)", () => {
  it("passes MCP initialize handshake, capability negotiation, tool/resource/prompt listing, and JSON-RPC error checks", async () => {
    const report = await runMcpConformance({
      kind: "in-memory",
      name: "ckan-mcp-server",
      transport: async () => {
        const server = createServer();
        registerAll(server);
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
        await server.connect(serverTransport);
        return clientTransport;
      },
    });

    expect(report.passed, JSON.stringify(report.revisions, null, 2)).toBe(true);
    expect(report.revisions.every((rev) => rev.passed)).toBe(true);
  });
});
