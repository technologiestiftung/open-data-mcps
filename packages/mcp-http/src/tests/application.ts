// ABOUTME: Runs application assertions through a real HTTP server and MCP client.
// ABOUTME: Captures diagnostics and closes test resources after success or failure.

import { once } from "node:events";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { vi } from "vitest";
import { createHttpServer } from "../http-server.ts";

export async function withHttpApplication(
	options: Parameters<typeof createHttpServer>[0],
	check: (client: MCPClient) => Promise<void>,
) {
	const info = vi.spyOn(console, "info").mockImplementation(() => {});
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const server = createHttpServer(options);
		try {
			const listening = once(server, "listening");
			server.listen(0, "127.0.0.1");
			await listening;
			const address = server.address();
			if (!address || typeof address === "string")
				throw new Error("Expected a TCP listener");
			const client = await createMCPClient({
				transport: {
					type: "http",
					url: `http://127.0.0.1:${address.port}/mcp`,
				},
			});
			try {
				await check(client);
			} finally {
				await client.close();
			}
		} finally {
			if (server.listening) {
				await new Promise<void>((resolve, reject) => {
					server.close((error) => (error ? reject(error) : resolve()));
				});
			}
		}
		return { info: [...info.mock.calls], errors: [...errors.mock.calls] };
	} finally {
		info.mockRestore();
		errors.mockRestore();
	}
}
